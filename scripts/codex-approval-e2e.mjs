// Exercise raw app-server permission messages through the bridge, IPC and chat UI.
import { _electron as electron, expect } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
const output = path.resolve("test-results/codex/approval-e2e");
await fs.mkdir(output, { recursive: true });
const helper = path.join(output, "bridge.cjs");
await build({
  entryPoints: [path.resolve("electron/codex.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: helper,
});
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  executablePath: path.resolve("dist/win-unpacked/WinWebBuilder.exe"),
  env,
  timeout: 30000,
});
const watchdog = setTimeout(() => app.process().kill(), 90000);
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await app.evaluate(
    async ({ ipcMain, BrowserWindow }, { helper, output, fixture }) => {
      const { createRequire } = process.getBuiltinModule("module");
      const { CodexBridge } = createRequire(helper)(helper);
      const window = BrowserWindow.getAllWindows()[0];
      const bridge = new CodexBridge(
        output,
        (event) => window.webContents.send("codex:event", event),
        async () => {},
        async (name) =>
          name === "codex"
            ? { command: process.execPath, args: [fixture] }
            : null,
      );
      for (const name of ["connect", "send", "respond", "reset", "stop"])
        ipcMain.removeHandler("codex:" + name);
      ipcMain.handle("codex:connect", () => bridge.connect());
      ipcMain.handle("codex:send", (_event, request) => bridge.send(request));
      ipcMain.handle("codex:respond", (_event, id, answer) =>
        bridge.respond(id, answer),
      );
      ipcMain.handle("codex:reset", () => bridge.reset());
      ipcMain.handle("codex:stop", () => bridge.stop());
      window.once("closed", () => bridge.dispose());
    },
    {
      helper,
      output,
      fixture: path.resolve("tests/fixtures/codex-server.mjs"),
    },
  );
  await page.getByRole("button", { name: "✳ KI-Chat", exact: true }).click();
  await expect(page.locator(".codex-connection")).toContainText("fixture@");
  const input = page.getByRole("textbox", { name: "Nachricht an Codex" });
  for (const prompt of ["mcp-approval", "permissions"]) {
    await input.fill(prompt);
    await input.press("Enter");
    await expect(
      page.getByRole("button", { name: "Einmal erlauben" }),
    ).toBeVisible();
    await page.screenshot({ path: path.join(output, prompt + ".png") });
    await page.getByRole("button", { name: "Einmal erlauben" }).click();
    await expect(
      page.getByRole("button", { name: "Codex stoppen" }),
    ).not.toBeVisible();
    await expect(page.locator(".codex-message.assistant").last()).toContainText(
      prompt === "mcp-approval" ? '"action":"accept"' : '"scope":"turn"',
    );
    console.log(
      "PASS raw protocol → visible prompt → accepted response:",
      prompt,
    );
  }
  await input.fill("mcp-approval");
  await input.press("Enter");
  await page.getByRole("button", { name: "Ablehnen", exact: true }).click();
  await expect(page.locator(".codex-message.assistant").last()).toContainText(
    '"action":"decline"',
  );
  console.log("PASS explicit user denial is preserved");
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  clearTimeout(watchdog);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app.close();
}
