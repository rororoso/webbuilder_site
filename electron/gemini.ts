import {
  spawn,
  execFile,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import type {
  AgentEvent,
  AgentRequest,
  AgentStatus,
} from "../src/shared/agent";
import { pageList, validateProject, type Project } from "../src/shared/model";
import {
  writeWorkspace,
  readWorkspace,
  workspaceInstructions,
} from "./agent-workspace";
import { agentEnvironment } from "./codex";
import { findAntigravityTool } from "./antigravity";

type Data = Record<string, unknown>;
const obj = (value: unknown): Data =>
  value && typeof value === "object" ? (value as Data) : {};
const str = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): Data[] =>
  Array.isArray(value) ? value.map(obj) : [];
class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}
type Run = { id: string; cancelled: boolean; task?: Promise<void> };

// ACP v1 over NDJSON/stdio. No renderer access to processes, credentials or files.
export class GeminiBridge {
  readonly workspace: string;
  private child?: ChildProcessWithoutNullStreams;
  private sequence = 0;
  private pending = new Map<
    number,
    {
      resolve: (value: Data) => void;
      reject: (error: Error) => void;
      timer?: ReturnType<typeof setTimeout>;
    }
  >();
  private approvals = new Map<
    string,
    { id: string | number; options: Data[] }
  >();
  private tools = new Map<string, Data>();
  private session = "";
  private defaultModel = "";
  private currentModel = "";
  private modelConfigId = "";
  private effortConfigId = "";
  private defaultEffort = "";
  private currentEffort = "";
  private workspaceSession = false;
  private creatingSession = false;
  private run?: Run;
  private connecting?: Promise<AgentStatus>;
  private signingIn?: Promise<void>;
  private authMethods: Data[] = [];
  private graft?: Awaited<ReturnType<typeof findAntigravityTool>>;
  private status: AgentStatus = {
    connected: false,
    account: "",
    authType: null,
    graft: false,
    models: [],
  };

  constructor(
    root: string,
    private emit: (event: AgentEvent) => void,
    private locate: typeof findAntigravityTool = findAntigravityTool,
  ) {
    this.workspace = path.join(root, "gemini-website");
  }

  async connect(): Promise<AgentStatus> {
    if (!this.connecting)
      this.connecting = this.connectNow().finally(() => {
        this.connecting = undefined;
      });
    return this.connecting;
  }

  private async connectNow(): Promise<AgentStatus> {
    if (!this.child) {
      const tool = await this.locate("antigravity");
      if (!tool)
        throw new Error(
          "Antigravity CLI (agy) nicht gefunden. Prüfe deine vorhandene Antigravity-Installation und verbinde erneut. Für einen eigenen Installationspfad kann WWB_ANTIGRAVITY_PATH auf agy.exe zeigen.",
        );
      this.graft = await this.locate("graft");
      await fs.mkdir(this.workspace, { recursive: true });
      await fs.writeFile(
        path.join(this.workspace, "GEMINI.md"),
        workspaceInstructions,
      );
      const child = spawn(
        tool.command,
        [
          ...tool.args,
          "--log-file",
          path.join(this.workspace, "antigravity-acp.log"),
        ],
        {
          cwd: this.workspace,
          windowsHide: true,
          stdio: "pipe",
          env: agentEnvironment(),
        },
      );
      this.child = child;
      let diagnostic = "";
      child.stderr.on("data", (data: Buffer) => {
        diagnostic = (diagnostic + data.toString()).slice(-2000);
      });
      child.on("error", (error) => this.disconnected(child, error.message));
      child.on("exit", () =>
        this.disconnected(child, diagnostic || "Gemini wurde beendet."),
      );
      child.stdin.on("error", (error) =>
        this.disconnected(child, error.message),
      );
      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        if (this.child !== child) return;
        try {
          this.receive(obj(JSON.parse(line)));
        } catch {
          this.disconnected(
            child,
            "Ungültige Antigravity-Protokollnachricht. Bitte Antigravity aktualisieren.",
          );
        }
      });
      try {
        const hello = await this.request("initialize", {
          protocolVersion: 1,
          clientInfo: {
            name: "winwebbuilder",
            title: "WinWebBuilder",
            version: "1.8.0",
          },
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: true },
            terminal: false,
          },
        });
        if (hello.protocolVersion !== 1)
          throw new Error(
            "Die Antigravity-ACP-Version wird nicht unterstützt. Bitte Antigravity aktualisieren.",
          );
        this.authMethods = list(hello.authMethods);
        this.status.connected = true;
        this.status.graft = !!this.graft;
        this.status.engine =
          "Antigravity " +
          (str(obj(hello.agentInfo).version) || tool.version || "");
      } catch (error) {
        this.dispose();
        throw error;
      }
    }
    if (!this.session && !this.signingIn) {
      try {
        await this.newSession();
      } catch (error) {
        if (
          !(error instanceof RpcError) ||
          !/auth|credential|api.?key|sign.?in|log.?in|token|not configured/i.test(
            error.message,
          )
        )
          throw error;
        this.status.authType = null;
        this.status.account = "";
      }
    }
    return structuredClone(this.status);
  }

  async login(): Promise<void> {
    if (this.run) throw new Error("Bitte zuerst die laufende Aufgabe stoppen.");
    if (this.signingIn) return this.signingIn;
    await this.connect();
    if (this.signingIn) return this.signingIn;
    const method = this.authMethods.find(
      (entry) => entry.id === "oauth-personal",
    );
    if (!method)
      throw new Error(
        "Diese Antigravity-Version unterstützt keine Google-Anmeldung über ACP. Bitte aktualisieren.",
      );
    this.signingIn = (async () => {
      await this.request("authenticate", { methodId: method.id }, 180000);
      this.session = "";
      await this.newSession();
      this.status.authType = "google";
      this.status.account = "Antigravity · Mit Google angemeldet";
      this.emit({ type: "account" });
    })().finally(() => {
      this.signingIn = undefined;
    });
    return this.signingIn;
  }

  private async newSession(withWorkspace = false) {
    this.creatingSession = true;
    const result = await this.request(
      "session/new",
      {
        cwd: this.workspace,
        mcpServers:
          withWorkspace && this.graft
            ? [
                {
                  name: "winweb_graft",
                  command: this.graft.command,
                  args: [...this.graft.args, "mcp", this.workspace],
                  env: [{ name: "ELECTRON_RUN_AS_NODE", value: "1" }],
                },
              ]
            : [],
      },
      60000,
    ).finally(() => {
      this.creatingSession = false;
    });
    const session = str(result.sessionId);
    if (!session) throw new Error("Gemini hat keine Unterhaltung angelegt.");
    this.session = session;
    this.workspaceSession = withWorkspace;
    this.status.authType ||= "gemini";
    this.status.account ||= "Antigravity · Anmeldung verbunden";
    this.modelConfigId = "";
    this.updateModels(result);
    this.defaultModel = this.currentModel;
    this.defaultEffort = this.currentEffort;
    if (
      list(obj(result.modes).availableModes).some(
        (mode) => mode.id === "default",
      )
    ) {
      await this.request("session/set_mode", {
        sessionId: session,
        modeId: "default",
      });
    }
  }

  private updateModels(result: Data) {
    const effort = list(result.configOptions).find(
      (option) =>
        option.category === "thought_level" || option.id === "thought_level",
    );
    if (effort) {
      this.effortConfigId = str(effort.id);
      this.currentEffort = str(effort.currentValue);
      this.status.efforts = list(effort.options)
        .map((option) => ({
          id: str(option.value),
          name: str(option.name) || str(option.value),
        }))
        .filter((option) => option.id);
    }
    const models = obj(result.models);
    const config = list(result.configOptions).find(
      (option) => option.category === "model" || option.id === "model",
    );
    if (config) {
      this.modelConfigId = str(config.id);
      this.currentModel = str(config.currentValue);
      const options = list(config.options).flatMap((option) =>
        Array.isArray(option.options) ? list(option.options) : [option],
      );
      this.status.models = options
        .filter((option) => str(option.value))
        .map((option) => ({
          id: str(option.value),
          name: str(option.name) || str(option.value),
          isDefault: option.value === config.currentValue,
        }));
    } else if (Array.isArray(models.availableModels)) {
      this.currentModel = str(models.currentModelId);
      this.status.models = list(models.availableModels)
        .map((model) => ({
          id: str(model.modelId),
          name: str(model.name) || str(model.modelId),
          isDefault: model.modelId === models.currentModelId,
        }))
        .filter((model) => model.id);
    }
  }

  async send(input: AgentRequest): Promise<void> {
    if (this.run || this.signingIn) throw new Error("Gemini arbeitet bereits.");
    if (
      !input ||
      typeof input.prompt !== "string" ||
      !input.prompt.trim() ||
      input.prompt.length > 50000
    )
      throw new Error(
        "Bitte eine Nachricht mit maximal 50.000 Zeichen eingeben.",
      );
    if (
      typeof input.model !== "string" ||
      typeof input.selected !== "string" ||
      typeof input.effort !== "string"
    )
      throw new Error("Ungültige Gemini-Anfrage.");
    const project = validateProject(input.project);
    const run: Run = { id: randomUUID(), cancelled: false };
    this.run = run;
    run.task = this.perform(run, input, project);
    return run.task;
  }

  private async perform(run: Run, input: AgentRequest, original: Project) {
    try {
      await this.connect();
      if (run.cancelled) return;
      if (!this.session || !this.status.authType)
        throw new Error("Bitte zuerst mit Google anmelden.");
      await writeWorkspace(this.workspace, original);
      if (this.graft) {
        try {
          await new Promise<void>((resolve, reject) =>
            execFile(
              this.graft!.command,
              [...this.graft!.args, "build", this.workspace],
              { windowsHide: true, timeout: 30000, env: agentEnvironment() },
              (error) => (error ? reject(error) : resolve()),
            ),
          );
        } catch {
          this.emit({
            type: "activity",
            id: run.id + "-graft",
            label: "Graft konnte nicht aktualisiert werden",
            done: true,
          });
        }
      }
      if (run.cancelled) return;
      if (!this.workspaceSession) await this.newSession(true);
      if (run.cancelled) return;
      const model = input.model || this.defaultModel;
      if (model && model !== this.currentModel) {
        if (!this.status.models.some((entry) => entry.id === model))
          throw new Error(
            "Dieses Gemini-Modell ist nicht verfügbar. Bitte neu verbinden.",
          );
        const modelResult = await this.request(
          this.modelConfigId
            ? "session/set_config_option"
            : "session/set_model",
          this.modelConfigId
            ? {
                sessionId: this.session,
                configId: this.modelConfigId,
                value: model,
              }
            : { sessionId: this.session, modelId: model },
        );
        this.currentModel = model;
        this.updateModels(modelResult);
      }
      if (run.cancelled) return;
      const effort = input.effort || this.defaultEffort;
      if (effort && this.effortConfigId && effort !== this.currentEffort) {
        if (!this.status.efforts?.some((entry) => entry.id === effort))
          throw new Error(
            "Diese Denktiefe ist für das gewählte Antigravity-Modell nicht verfügbar.",
          );
        const result = await this.request("session/set_config_option", {
          sessionId: this.session,
          configId: this.effortConfigId,
          value: effort,
        });
        this.currentEffort = effort;
        this.updateModels(result);
      }
      if (run.cancelled) return;
      const result = await this.request(
        "session/prompt",
        {
          sessionId: this.session,
          prompt: [
            {
              type: "text",
              text: `${workspaceInstructions}\nCurrent editor page: ${original.pagePath || "index.html"}. Selected node ID: ${input.selected}. The workspace was refreshed from the editor; previous proposals may have been rejected. ${this.graft ? "Use Graft MCP first. The host builds the graph; do not run shell commands." : "Graft is unavailable; inspect only the relevant website data files."}\n\n${input.prompt}`,
            },
          ],
        },
        0,
      );
      if (run.cancelled || result.stopReason === "cancelled") {
        run.cancelled = true;
        return;
      }
      if (result.stopReason !== "end_turn")
        throw new Error(
          "Gemini hat die Aufgabe nicht vollständig abgeschlossen (" +
            str(result.stopReason) +
            "). Bitte erneut versuchen.",
        );
      const next = await readWorkspace(this.workspace, original);
      if (run.cancelled) return;
      const changed =
        JSON.stringify(pageList(next)) !== JSON.stringify(pageList(original)) ||
        next.navbarBreakpoint !== original.navbarBreakpoint ||
        next.pagePath !== (original.pagePath || "index.html");
      this.emit({
        type: "done",
        status: "completed",
        project: changed ? next : undefined,
      });
    } catch (error) {
      if (!run.cancelled) {
        this.emit({
          type: "error",
          message: error instanceof Error ? error.message : String(error),
        });
        this.emit({ type: "done", status: "failed" });
      }
    } finally {
      this.cancelApprovals();
      if (run.cancelled) this.emit({ type: "done", status: "interrupted" });
      if (this.run === run) this.run = undefined;
      this.tools.clear();
    }
  }

  private write(message: unknown) {
    if (!this.child || this.child.stdin.destroyed)
      throw new Error("Gemini ist nicht verbunden.");
    this.child.stdin.write(JSON.stringify(message) + "\n");
  }

  private request(
    method: string,
    params: unknown,
    timeout = 30000,
  ): Promise<Data> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = timeout
        ? setTimeout(() => {
            this.pending.delete(id);
            reject(new Error("Gemini antwortet nicht: " + method));
          }, timeout)
        : undefined;
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  private receive(message: Data) {
    if (typeof message.method !== "string") {
      const pending = this.pending.get(Number(message.id));
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(Number(message.id));
      if (message.error)
        pending.reject(
          new RpcError(
            Number(obj(message.error).code),
            str(obj(message.error).message) || "Gemini-Protokollfehler",
          ),
        );
      else pending.resolve(obj(message.result));
      return;
    }
    const params = obj(message.params);
    if (typeof message.id === "string" || typeof message.id === "number") {
      void this.handleRequest(message.id, message.method, params);
      return;
    }
    if (
      message.method !== "session/update" ||
      params.sessionId !== this.session
    )
      return;
    const update = obj(params.update);
    if (update.sessionUpdate === "config_option_update") {
      this.updateModels(update);
      this.emit({ type: "account" });
      return;
    }
    if (!this.run || this.run.cancelled) return;
    if (
      update.sessionUpdate === "agent_message_chunk" &&
      obj(update.content).type === "text"
    ) {
      this.emit({
        type: "message",
        id: this.run.id + ":" + (str(update.messageId) || "reply"),
        text: str(obj(update.content).text),
        delta: true,
      });
    } else if (
      update.sessionUpdate === "tool_call" ||
      update.sessionUpdate === "tool_call_update"
    ) {
      const id = str(update.toolCallId);
      const tool = { ...this.tools.get(id), ...update };
      this.tools.set(id, tool);
      this.emit({
        type: "activity",
        id: this.run.id + ":" + id,
        label: str(tool.title) || "Werkzeug",
        detail: this.toolDetail(tool),
        done: tool.status === "completed" || tool.status === "failed",
      });
    } else if (update.sessionUpdate === "plan") {
      this.emit({
        type: "activity",
        id: this.run.id + ":plan",
        label: "Arbeitsplan",
        detail: list(update.entries)
          .map(
            (entry) =>
              `${entry.status === "completed" ? "✓" : "○"} ${str(entry.content)}`,
          )
          .join("\n"),
      });
    }
  }

  private toolDetail(tool: Data): string {
    const details = list(tool.content)
      .map((content) =>
        content.type === "diff"
          ? `${str(content.path)}\n− ${str(content.oldText)}\n+ ${str(content.newText)}`
          : str(obj(content.content).text),
      )
      .filter(Boolean);
    if (tool.rawInput) details.unshift(JSON.stringify(tool.rawInput, null, 2));
    for (const location of list(tool.locations))
      if (location.path) details.unshift(str(location.path));
    return details.join("\n\n").slice(0, 40000);
  }

  private async handleRequest(
    id: string | number,
    method: string,
    params: Data,
  ) {
    const child = this.child;
    try {
      const setupRead = this.creatingSession && method === "fs/read_text_file";
      if (
        !setupRead &&
        (!this.run || this.run.cancelled || params.sessionId !== this.session)
      )
        throw new Error("Keine aktive Gemini-Aufgabe.");
      if (method === "session/request_permission") {
        const key = randomUUID();
        const options = list(params.options);
        if (!options.some((option) => option.kind === "allow_once")) {
          this.write({
            jsonrpc: "2.0",
            id,
            result: { outcome: { outcome: "cancelled" } },
          });
          return;
        }
        this.approvals.set(key, { id, options });
        const tool = obj(params.toolCall);
        this.emit({
          type: "approval",
          id: key,
          label: str(tool.title) || "Gemini benötigt eine Freigabe",
          detail: this.toolDetail(tool),
        });
        return;
      }
      if (method !== "fs/read_text_file" && method !== "fs/write_text_file")
        throw new Error("Nicht unterstützte Gemini-Anfrage: " + method);
      const writing = method === "fs/write_text_file";
      const file = await this.checkedPath(params.path, writing);
      let result: Data = {};
      if (writing) {
        if (
          typeof params.content !== "string" ||
          Buffer.byteLength(params.content) > 10_000_000
        )
          throw new Error("Ungültiger Gemini-Dateiinhalt.");
        if (this.run?.cancelled || child !== this.child)
          throw new Error("Aufgabe gestoppt.");
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, params.content);
      } else {
        if ((await fs.stat(file)).size > 10_000_000)
          throw new Error("Gemini-Datei ist zu groß.");
        let content = await fs.readFile(file, "utf8");
        if (params.line !== undefined || params.limit !== undefined) {
          const line = params.line === undefined ? 1 : Number(params.line);
          const limit =
            params.limit === undefined ? undefined : Number(params.limit);
          if (
            !Number.isInteger(line) ||
            line < 1 ||
            (limit !== undefined && (!Number.isInteger(limit) || limit < 1))
          )
            throw new Error("Ungültiger Zeilenbereich.");
          content = content
            .split("\n")
            .slice(line - 1, limit === undefined ? undefined : line - 1 + limit)
            .join("\n");
        }
        result = { content };
      }
      if (child === this.child) this.write({ jsonrpc: "2.0", id, result });
    } catch (error) {
      if (child === this.child && child)
        this.write({
          jsonrpc: "2.0",
          id,
          error: {
            code: -32602,
            message: error instanceof Error ? error.message : String(error),
          },
        });
    }
  }

  private async checkedPath(value: unknown, writing: boolean): Promise<string> {
    if (typeof value !== "string" || !path.isAbsolute(value))
      throw new Error("Absoluter Website-Dateipfad erforderlich.");
    const root = path.resolve(this.workspace),
      file = path.resolve(value),
      relative = path.relative(root, file);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
      throw new Error("Zugriff außerhalb der Website ist nicht erlaubt.");
    const dataFile =
      relative === "site.ts" ||
      /^nodes[\\/][A-Za-z0-9_-]+[\\/][A-Za-z0-9_-]+\.ts$/.test(relative);
    if (writing && !dataFile)
      throw new Error("Nur Website-Datendateien dürfen geändert werden.");
    if (
      !writing &&
      !dataFile &&
      !["AGENTS.md", "GEMINI.md", "asset-manifest.ts"].includes(relative) &&
      !relative.startsWith("graft" + path.sep)
    )
      throw new Error("Diese Datei gehört nicht zum Website-Kontext.");
    let current = root;
    for (const component of ["", ...relative.split(path.sep)]) {
      if (component) current = path.join(current, component);
      try {
        if ((await fs.lstat(current)).isSymbolicLink())
          throw new Error(
            "Verknüpfungen sind im Website-Arbeitsordner nicht erlaubt.",
          );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    return file;
  }

  async respond(key: string, answer: boolean | Record<string, string>) {
    const approval = this.approvals.get(key);
    if (
      !approval ||
      typeof answer !== "boolean" ||
      !this.run ||
      this.run.cancelled
    )
      throw new Error("Diese Gemini-Freigabe ist nicht mehr gültig.");
    const option = approval.options.find(
      (option) => option.kind === (answer ? "allow_once" : "reject_once"),
    );
    this.write({
      jsonrpc: "2.0",
      id: approval.id,
      result: {
        outcome: option
          ? { outcome: "selected", optionId: option.optionId }
          : { outcome: "cancelled" },
      },
    });
    this.approvals.delete(key);
    this.emit({ type: "resolved", id: key });
  }

  private cancelApprovals() {
    for (const [key, approval] of this.approvals) {
      if (this.child && !this.child.stdin.destroyed)
        this.write({
          jsonrpc: "2.0",
          id: approval.id,
          result: { outcome: { outcome: "cancelled" } },
        });
      this.emit({ type: "resolved", id: key });
    }
    this.approvals.clear();
  }

  async stop() {
    const run = this.run;
    if (!run) return;
    run.cancelled = true;
    this.cancelApprovals();
    if (this.session && this.child)
      this.write({
        jsonrpc: "2.0",
        method: "session/cancel",
        params: { sessionId: this.session },
      });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      run.task,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          this.dispose();
          resolve();
        }, 2000);
      }),
    ]);
    clearTimeout(timer);
  }

  async reset() {
    await this.stop();
    this.dispose();
  }

  private disconnected(child: ChildProcessWithoutNullStreams, message: string) {
    if (child !== this.child) return;
    this.dispose();
    if (!this.run) this.emit({ type: "error", message });
  }

  dispose() {
    const child = this.child;
    this.child = undefined;
    child?.kill();
    this.session = "";
    this.workspaceSession = false;
    this.status.connected = false;
    this.status.authType = null;
    this.status.account = "";
    this.status.models = [];
    this.cancelApprovals();
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Gemini-Verbindung wurde beendet."));
    }
    this.pending.clear();
  }
}
