import readline from "node:readline";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const args = process.argv.slice(2);
const log = args.find((arg) => arg.startsWith("--log="))?.slice(6);
let authenticated = !args.includes("--unauthenticated");
let sessionCount = 0;
let session = "";
let prompt;
let sequence = 1000;
const pending = new Map();
const send = (value) =>
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...value }) + "\n");
const result = (id, value = {}) => send({ id, result: value });
const error = (id, message, code = -32000) =>
  send({ id, error: { code, message } });
const call = (method, params) =>
  new Promise((resolve) => {
    const id = ++sequence;
    pending.set(id, resolve);
    send({ id, method, params: { sessionId: session, ...params } });
  });
const update = (value) =>
  send({
    method: "session/update",
    params: { sessionId: session, update: value },
  });
async function handle(message) {
  if (log) await fs.appendFile(log, JSON.stringify(message) + "\n");
  if (!message.method) {
    pending.get(message.id)?.(message);
    pending.delete(message.id);
    return;
  }
  const { id, method, params } = message;
  if (method === "initialize") {
    if (
      !args.includes("acp") ||
      !args.includes("--sandbox") ||
      args.includes("--dangerously-skip-permissions") ||
      params.clientCapabilities.terminal !== false
    )
      return error(id, "Unsafe launch");
    return result(id, {
      protocolVersion: args.includes("--bad-protocol") ? 99 : 1,
      authMethods: [{ id: "oauth-personal" }],
      agentInfo: { version: "fixture" },
    });
  }
  if (method === "authenticate") {
    authenticated = true;
    return result(id);
  }
  if (method === "session/new") {
    if (!authenticated)
      return error(id, "Authentication required: API key is missing.");
    session = "gemini-session-" + ++sessionCount;
    const context = await call("fs/read_text_file", {
      path: path.resolve("GEMINI.md"),
    });
    if (context.error || !context.result.content.includes("WinWebBuilder"))
      return error(id, "Session context unavailable");
    const models = args.includes("--config-options")
      ? {
          configOptions: [
            {
              id: "thought_level",
              category: "thought_level",
              type: "select",
              currentValue: "medium",
              options: [
                { value: "low", name: "Low" },
                { value: "medium", name: "Medium" },
                { value: "high", name: "High" },
              ],
            },
            {
              id: "model-choice",
              category: "model",
              type: "select",
              currentValue: "auto",
              options: [
                { value: "auto", name: "Automatic" },
                { value: "flash", name: "Flash" },
              ],
            },
          ],
        }
      : {
          models: {
            currentModelId: "auto",
            availableModels: [
              { modelId: "auto", name: "Automatic" },
              { modelId: "flash", name: "Flash" },
            ],
          },
        };
    return result(id, {
      sessionId: session,
      ...models,
      modes: { currentModeId: "default", availableModes: [{ id: "default" }] },
    });
  }
  if (
    method === "session/set_mode" ||
    method === "session/set_model" ||
    method === "session/set_config_option"
  )
    return result(id);
  if (method === "session/cancel") {
    if (prompt?.stubborn) return;
    if (prompt) {
      result(prompt.id, { stopReason: "cancelled" });
      prompt = undefined;
    }
    return;
  }
  if (method !== "session/prompt") return error(id, "Method not found", -32601);
  const text = params.prompt.at(-1).text.split("\n\n").at(-1);
  prompt = { id, stubborn: text === "stubborn" };
  if (text === "crash") process.exit(2);
  update({
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: "Gemini " },
  });
  update({
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: "antwortet." },
  });
  update({
    sessionUpdate: "tool_call",
    toolCallId: "tool1",
    title: "Website lesen",
    kind: "read",
    status: "in_progress",
  });
  update({
    sessionUpdate: "tool_call_update",
    toolCallId: "tool1",
    status: "completed",
  });
  if (["approve", "reject", "wait", "stubborn"].includes(text)) {
    const permission = await call("session/request_permission", {
      toolCall: {
        title: "Website ändern",
        kind: "edit",
        rawInput: { file_path: path.resolve("site.ts") },
      },
      options: [
        { optionId: "always", kind: "allow_always" },
        { optionId: "once", kind: "allow_once" },
        { optionId: "no", kind: "reject_once" },
      ],
    });
    if (["wait", "stubborn"].includes(text)) return;
    if (permission.result?.outcome?.optionId !== "once") {
      result(id, { stopReason: "end_turn" });
      return;
    }
  }
  if (text === "paths") {
    await fs.symlink(
      path.dirname(process.cwd()),
      path.resolve("nodes/link"),
      "junction",
    );
    const paths = [
      path.resolve("../outside.txt"),
      path.resolve("winweb-settings.json"),
      path.resolve("GEMINI.md"),
      path.resolve("nodes/link/test.ts"),
    ];
    for (const file of paths) {
      const response = await call("fs/write_text_file", {
        path: file,
        content: "must not be written",
      });
      if (!response.error) return error(id, "Unexpected path access: " + file);
    }
    const response = await call("fs/read_text_file", {
      path: path.resolve("../outside.txt"),
    });
    if (!response.error) return error(id, "Unexpected outside read");
  }
  if (["change", "approve", "invalid"].includes(text)) {
    const site = await call("fs/read_text_file", {
      path: path.resolve("site.ts"),
    });
    const data = JSON.parse(
      site.result.content.trim().slice("export default ".length, -1),
    );
    data.pages[0].title = "Gemini-Testwebsite";
    const response = await call("fs/write_text_file", {
      path: path.resolve("site.ts"),
      content:
        text === "invalid"
          ? "export default process.exit();"
          : "export default " + JSON.stringify(data) + ";\n",
    });
    if (response.error) return error(id, response.error.message);
  }
  if (text === "limit") result(id, { stopReason: "max_tokens" });
  else result(id, { stopReason: "end_turn" });
  prompt = undefined;
}
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  void handle(JSON.parse(line)).catch((err) => {
    process.stderr.write(String(err));
    process.exit(1);
  });
});
