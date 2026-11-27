// Real app-server / Graft approval round trip; no model request or website edit.
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const output = path.resolve("test-results/codex/permissions");
await fs.mkdir(output, { recursive: true });
const helpers = path.join(output, "helpers.cjs");
await build({
  stdin: {
    contents:
      'export { CodexBridge, findLocalTool } from "./electron/codex"; export { writeWorkspace } from "./electron/agent-workspace"; export { newProject } from "./src/components/catalog";',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: helpers,
});
const { CodexBridge, findLocalTool, writeWorkspace, newProject } =
  createRequire(import.meta.url)(helpers);
const temporary = await fs.mkdtemp(
  path.join(os.tmpdir(), "wwb-permissions-check-"),
);
const received = [];
const bridge = new CodexBridge(
  temporary,
  (event) => {
    if (event.type === "error") console.log("BRIDGE ERROR:", event.message);
    if (event.type === "approval") {
      const approval = bridge.approvals.get(event.id);
      if (
        approval?.params?.serverName === "winweb_graft" &&
        approval.method === "mcpServer/elicitation/request"
      ) {
        console.log("APPROVAL displayed: website Graft access");
        void bridge.respond(event.id, true);
      }
    }
  },
  async () => {
    throw new Error("No browser flow expected");
  },
  process.argv.includes("--vscode")
    ? async (name) => {
        if (name !== "codex") return findLocalTool(name);
        const extensions = path.join(os.homedir(), ".vscode", "extensions");
        const installed = (await fs.readdir(extensions))
          .filter((entry) => entry.startsWith("openai.chatgpt-"))
          .sort()
          .reverse();
        const command = path.join(
          extensions,
          installed[0],
          "bin",
          "windows-x86_64",
          "codex.exe",
        );
        return { command, args: [] };
      }
    : undefined,
);
const receive = bridge.receive.bind(bridge);
bridge.receive = (message) => {
  if (message.method && message.id !== undefined) {
    received.push({ method: message.method, params: message.params });
    console.log("SERVER REQUEST:", message.method);
  }
  receive(message);
};
try {
  await bridge.connect();
  await writeWorkspace(bridge.workspace, newProject());
  await bridge.buildGraph();
  const readiness = await bridge.request("windowsSandbox/readiness", {});
  console.log("SANDBOX:", JSON.stringify(readiness));
  const config = await bridge.request("config/read", { includeLayers: false });
  console.log(
    "RUNTIME CONFIG:",
    JSON.stringify(
      Object.fromEntries(
        Object.entries(config.config).filter(([key]) =>
          /node|runtime|windows/.test(key),
        ),
      ),
    ),
  );
  const { thread } = await bridge.request("thread/start", {
    cwd: bridge.workspace,
    sandbox: "workspace-write",
    approvalPolicy: "on-request",
    approvalsReviewer: "user",
    ephemeral: true,
  });
  const result = await bridge.request("mcpServer/tool/call", {
    threadId: thread.id,
    server: "winweb_graft",
    tool: "graft_repo_map",
    arguments: {},
  });
  console.log("GRAFT RESULT:", JSON.stringify(result).slice(0, 1500));
  const command = await bridge.request("command/exec", {
    command: [
      "powershell.exe",
      "-NoProfile",
      "-Command",
      "Write-Output 'wwb-sandbox-ok'",
    ],
    cwd: bridge.workspace,
    sandboxPolicy: {
      type: "workspaceWrite",
      writableRoots: [bridge.workspace],
      networkAccess: false,
    },
    timeoutMs: 15000,
  });
  console.log("COMMAND RESULT:", JSON.stringify(command).slice(0, 2000));
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify({ readiness, received, result, command }, null, 2),
  );
} finally {
  bridge.dispose();
  if (path.dirname(path.resolve(temporary)) === path.resolve(os.tmpdir()))
    await fs.rm(temporary, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
}
