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
  CodexEvent,
  CodexRequest,
  CodexStatus,
} from "../src/shared/codex";
import { pageList, validateProject, type Project } from "../src/shared/model";
import {
  writeWorkspace,
  readWorkspace,
  workspaceInstructions,
} from "./agent-workspace";

type ObjectData = Record<string, unknown>;
const object = (value: unknown): ObjectData =>
  value && typeof value === "object" ? (value as ObjectData) : {};
const string = (value: unknown) => (typeof value === "string" ? value : "");
interface Launch {
  command: string;
  args: string[];
  version?: string;
}
export function agentEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    HOME: process.env.HOME || process.env.USERPROFILE,
  };
  // Parent client identity and turn identifiers do not belong to the embedded client.
  for (const key of [
    "CODEX_INTERNAL_ORIGINATOR_OVERRIDE",
    "CODEX_SESSION_ID",
    "CODEX_THREAD_ID",
    "CODEX_TOOL_CALL_ID",
    "CODEX_VERSION",
  ])
    delete env[key];
  return env;
}
export function compareCodexVersions(a: string, b: string): number {
  const parse = (version: string) =>
    version.match(/(\d+)\.(\d+)\.(\d+)([^\s]*)/) || ["", "0", "0", "0", ""];
  const left = parse(a),
    right = parse(b);
  for (let i = 1; i <= 3; i++)
    if (Number(left[i]) !== Number(right[i]))
      return Number(left[i]) - Number(right[i]);
  if (!left[4] !== !right[4]) return left[4] ? -1 : 1;
  return left[4].localeCompare(right[4], undefined, { numeric: true });
}
async function findNpmTool(name: "codex" | "graft"): Promise<Launch | null> {
  const packageName = name === "codex" ? "@openai/codex" : "@nanonets/graft";
  const roots = [
    path.join(process.env.APPDATA || "", "npm"),
    path.dirname(process.execPath),
    ...(process.env.PATH || "").split(path.delimiter),
  ].filter(Boolean);
  for (const root of roots) {
    const pkg = path.join(root, "node_modules", packageName);
    try {
      const metadata = JSON.parse(
        await fs.readFile(path.join(pkg, "package.json"), "utf8"),
      );
      const bin =
        typeof metadata.bin === "string" ? metadata.bin : metadata.bin[name];
      const file = path.resolve(pkg, bin);
      await fs.access(file);
      return { command: process.execPath, args: [file] };
    } catch {
      /* Try the next installation location. */
    }
    const executable = path.join(
      root,
      process.platform === "win32" ? name + ".exe" : name,
    );
    try {
      await fs.access(executable);
      return { command: executable, args: [] };
    } catch {
      /* Continue. */
    }
  }
  return null;
}
export async function findLocalTool(
  name: "codex" | "graft",
): Promise<Launch | null> {
  const cli = await findNpmTool(name);
  if (name !== "codex") return cli;
  const candidates: Launch[] = cli ? [cli] : [];
  const home = process.env.USERPROFILE || process.env.HOME;
  if (home && process.platform === "win32") {
    for (const client of [".vscode", ".vscode-insiders"]) {
      const directory = path.join(home, client, "extensions");
      try {
        const installed = (await fs.readdir(directory))
          .filter((entry) => entry.startsWith("openai.chatgpt-"))
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
          .slice(0, 2);
        for (const extension of installed) {
          const command = path.join(
            directory,
            extension,
            "bin",
            process.arch === "arm64" ? "windows-aarch64" : "windows-x86_64",
            "codex.exe",
          );
          try {
            await fs.access(command);
            candidates.push({ command, args: [] });
          } catch {
            /* Another platform's extension. */
          }
        }
      } catch {
        /* VS Code is optional. */
      }
    }
  }
  const checked = await Promise.all(
    candidates.map(
      (candidate) =>
        new Promise<Launch | null>((resolve) => {
          execFile(
            candidate.command,
            [...candidate.args, "--version"],
            { windowsHide: true, timeout: 5000, env: agentEnvironment() },
            (error, stdout) =>
              resolve(error ? null : { ...candidate, version: stdout.trim() }),
          );
        }),
    ),
  );
  return (
    checked
      .filter((candidate): candidate is Launch => !!candidate)
      .sort((a, b) =>
        compareCodexVersions(b.version || "", a.version || ""),
      )[0] || cli
  );
}

export class CodexBridge {
  private child?: ChildProcessWithoutNullStreams;
  private pending = new Map<
    number,
    {
      resolve: (value: ObjectData) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private approvals = new Map<
    string,
    {
      id: string | number;
      method: string;
      questions?: ObjectData[];
      params?: ObjectData;
    }
  >();
  private sequence = 0;
  private thread = "";
  private turn = "";
  private active = false;
  private connecting?: Promise<CodexStatus>;
  private original?: Project;
  private status: CodexStatus = {
    connected: false,
    account: "",
    authType: null,
    graft: false,
    models: [],
  };
  private completing = false;
  private preparing = false;
  private sandboxChecked = false;
  readonly workspace: string;
  constructor(
    root: string,
    private emit: (event: CodexEvent) => void,
    private openBrowser: (url: string) => Promise<void>,
    private locate: typeof findLocalTool = findLocalTool,
  ) {
    this.workspace = path.join(root, "codex-website");
  }
  async connect(): Promise<CodexStatus> {
    if (this.connecting) return this.connecting;
    this.connecting = this.connectNow().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }
  private async connectNow(): Promise<CodexStatus> {
    if (!this.child) {
      const tool = await this.locate("codex");
      if (!tool)
        throw new Error(
          "Codex CLI nicht gefunden. Installiere es mit npm install -g @openai/codex und verbinde erneut.",
        );
      const graft = await this.locate("graft");
      this.status.engine = tool.version;
      this.status.graft = !!graft;
      await fs.mkdir(this.workspace, { recursive: true });
      const args = [...tool.args, "app-server", "--listen", "stdio://"];
      if (graft) {
        const settings: Record<string, unknown> = {
          "mcp_servers.winweb_graft.command": graft.command,
          "mcp_servers.winweb_graft.args": [
            ...graft.args,
            "mcp",
            this.workspace,
          ],
          "mcp_servers.winweb_graft.env.ELECTRON_RUN_AS_NODE": "1",
          "mcp_servers.winweb_graft.startup_timeout_sec": 30,
        };
        for (const [key, value] of Object.entries(settings))
          args.push("-c", key + "=" + JSON.stringify(value));
      }
      const child = spawn(tool.command, args, {
        cwd: this.workspace,
        windowsHide: true,
        env: agentEnvironment(),
        stdio: "pipe",
      });
      this.child = child;
      let diagnostic = "";
      child.stderr.on("data", (data: Buffer) => {
        diagnostic = (diagnostic + data.toString()).slice(-3000);
      });
      child.on("error", (error) => this.disconnected(child, error.message));
      child.on("exit", () =>
        this.disconnected(child, diagnostic || "Codex wurde beendet."),
      );
      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        try {
          this.receive(object(JSON.parse(line)));
        } catch (error) {
          this.emit({
            type: "error",
            message: "Codex-Protokollfehler: " + String(error),
          });
        }
      });
      try {
        await this.request("initialize", {
          clientInfo: {
            name: "winwebbuilder",
            title: "WinWebBuilder",
            version: "1.8.0",
          },
          capabilities: {
            experimentalApi: true,
            requestAttestation: false,
            mcpServerOpenaiFormElicitation: true,
          },
        });
        this.write({ method: "initialized" });
        this.status.connected = true;
      } catch (error) {
        this.dispose();
        throw error;
      }
    }
    const account = object(
      (await this.request("account/read", { refreshToken: false })).account,
    );
    this.status.authType =
      account.type === "chatgpt"
        ? "chatgpt"
        : account.type === "apiKey"
          ? "apiKey"
          : null;
    this.status.account =
      account.type === "chatgpt"
        ? [account.email, account.planType].filter(Boolean).join(" · ")
        : account.type === "apiKey"
          ? "API-Key-Anmeldung"
          : "";
    try {
      const models = await this.request("model/list", {});
      this.status.models = (Array.isArray(models.data) ? models.data : [])
        .map((value) => {
          const model = object(value);
          return {
            id: string(model.model),
            name: string(model.displayName),
            isDefault: model.isDefault === true,
          };
        })
        .filter((model) => model.id);
    } catch {
      /* The account may need to sign in before models are listed. */
    }
    return { ...this.status };
  }
  async login(): Promise<void> {
    await this.connect();
    const result = await this.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(string(result.authUrl));
    if (
      url.protocol !== "https:" ||
      !["auth.openai.com", "auth0.openai.com", "chatgpt.com"].includes(
        url.hostname,
      )
    )
      throw new Error("Unerwartete Codex-Anmeldeadresse.");
    await this.openBrowser(url.href);
  }
  async send(input: CodexRequest): Promise<void> {
    if (this.active || this.preparing)
      throw new Error("Codex arbeitet bereits.");
    if (
      !input ||
      typeof input.prompt !== "string" ||
      !input.prompt.trim() ||
      input.prompt.length > 50000
    )
      throw new Error(
        "Bitte eine Nachricht mit maximal 50.000 Zeichen eingeben.",
      );
    if (!["", "low", "medium", "high", "xhigh"].includes(input.effort))
      throw new Error("Ungültige Denktiefe.");
    this.active = true;
    this.preparing = true;
    try {
      await this.connect();
      if (!this.active) throw new Error("Aufgabe gestoppt.");
      if (this.status.authType !== "chatgpt")
        throw new Error("Bitte zuerst mit ChatGPT anmelden.");
      await this.checkSandbox();
      this.original = validateProject(input.project);
      await writeWorkspace(this.workspace, this.original);
      if (this.status.graft) await this.buildGraph();
      if (!this.active) throw new Error("Aufgabe gestoppt.");
      if (!this.thread) {
        const result = await this.request("thread/start", {
          cwd: this.workspace,
          sandbox: "workspace-write",
          approvalPolicy: "on-request",
          approvalsReviewer: "user",
          model: input.model || null,
          developerInstructions: workspaceInstructions,
          ephemeral: false,
        });
        this.thread = string(object(result.thread).id);
        if (!this.thread)
          throw new Error("Codex hat keine Unterhaltung angelegt.");
      }
      const result = await this.request("turn/start", {
        threadId: this.thread,
        model: input.model || null,
        effort: input.effort || null,
        input: [
          {
            type: "text",
            text: `Current editor page: ${this.original.pagePath || "index.html"}. Selected node ID: ${input.selected}. The workspace has been refreshed from the editor; previous proposed changes may have been rejected. Use Graft first to inspect only relevant nodes.\n\n${input.prompt}`,
            text_elements: [],
          },
        ],
      });
      this.turn = string(object(result.turn).id);
    } catch (error) {
      this.active = false;
      this.original = undefined;
      throw error;
    } finally {
      this.preparing = false;
    }
  }
  private async buildGraph(): Promise<void> {
    const tool = await this.locate("graft");
    if (!tool) return;
    const id = randomUUID();
    this.emit({
      type: "activity",
      id,
      label: "Graft indexiert die Website",
      done: false,
    });
    await new Promise<void>((resolve, reject) => {
      execFile(
        tool.command,
        [...tool.args, "build", this.workspace],
        {
          cwd: this.workspace,
          windowsHide: true,
          timeout: 60000,
          maxBuffer: 1024 * 1024,
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: "1",
            HOME: process.env.HOME || process.env.USERPROFILE,
          },
        },
        (error) =>
          error
            ? reject(
                new Error(
                  "Graft-Index konnte nicht erstellt werden: " + error.message,
                ),
              )
            : resolve(),
      );
    });
    this.emit({
      type: "activity",
      id,
      label: "Graft-Index bereit",
      done: true,
    });
  }
  private async checkSandbox() {
    if (process.platform !== "win32" || this.sandboxChecked) return;
    try {
      const readiness = await this.request("windowsSandbox/readiness", {});
      if (readiness.status === "updateRequired")
        throw new Error(
          "Die Windows-Sandbox muss in Codex aktualisiert werden.",
        );
      const result = await this.request("command/exec", {
        command: [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Write-Output 'wwb-sandbox-ready'",
        ],
        cwd: this.workspace,
        timeoutMs: 15000,
        sandboxPolicy: {
          type: "workspaceWrite",
          writableRoots: [this.workspace],
          networkAccess: false,
        },
      });
      if (result.exitCode !== 0)
        throw new Error(
          string(result.stderr) || "Sandbox-Test fehlgeschlagen.",
        );
      this.sandboxChecked = true;
    } catch (error) {
      throw new Error(
        "Technischer Fehler bei der Windows-Sandbox, keine Benutzerablehnung. " +
          (this.status.engine || "Codex") +
          ": " +
          String(error) +
          " Bitte Codex aktualisieren und die App neu starten.",
        { cause: error },
      );
    }
  }
  private write(message: unknown) {
    if (!this.child || this.child.stdin.destroyed)
      throw new Error("Codex ist nicht verbunden.");
    this.child.stdin.write(JSON.stringify(message) + "\n");
  }
  private request(method: string, params: unknown): Promise<ObjectData> {
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Codex-Zeitlimit: " + method));
      }, 45000);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write({ id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }
  private receive(message: ObjectData) {
    const id = message.id;
    if (typeof id === "number" && !message.method) {
      const pending = this.pending.get(id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(id);
      if (message.error)
        pending.reject(
          new Error(
            string(object(message.error).message) ||
              "Codex-Anfrage fehlgeschlagen.",
          ),
        );
      else pending.resolve(object(message.result));
      return;
    }
    const method = string(message.method),
      p = object(message.params);
    if (typeof id === "number" || typeof id === "string") {
      const key = randomUUID();
      if (
        method === "item/commandExecution/requestApproval" ||
        method === "item/fileChange/requestApproval" ||
        method === "execCommandApproval" ||
        method === "applyPatchApproval"
      ) {
        this.approvals.set(key, { id, method });
        this.emit({
          type: "approval",
          id: key,
          label:
            method.includes("commandExecution") ||
            method === "execCommandApproval"
              ? "Befehl erlauben?"
              : "Dateiänderung erlauben?",
          detail:
            (Array.isArray(p.command)
              ? p.command.map(string).join(" ")
              : string(p.command)) ||
            string(p.reason) ||
            "Codex bittet um Zugriff auf Dateien.",
        });
      } else if (method === "item/permissions/requestApproval") {
        this.approvals.set(key, { id, method, params: p });
        this.emit({
          type: "approval",
          id: key,
          label: "Zugriff erlauben?",
          detail: [
            string(p.reason),
            "Arbeitsordner: " + string(p.cwd),
            JSON.stringify(p.permissions, null, 2),
          ]
            .filter(Boolean)
            .join("\n\n"),
        });
      } else if (method === "mcpServer/elicitation/request") {
        const schema = object(p.requestedSchema),
          properties = object(schema.properties);
        const questions = Object.entries(properties).map(([field, value]) => {
          const property = object(value);
          const choices = Array.isArray(property.enum)
            ? property.enum
            : property.type === "boolean"
              ? [true, false]
              : null;
          return {
            id: field,
            question:
              string(property.title) || string(property.description) || field,
            options: choices?.map((choice) => ({
              label: String(choice),
              description: "",
            })),
          };
        });
        if (
          !["form", "openai/form", "openaiForm", "url"].includes(
            string(p.mode),
          ) ||
          Object.values(properties).some((property) =>
            ["array", "object"].includes(string(object(property).type)),
          )
        ) {
          this.emit({
            type: "error",
            message:
              "Codex fordert ein nicht unterstütztes MCP-Formular an. Es wurde keine Benutzerablehnung abgegeben.",
          });
          this.write({
            id,
            result: { action: "cancel", content: null, _meta: null },
          });
        } else {
          this.approvals.set(key, {
            id,
            method,
            params: p,
            questions: questions.length ? questions : undefined,
          });
          if (questions.length)
            this.emit({ type: "question", id: key, questions });
          else
            this.emit({
              type: "approval",
              id: key,
              label: "Werkzeugzugriff erlauben?",
              detail: [string(p.serverName), string(p.message), string(p.url)]
                .filter(Boolean)
                .join("\n\n"),
            });
        }
      } else if (
        method === "item/tool/requestUserInput" ||
        method === "tool/requestUserInput"
      ) {
        const questions = (Array.isArray(p.questions) ? p.questions : []).map(
          object,
        );
        this.approvals.set(key, { id, method, questions });
        this.emit({
          type: "question",
          id: key,
          questions: questions.map((q) => ({
            id: string(q.id),
            question: string(q.question),
            options: Array.isArray(q.options)
              ? q.options.map((o) => ({
                  label: string(object(o).label),
                  description: string(object(o).description),
                }))
              : undefined,
          })),
        });
      } else {
        this.emit({
          type: "error",
          message: `Die Codex-Anfrage „${method}“ wird vom Editor noch nicht unterstützt. Es wurde keine Benutzerablehnung abgegeben.`,
        });
        this.write({
          id,
          error: {
            code: -32601,
            message:
              "Diese Interaktion wird vom Website-Editor nicht unterstützt.",
          },
        });
      }
      return;
    }
    if (method === "serverRequest/resolved") {
      for (const [key, approval] of this.approvals) {
        if (approval.id === p.requestId) {
          this.approvals.delete(key);
          this.emit({ type: "resolved", id: key });
        }
      }
    }
    if (method === "account/login/completed" || method === "account/updated")
      this.emit({ type: "account" });
    if (method === "item/agentMessage/delta")
      this.emit({
        type: "message",
        id: string(p.itemId),
        text: string(p.delta),
        delta: true,
      });
    if (method === "item/started" || method === "item/completed") {
      const item = object(p.item),
        type = string(item.type),
        itemId = string(item.id);
      if (type === "agentMessage" && method === "item/completed")
        this.emit({ type: "message", id: itemId, text: string(item.text) });
      else if (
        [
          "commandExecution",
          "fileChange",
          "mcpToolCall",
          "plan",
          "reasoning",
        ].includes(type)
      ) {
        const label =
          type === "commandExecution"
            ? "Terminal"
            : type === "fileChange"
              ? "Website-Dateien bearbeiten"
              : type === "mcpToolCall"
                ? string(item.server) + " · " + string(item.tool)
                : type === "plan"
                  ? "Plan"
                  : "Denkt nach";
        this.emit({
          type: "activity",
          id: itemId,
          label,
          detail: (
            string(item.command) ||
            string(item.text) ||
            string(item.aggregatedOutput) ||
            string(object(item.error).message) ||
            (item.result ? JSON.stringify(item.result) : "")
          ).slice(0, 12000),
          done: method === "item/completed",
        });
      }
    }
    if (method === "error" && p.willRetry !== true)
      this.emit({
        type: "error",
        message:
          string(object(p.error).message) || "Codex meldet einen Fehler.",
      });
    if (method === "turn/started") this.turn = string(object(p.turn).id);
    if (method === "turn/completed") void this.finish(object(p.turn));
  }
  private async finish(turn: ObjectData) {
    if (this.completing || !this.active) return;
    this.completing = true;
    try {
      const status = string(turn.status);
      if (turn.error)
        this.emit({
          type: "error",
          message:
            string(object(turn.error).message) ||
            "Codex-Aufgabe fehlgeschlagen.",
        });
      let project: Project | undefined;
      if (status === "completed" && this.original) {
        const next = await readWorkspace(this.workspace, this.original);
        // Compare normalised snapshots: page metadata is materialised by the workspace.
        const before = structuredClone(this.original);
        if (
          JSON.stringify(pageList(next)) !== JSON.stringify(pageList(before)) ||
          next.navbarBreakpoint !== before.navbarBreakpoint ||
          next.pagePath !== (before.pagePath || "index.html")
        )
          project = next;
      }
      this.emit({ type: "done", status, project });
    } catch (error) {
      this.emit({
        type: "error",
        message: "Änderungen konnten nicht übernommen werden: " + String(error),
      });
      this.emit({ type: "done", status: "failed" });
    } finally {
      this.active = false;
      this.completing = false;
      this.turn = "";
      this.original = undefined;
      this.approvals.clear();
    }
  }
  async respond(key: string, answer: boolean | Record<string, string>) {
    const approval = this.approvals.get(key);
    if (!approval) throw new Error("Diese Anfrage ist nicht mehr aktiv.");
    if (approval.method === "mcpServer/elicitation/request") {
      const params = approval.params || {};
      const accepted =
        answer === true || (typeof answer === "object" && answer !== null);
      const content: ObjectData = {};
      if (accepted && approval.questions && typeof answer === "object") {
        const schema = object(params.requestedSchema),
          properties = object(schema.properties);
        for (const [field, property] of Object.entries(properties)) {
          const value = answer[field],
            type = string(object(property).type);
          if (value === undefined || value === "") {
            if (
              Array.isArray(schema.required) &&
              schema.required.includes(field)
            )
              throw new Error("Pflichtfeld fehlt: " + field);
            continue;
          }
          if (type === "boolean") {
            if (value !== "true" && value !== "false")
              throw new Error("Ungültiger Wahrheitswert.");
            content[field] = value === "true";
          } else if (type === "number" || type === "integer") {
            const number = Number(value);
            if (
              !Number.isFinite(number) ||
              (type === "integer" && !Number.isInteger(number))
            )
              throw new Error("Ungültige Zahl.");
            content[field] = number;
          } else content[field] = value;
          const allowed = object(property).enum;
          if (Array.isArray(allowed) && !allowed.includes(content[field]))
            throw new Error("Ungültige Auswahl.");
        }
      }
      if (accepted && params.mode === "url") {
        const url = new URL(string(params.url));
        if (!["https:", "http:"].includes(url.protocol))
          throw new Error("Ungültige Werkzeugadresse.");
        await this.openBrowser(url.href);
      }
      this.write({
        id: approval.id,
        result: {
          action: accepted ? "accept" : "decline",
          content: accepted ? content : null,
          _meta: null,
        },
      });
    } else if (approval.method === "item/permissions/requestApproval") {
      const requested = object(approval.params?.permissions),
        permissions: ObjectData = {};
      if (answer === true)
        for (const field of ["network", "fileSystem"])
          if (requested[field]) permissions[field] = requested[field];
      this.write({ id: approval.id, result: { permissions, scope: "turn" } });
    } else if (
      approval.method === "execCommandApproval" ||
      approval.method === "applyPatchApproval"
    ) {
      this.write({
        id: approval.id,
        result: {
          decision:
            answer === true
              ? "approved"
              : { denied: { rejection: "Vom Benutzer abgelehnt." } },
        },
      });
    } else if (approval.questions) {
      if (typeof answer !== "object" || !answer)
        throw new Error("Antwort fehlt.");
      const answers = Object.fromEntries(
        approval.questions.map((q) => [
          string(q.id),
          { answers: [string(answer[string(q.id)])] },
        ]),
      );
      this.write({ id: approval.id, result: { answers } });
    } else
      this.write({
        id: approval.id,
        result: { decision: answer === true ? "accept" : "decline" },
      });
    this.approvals.delete(key);
  }
  async stop() {
    if (!this.active) return;
    if (this.turn)
      await this.request("turn/interrupt", {
        threadId: this.thread,
        turnId: this.turn,
      });
    else {
      this.dispose();
      this.emit({ type: "done", status: "interrupted" });
    }
  }
  async reset() {
    if (this.active || this.preparing)
      throw new Error("Bitte die laufende Aufgabe zuerst stoppen.");
    this.thread = "";
    this.turn = "";
    this.approvals.clear();
  }
  private disconnected(child: ChildProcessWithoutNullStreams, message: string) {
    if (this.child !== child) return;
    this.child = undefined;
    this.status.connected = false;
    this.sandboxChecked = false;
    this.thread = "";
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error(message));
    }
    this.pending.clear();
    if (this.active) {
      this.active = false;
      this.emit({ type: "error", message });
      this.emit({ type: "done", status: "failed" });
    }
  }
  dispose() {
    const child = this.child;
    if (!child) return;
    this.disconnected(child, "Codex-Verbindung geschlossen.");
    child.stdin.end();
    if (process.platform === "win32" && child.pid)
      execFile(
        "taskkill",
        ["/pid", String(child.pid), "/T", "/F"],
        { windowsHide: true },
        () => {},
      );
    else child.kill();
  }
}
