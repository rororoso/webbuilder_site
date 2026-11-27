import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { newProject } from "../src/components/catalog";
import { pageList } from "../src/shared/model";
import { useEditor } from "../src/editor/store";
import { writeWorkspace, readWorkspace } from "../electron/agent-workspace";
import { CodexBridge, compareCodexVersions } from "../electron/codex";
import type { CodexEvent } from "../src/shared/codex";

const directories: string[] = [],
  bridges: CodexBridge[] = [];
async function directory() {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "wwb-codex-test-"));
  directories.push(folder);
  return folder;
}
afterEach(async () => {
  bridges.splice(0).forEach((bridge) => bridge.dispose());
  for (const folder of directories.splice(0))
    await fs.rm(folder, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
});
describe("agent workspace", () => {
  it("round trips editable pages and preserves asset bytes without putting them in the agent context", async () => {
    const p = newProject(),
      folder = await directory();
    p.assets.push({
      id: "image-1",
      name: "test.png",
      mime: "image/png",
      data: "AQID",
    });
    await writeWorkspace(folder, p);
    const next = await readWorkspace(folder, p);
    expect(pageList(next)).toEqual(pageList(p));
    expect(next.assets).toEqual(p.assets);
    expect(
      await fs.readFile(path.join(folder, "asset-manifest.ts"), "utf8"),
    ).not.toContain("AQID");
  });
  it("rejects executable source and node cycles", async () => {
    const p = newProject(),
      folder = await directory();
    await writeWorkspace(folder, p);
    const file = path.join(
      folder,
      "nodes",
      Buffer.from("index.html").toString("base64url"),
      Buffer.from(p.root.id).toString("base64url") + ".ts",
    );
    await fs.writeFile(
      file,
      "export default " +
        JSON.stringify({ ...p.root, children: [p.root.id] }) +
        ";",
    );
    await expect(readWorkspace(folder, p)).rejects.toThrow("zyklischer");
    await fs.writeFile(
      path.join(folder, "site.ts"),
      "export default (() => process.exit())();",
    );
    await expect(readWorkspace(folder, p)).rejects.toThrow();
  });
  it("applies as one undoable edit and refuses a stale proposal", () => {
    const p = newProject();
    useEditor.getState().load(p);
    const revision = useEditor.getState().revision,
      changed = structuredClone(p);
    changed.title = "AI title";
    useEditor.getState().applyAgent(changed, revision, "index.html");
    expect(useEditor.getState().project.title).toBe("AI title");
    expect(useEditor.getState().dirty).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().project.title).toBe(p.title);
    expect(() =>
      useEditor.getState().applyAgent(changed, revision, "index.html"),
    ).toThrow("inzwischen");
  });
});
describe("Codex app-server bridge", () => {
  async function setup(apiAccount = false, flags: string[] = []) {
    const events: CodexEvent[] = [],
      folder = await directory();
    const bridge = new CodexBridge(
      folder,
      (event) => events.push(event),
      async () => {},
      async (name) =>
        name === "codex"
          ? {
              command: process.execPath,
              args: [
                path.resolve("tests/fixtures/codex-server.mjs"),
                ...(apiAccount ? ["--api-account"] : []),
                ...flags,
              ],
            }
          : null,
    );
    bridges.push(bridge);
    const request = (prompt: string) =>
      bridge.send({
        prompt,
        project: newProject(),
        selected: "",
        model: "",
        effort: "",
      });
    return { bridge, events, request };
  }
  it("connects, streams, and does not propose changes for an explanation", async () => {
    const { bridge, events, request } = await setup();
    const status = await bridge.connect();
    expect(status.account).toContain("fixture@");
    expect(status.models[0].id).toBe("fixture");
    await request("explain");
    await expect.poll(() => events.some((e) => e.type === "done")).toBe(true);
    expect(events.filter((e) => e.type === "message" && e.delta)).toHaveLength(
      2,
    );
    expect(events.find((e) => e.type === "done")).not.toHaveProperty(
      "project",
      expect.anything(),
    );
  });
  it("requires ChatGPT authentication and never silently sends an API-key task", async () => {
    const { bridge, request, events } = await setup(true);
    expect((await bridge.connect()).authType).toBe("apiKey");
    await expect(request("change")).rejects.toThrow("mit ChatGPT anmelden");
    expect(events.some((event) => event.type === "message")).toBe(false);
  });
  it("prefers a newer local engine and stable builds at the same version", () => {
    expect(
      compareCodexVersions("codex-cli 0.169.0-alpha.11.1", "codex-cli 0.162.0"),
    ).toBeGreaterThan(0);
    expect(
      compareCodexVersions("codex-cli 0.169.0", "codex-cli 0.169.0-alpha.11.1"),
    ).toBeGreaterThan(0);
  });
  it("shows a sandbox setup failure as a technical error before starting a model turn", async () => {
    const { request, events } = await setup(false, ["--sandbox-failure"]);
    if (process.platform !== "win32") return;
    await expect(request("change")).rejects.toThrow("keine Benutzerablehnung");
    expect(events.some((event) => event.type === "message")).toBe(false);
  });
  it.each([true, false])(
    "shows MCP tool approval and returns the explicit user decision (%s)",
    async (accept) => {
      const { request, events, bridge } = await setup();
      await request("mcp-approval");
      await expect
        .poll(() => events.some((event) => event.type === "approval"))
        .toBe(true);
      expect(events.some((event) => event.type === "done")).toBe(false);
      const prompt = events.find((event) => event.type === "approval");
      if (prompt?.type !== "approval") throw new Error();
      expect(prompt.detail).toContain("gallery");
      await bridge.respond(prompt.id, accept);
      await expect
        .poll(() => events.some((event) => event.type === "done"))
        .toBe(true);
      expect(
        events.some(
          (event) =>
            event.type === "message" &&
            event.text.includes(
              accept ? '"action":"accept"' : '"action":"decline"',
            ),
        ),
      ).toBe(true);
    },
  );
  it("round trips typed MCP form fields", async () => {
    const { request, events, bridge } = await setup();
    await request("mcp-form");
    await expect
      .poll(() => events.some((event) => event.type === "question"))
      .toBe(true);
    const prompt = events.find((event) => event.type === "question");
    if (prompt?.type !== "question") throw new Error();
    await expect(
      bridge.respond(prompt.id, {
        label: "gallery",
        count: "invalid",
        enabled: "true",
      }),
    ).rejects.toThrow("Zahl");
    await bridge.respond(prompt.id, {
      label: "gallery",
      count: "5",
      enabled: "true",
    });
    await expect
      .poll(() => events.some((event) => event.type === "done"))
      .toBe(true);
    expect(
      events.some(
        (event) =>
          event.type === "message" &&
          event.text.includes('"count":5,"enabled":true'),
      ),
    ).toBe(true);
  });
  it.each([true, false])(
    "returns only requested permissions, scoped to the turn (%s)",
    async (accept) => {
      const { request, events, bridge } = await setup();
      await request("permissions");
      await expect
        .poll(() => events.some((event) => event.type === "approval"))
        .toBe(true);
      const prompt = events.find((event) => event.type === "approval");
      if (prompt?.type !== "approval") throw new Error();
      await bridge.respond(prompt.id, accept);
      await expect
        .poll(() => events.some((event) => event.type === "done"))
        .toBe(true);
      const reply = events.find((event) => event.type === "message");
      if (reply?.type !== "message") throw new Error();
      const result = JSON.parse(reply.text);
      expect(result.scope).toBe("turn");
      expect(result.permissions.network).toBeUndefined();
      expect(!!result.permissions.fileSystem).toBe(accept);
    },
  );
  it("surfaces unsupported client requests instead of a silent user rejection", async () => {
    const { request, events } = await setup();
    await request("unknown-request");
    await expect
      .poll(() => events.some((event) => event.type === "done"))
      .toBe(true);
    expect(
      events.some(
        (event) =>
          event.type === "error" &&
          event.message.includes("future/unknown") &&
          event.message.includes("keine Benutzerablehnung"),
      ),
    ).toBe(true);
  });
  it("clears approval prompts resolved by the server", async () => {
    const { request, events, bridge } = await setup();
    await request("resolved");
    await expect
      .poll(() => events.some((event) => event.type === "resolved"))
      .toBe(true);
    const prompt = events.find((event) => event.type === "approval");
    if (prompt?.type !== "approval") throw new Error();
    await expect(bridge.respond(prompt.id, true)).rejects.toThrow(
      "nicht mehr aktiv",
    );
  });
  it("returns validated changes and rejects overlapping tasks", async () => {
    const { events, request } = await setup();
    const sending = request("change");
    await expect(request("other")).rejects.toThrow("bereits");
    await sending;
    await expect
      .poll(() => events.find((e) => e.type === "done")?.type)
      .toBe("done");
    const done = events.find((e) => e.type === "done");
    expect(done?.type === "done" && done.project?.title).toBe("Agent website");
  });
  it("round trips a permission decision and an agent question", async () => {
    const { bridge, events, request } = await setup();
    await request("approval");
    await expect
      .poll(() => events.some((e) => e.type === "approval"))
      .toBe(true);
    const approval = events.find((e) => e.type === "approval")!;
    if (approval.type !== "approval") throw new Error();
    await bridge.respond(approval.id, false);
    await expect.poll(() => events.some((e) => e.type === "done")).toBe(true);
    expect(
      events.some((e) => e.type === "message" && e.text.includes("decline")),
    ).toBe(true);
    events.length = 0;
    await request("question");
    await expect
      .poll(() => events.some((e) => e.type === "question"))
      .toBe(true);
    const question = events.find((e) => e.type === "question")!;
    if (question.type !== "question") throw new Error();
    await bridge.respond(question.id, { color: "Blau" });
    await expect.poll(() => events.some((e) => e.type === "done")).toBe(true);
    expect(
      events.some((e) => e.type === "message" && e.text.includes("Blau")),
    ).toBe(true);
  });
  it("stops a turn and rejects malformed project output", async () => {
    const { bridge, events, request } = await setup();
    await request("wait");
    await bridge.stop();
    await expect
      .poll(() =>
        events.some((e) => e.type === "done" && e.status === "interrupted"),
      )
      .toBe(true);
    events.length = 0;
    await request("invalid");
    await expect
      .poll(() =>
        events.some((e) => e.type === "done" && e.status === "failed"),
      )
      .toBe(true);
    expect(events.some((e) => e.type === "error")).toBe(true);
  });
});
