import { spawn } from "node:child_process";
import { createServer } from "vite";
await import("./build-electron.mjs");
const server = await createServer();
await server.listen();
const electron = (await import("electron")).default;
const env = { ...process.env, WWB_DEV_URL: server.resolvedUrls.local[0] };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ["."], { stdio: "inherit", env });
child.on("exit", async () => {
  await server.close();
  process.exit();
});
