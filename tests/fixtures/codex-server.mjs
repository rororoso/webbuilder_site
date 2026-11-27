// Local protocol fixture: no account, network, or model use.
import { createInterface } from "node:readline";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
let counter = 0,
  turnId = "",
  pending = "";
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line),
    p = m.params || {};
  const result = (value = {}) => send({ id: m.id, result: value });
  const done = (status = "completed") =>
    send({
      method: "turn/completed",
      params: { turn: { id: turnId, status } },
    });
  if (m.method === "initialize") result({ userAgent: "fixture" });
  else if (m.method === "windowsSandbox/readiness") result({ status: "ready" });
  else if (m.method === "command/exec") {
    if (process.argv.includes("--sandbox-failure"))
      send({
        id: m.id,
        error: {
          code: -32603,
          message: "helper_unknown_error: setup refresh had errors",
        },
      });
    else result({ exitCode: 0, stdout: "wwb-sandbox-ready", stderr: "" });
  } else if (m.method === "account/read")
    result({
      account: process.argv.includes("--api-account")
        ? { type: "apiKey" }
        : {
            type: "chatgpt",
            email: "fixture@example.test",
            planType: "plus",
          },
    });
  else if (m.method === "model/list")
    result({
      data: [{ model: "fixture", displayName: "Fixture", isDefault: true }],
    });
  else if (m.method === "account/login/start")
    result({
      type: "chatgpt",
      authUrl: "https://auth.openai.com/authorize?fixture=1",
    });
  else if (m.method === "thread/start")
    result({ thread: { id: "thread-fixture" } });
  else if (m.method === "turn/start") {
    turnId = "turn-" + ++counter;
    const text = p.input[0].text;
    result({ turn: { id: turnId } });
    if (text.endsWith("wait")) continue;
    if (text.endsWith("mcp-approval") || text.endsWith("mcp-form")) {
      pending = "mcp";
      send({
        id: pending,
        method: "mcpServer/elicitation/request",
        params: {
          threadId: "thread-fixture",
          turnId,
          serverName: "winweb_graft",
          mode: "form",
          message: "Allow Graft to read gallery data?",
          requestedSchema: text.endsWith("mcp-form")
            ? {
                type: "object",
                properties: {
                  label: { type: "string" },
                  count: { type: "integer" },
                  enabled: { type: "boolean" },
                },
                required: ["label", "count", "enabled"],
              }
            : { type: "object", properties: {} },
        },
      });
      continue;
    }
    if (text.endsWith("permissions")) {
      pending = "permissions";
      send({
        id: pending,
        method: "item/permissions/requestApproval",
        params: {
          cwd: process.cwd(),
          reason: "Read gallery data",
          permissions: {
            network: null,
            fileSystem: { read: [process.cwd()], write: null },
          },
        },
      });
      continue;
    }
    if (text.endsWith("unknown-request")) {
      pending = "unknown";
      send({ id: pending, method: "future/unknown", params: {} });
      continue;
    }
    if (text.endsWith("resolved")) {
      send({
        id: "stale",
        method: "item/commandExecution/requestApproval",
        params: { command: "fixture" },
      });
      send({
        method: "serverRequest/resolved",
        params: { threadId: "thread-fixture", requestId: "stale" },
      });
      done();
      continue;
    }
    if (text.endsWith("approval")) {
      pending = "approval";
      send({
        id: "approval",
        method: "item/commandExecution/requestApproval",
        params: { command: "fixture command" },
      });
      continue;
    }
    if (text.endsWith("question")) {
      pending = "question";
      send({
        id: "question",
        method: "item/tool/requestUserInput",
        params: {
          questions: [
            {
              id: "color",
              question: "Welche Farbe?",
              options: [{ label: "Blau", description: "Blue" }],
            },
          ],
        },
      });
      continue;
    }
    if (text.endsWith("change")) {
      const site = path.join(process.cwd(), "site.ts");
      const raw = await fs.readFile(site, "utf8");
      const data = JSON.parse(
        raw.slice("export default ".length).trim().slice(0, -1),
      );
      data.pages[0].title = "Agent website";
      await fs.writeFile(
        site,
        "export default " + JSON.stringify(data) + ";\n",
      );
    }
    if (text.endsWith("invalid"))
      await fs.writeFile(
        path.join(process.cwd(), "site.ts"),
        "process.exit();",
      );
    send({
      method: "item/agentMessage/delta",
      params: { itemId: turnId + "-message", delta: "Hello " },
    });
    send({
      method: "item/agentMessage/delta",
      params: { itemId: turnId + "-message", delta: "website" },
    });
    send({
      method: "item/completed",
      params: {
        item: {
          type: "agentMessage",
          id: turnId + "-message",
          text: "Hello website",
        },
      },
    });
    done();
  } else if (m.method === "turn/interrupt") {
    result();
    done("interrupted");
  } else if (m.id === pending && !m.method) {
    send({
      method: "item/completed",
      params: {
        item: {
          type: "agentMessage",
          id: turnId + "-message",
          text: JSON.stringify(m.result || m.error),
        },
      },
    });
    pending = "";
    done();
  }
}
