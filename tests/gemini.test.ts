import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { GeminiBridge } from "../electron/gemini";
import { findAntigravity } from "../electron/antigravity";
import { newProject } from "../src/components/catalog";
import type { AgentEvent } from "../src/shared/agent";

const bridges: GeminiBridge[] = [],
  folders: string[] = [];
afterEach(async () => {
  bridges.splice(0).forEach((bridge) => bridge.dispose());
  for (const folder of folders.splice(0))
    await fs.rm(folder, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
});
async function setup(flags: string[] = []) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "wwb-gemini-"));
  folders.push(folder);
  const events: AgentEvent[] = [];
  const log = path.join(folder, "rpc.jsonl");
  const bridge = new GeminiBridge(
    folder,
    (event) => events.push(event),
    async (name) =>
      name === "antigravity"
        ? {
            command: process.execPath,
            args: [
              path.resolve("tests/fixtures/gemini-server.mjs"),
              "--log=" + log,
              ...flags,
              "acp",
              "--sandbox",
            ],
          }
        : null,
  );
  bridges.push(bridge);
  const send = (prompt: string, model = "", effort = "") =>
    bridge.send({
      prompt,
      project: newProject(),
      selected: "selected-node",
      model,
      effort,
    });
  return { bridge, events, send, log, folder };
}
const approval = (events: AgentEvent[]) =>
  events.find((event) => event.type === "approval");
describe("Gemini ACP bridge", () => {
  it("locates a native executable with fixed ACP arguments and skips invalid candidates", async () => {
    const folder = await fs.mkdtemp(
      path.join(os.tmpdir(), "wwb-agy-location-"),
    );
    folders.push(folder);
    const launch = await findAntigravity([
      folder,
      path.join(folder, "missing.exe"),
      process.execPath,
    ]);
    expect(launch).toMatchObject({
      command: process.execPath,
      args: ["acp", "--sandbox"],
    });
    expect(
      await findAntigravity([path.join(folder, "missing.exe")]),
    ).toBeNull();
  });
  it("uses the thinking levels advertised by Antigravity and restores automatic defaults", async () => {
    const { bridge, send, log } = await setup(["--config-options"]);
    expect((await bridge.connect()).efforts?.map((entry) => entry.id)).toEqual([
      "low",
      "medium",
      "high",
    ]);
    await send("explain", "flash", "high");
    await send("explain");
    const calls = await fs.readFile(log, "utf8");
    expect(calls).toContain('"configId":"thought_level","value":"high"');
    expect(calls).toContain('"configId":"thought_level","value":"medium"');
  });
  it("handles cached login, models, streaming and partial tool updates without inventing changes", async () => {
    const { bridge, events, send } = await setup();
    const status = await bridge.connect();
    expect(status.connected).toBe(true);
    expect(status.authType).toBeTruthy();
    expect(status.models.map((m) => m.id)).toEqual(["auto", "flash"]);
    await send("explain");
    expect(
      events
        .filter((e) => e.type === "message")
        .map((e) => e.text)
        .join(""),
    ).toBe("Gemini antwortet.");
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "activity",
        label: "Website lesen",
        done: true,
      }),
    );
    expect(events.at(-1)).toEqual({
      type: "done",
      status: "completed",
      project: undefined,
    });
  });
  it("offers Google authentication and reuses the connection", async () => {
    const { bridge, send, log } = await setup(["--unauthenticated"]);
    expect((await bridge.connect()).authType).toBeNull();
    await bridge.login();
    expect((await bridge.connect()).authType).toBe("google");
    await send("explain");
    const calls = await fs.readFile(log, "utf8");
    expect(calls).toContain('"methodId":"oauth-personal"');
    expect(calls.match(/"method":"initialize"/g)).toHaveLength(1);
  });
  it("reads and validates file edits as a proposal and refreshes rejected work from the editor", async () => {
    const { events, send } = await setup();
    await send("change");
    expect(events.at(-1)).toMatchObject({
      type: "done",
      status: "completed",
      project: { title: "Gemini-Testwebsite" },
    });
    await send("explain");
    expect(events.at(-1)).toEqual({
      type: "done",
      status: "completed",
      project: undefined,
    });
    await send("invalid");
    expect(events.at(-1)).toMatchObject({ type: "done", status: "failed" });
    expect(events.filter((e) => e.type === "done" && e.project)).toHaveLength(
      1,
    );
  });
  it.each([false, true])(
    "uses only the single-use permission outcome (allow=%s)",
    async (allow) => {
      const { bridge, events, send, log } = await setup();
      const task = send(allow ? "approve" : "reject");
      await expect.poll(() => approval(events)).toBeTruthy();
      const id = approval(events)!.id;
      await bridge.respond(id, allow);
      await task;
      expect(events.at(-1)).toMatchObject({
        type: "done",
        status: "completed",
      });
      expect(
        !!(events.at(-1) as Extract<AgentEvent, { type: "done" }>).project,
      ).toBe(allow);
      expect(await fs.readFile(log, "utf8")).toContain(
        '"optionId":"' + (allow ? "once" : "no") + '"',
      );
      await expect(bridge.respond(id, true)).rejects.toThrow(
        "nicht mehr gültig",
      );
    },
  );
  it.each(["wait", "stubborn"])(
    "cancels %s without proposing partial changes",
    async (prompt) => {
      const { bridge, events, send } = await setup();
      const task = send(prompt);
      await expect.poll(() => approval(events)).toBeTruthy();
      await expect(send("change")).rejects.toThrow("bereits");
      await bridge.stop();
      await task;
      expect(events.at(-1)).toMatchObject({
        type: "done",
        status: "interrupted",
      });
      expect(events.some((e) => e.type === "done" && e.project)).toBe(false);
      await send("explain");
      expect(events.at(-1)).toMatchObject({
        type: "done",
        status: "completed",
      });
    },
  );
  it.each([[], ["--config-options"]])(
    "selects models with advertised ACP capabilities: %j",
    async (...flags) => {
      const { send, log } = await setup(flags.flat());
      await send("explain", "flash");
      await send("explain");
      const calls = await fs.readFile(log, "utf8");
      expect(calls).toContain(
        flags.flat().length
          ? '"method":"session/set_config_option"'
          : '"method":"session/set_model"',
      );
      expect(calls).toContain(
        flags.flat().length ? '"value":"auto"' : '"modelId":"auto"',
      );
    },
  );
  it("rejects writes outside website data and prevents settings changes", async () => {
    const { events, send, folder } = await setup();
    await fs.writeFile(path.join(folder, "outside.txt"), "unchanged");
    await send("paths");
    expect(events.at(-1)).toMatchObject({ type: "done", status: "completed" });
    expect(await fs.readFile(path.join(folder, "outside.txt"), "utf8")).toBe(
      "unchanged",
    );
  });
  it("reports crashes, incomplete responses and incompatible protocols", async () => {
    const { events, send } = await setup();
    await send("crash");
    expect(events.at(-1)).toMatchObject({ type: "done", status: "failed" });
    await send("limit");
    expect(events.at(-1)).toMatchObject({ type: "done", status: "failed" });
    const { bridge } = await setup(["--bad-protocol"]);
    await expect(bridge.connect()).rejects.toThrow("ACP-Version");
  });
  it("releases sessions on reset and provides an actionable missing CLI error", async () => {
    const { bridge, log, send } = await setup();
    await send("explain");
    await bridge.reset();
    await send("explain");
    expect(
      (await fs.readFile(log, "utf8")).match(/"method":"initialize"/g),
    ).toHaveLength(2);
    const missing = new GeminiBridge(
      "unused",
      () => {},
      async () => null,
    );
    await expect(missing.connect()).rejects.toThrow(
      "Antigravity CLI (agy) nicht gefunden",
    );
  });
});
