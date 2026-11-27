// Verify Graft's real MCP endpoint and Codex's effective MCP config. No inference.
import { build } from "esbuild";
import { createRequire } from "node:module";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const output = path.resolve("test-results/codex/local");
await fs.mkdir(output, { recursive: true });
const file = path.join(output, "helpers.cjs");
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
  outfile: file,
});
const { CodexBridge, findLocalTool, writeWorkspace, newProject } =
  createRequire(import.meta.url)(file);
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "wwb-graft-check-"));
const bridge = new CodexBridge(
  temporary,
  () => {},
  async () => {},
);
let child;
try {
  const status = await bridge.connect();
  if (!status.connected || !status.graft)
    throw new Error("Local Codex or Graft is unavailable");
  await writeWorkspace(bridge.workspace, newProject());
  const tool = await findLocalTool("graft");
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    HOME: process.env.HOME || process.env.USERPROFILE,
  };
  const built = await promisify(execFile)(
    tool.command,
    [...tool.args, "build", bridge.workspace],
    { env, windowsHide: true, timeout: 60000 },
  );
  console.log(built.stdout);
  const config = await bridge.request("config/read", { includeLayers: false });
  const effective = config.config.mcp_servers.winweb_graft;
  if (!effective || !effective.args.includes(bridge.workspace))
    throw new Error(
      "Codex did not receive the website Graft MCP configuration",
    );
  console.log("PASS: Codex effective configuration includes website Graft MCP");
  child = spawn(tool.command, [...tool.args, "mcp", bridge.workspace], {
    env,
    windowsHide: true,
    stdio: "pipe",
    cwd: bridge.workspace,
  });
  child.stderr.resume();
  let serial = 0;
  const pending = new Map();
  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const message = JSON.parse(line),
        fn = pending.get(message.id);
      if (fn) {
        pending.delete(message.id);
        fn(message);
      }
    } catch {
      /* Ignore non-protocol lines. */
    }
  });
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(
        () => reject(new Error("MCP timeout: " + method)),
        20000,
      );
      pending.set(id, (response) => {
        clearTimeout(timer);
        response.error
          ? reject(new Error(JSON.stringify(response.error)))
          : resolve(response.result);
      });
      child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n",
      );
    });
  await request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "winwebbuilder-verification", version: "1.0" },
  });
  child.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
      "\n",
  );
  const list = await request("tools/list", {});
  if (!list.tools.some((tool) => tool.name === "graft_find_code"))
    throw new Error("Graft navigation tool missing");
  const map = await request("tools/call", {
    name: "graft_repo_map",
    arguments: {},
  });
  const text = map.content.map((part) => part.text || "").join("\n");
  if (!text.includes("nodes/"))
    throw new Error("Website node files were not indexed: " + text);
  console.log("PASS: real Graft MCP indexes the editable website nodes");
  console.log(text);
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify(
      { passed: true, tools: list.tools.map((tool) => tool.name), map: text },
      null,
      2,
    ),
  );
} finally {
  bridge.dispose();
  child?.stdin.end();
  child?.kill();
  if (path.dirname(path.resolve(temporary)) !== path.resolve(os.tmpdir()))
    throw new Error("Invalid verification directory");
  await fs.rm(temporary, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
