import { _electron as electron, expect } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";

const output = path.resolve("test-results/gemini");
await fs.mkdir(output, { recursive: true });
await build({
  entryPoints: ["electron/gemini.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: path.join(output, "gemini.cjs"),
});
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  executablePath: path.resolve("dist/win-unpacked/WinWebBuilder.exe"),
  env,
  timeout: 30000,
});
const watchdog = setTimeout(() => app.process().kill(), 120000);
const errors = [];
try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(error.message));
  const actual = await page.evaluate(async () => {
    try {
      const status = await window.desktop.gemini.connect();
      return {
        connected: status.connected,
        authenticated: !!status.authType,
        engine: status.engine,
        models: status.models.length,
        efforts: status.efforts?.length || 0,
        graft: status.graft,
      };
    } catch (error) {
      return { error: String(error) };
    }
  });
  console.log("Installed Antigravity EXE handshake:", JSON.stringify(actual));
  await app.evaluate(
    async ({ ipcMain, BrowserWindow }, { output, fixture }) => {
      const { createRequire } = process.getBuiltinModule("node:module");
      const { GeminiBridge } = createRequire(output + "/loader.cjs")(
        output + "/gemini.cjs",
      );
      const window = BrowserWindow.getAllWindows()[0];
      const bridge = new GeminiBridge(
        output + "/agent",
        (event) => {
          if (!window.isDestroyed())
            window.webContents.send("gemini:event", event);
        },
        async (name) =>
          name === "antigravity"
            ? {
                command: process.execPath,
                args: [
                  fixture,
                  "--unauthenticated",
                  "--config-options",
                  "acp",
                  "--sandbox",
                  "--log=" + output + "/rpc.jsonl",
                ],
              }
            : null,
      );
      window.on("closed", () => bridge.dispose());
      for (const name of [
        "connect",
        "login",
        "send",
        "respond",
        "stop",
        "reset",
      ]) {
        ipcMain.removeHandler("gemini:" + name);
        ipcMain.handle("gemini:" + name, (_event, ...args) =>
          bridge[name](...args),
        );
      }
      ipcMain.removeHandler("codex:connect");
      ipcMain.handle("codex:connect", () => ({
        connected: true,
        account: "Codex-Testkonto",
        authType: "chatgpt",
        graft: true,
        models: [],
      }));
    },
    { output, fixture: path.resolve("tests/fixtures/gemini-server.mjs") },
  );
  await page.getByRole("button", { name: "✳ KI-Chat", exact: true }).click();
  const codex = page.getByRole("complementary", { name: "Codex Chat" });
  await expect(codex.locator(".codex-connection")).toContainText(
    "Codex-Testkonto",
  );
  await codex
    .getByRole("textbox", { name: "Nachricht an Codex" })
    .fill("Codex-Entwurf bleibt");
  await codex.getByLabel("KI-Anbieter").selectOption("gemini");
  const gemini = page.getByRole("complementary", { name: "Gemini Chat" });
  await expect(gemini).toBeVisible();
  await gemini.getByRole("button", { name: "Mit Google anmelden ↗" }).click();
  await expect(gemini.locator(".codex-connection")).toContainText(
    "Mit Google angemeldet",
  );
  await expect(gemini.getByLabel("Codex Denktiefe")).toHaveCount(0);
  await gemini.getByLabel("Gemini Denktiefe").selectOption("high");
  await gemini.getByLabel("Gemini Modell").selectOption("flash");
  const input = gemini.getByRole("textbox", { name: "Nachricht an Gemini" });
  const originalTitle = await page
    .locator(".project-heading > strong")
    .textContent();
  await input.fill("change");
  await input.press("Enter");
  await expect(
    gemini.getByRole("button", { name: "Änderungen übernehmen" }),
  ).toBeVisible();
  await expect(gemini.locator(".codex-message.assistant")).toContainText(
    "Gemini antwortet.",
  );
  await gemini.getByText("Änderungen ansehen", { exact: true }).click();
  await page.screenshot({ path: path.join(output, "gemini-proposal.png") });
  await gemini.getByRole("button", { name: "Änderungen übernehmen" }).click();
  await expect(page.locator(".project-heading > strong")).toHaveText(
    "Gemini-Testwebsite",
  );
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".project-heading > strong")).toHaveText(
    originalTitle,
  );
  console.log(
    "PASS: Google login, models, ACP streaming, file edits, review, apply and undo",
  );

  await input.fill("approve");
  await input.press("Enter");
  await gemini.getByRole("button", { name: "Einmal erlauben" }).click();
  await expect(
    gemini.getByRole("button", { name: "Änderungen übernehmen" }),
  ).toBeVisible();
  await gemini.getByRole("button", { name: "Verwerfen", exact: true }).click();
  await input.fill("wait");
  await input.press("Enter");
  await expect(
    gemini.getByRole("button", { name: "Einmal erlauben" }),
  ).toBeVisible();
  await expect(gemini.getByLabel("KI-Anbieter")).toBeDisabled();
  await gemini.getByRole("button", { name: "Gemini stoppen" }).click();
  await expect(gemini.locator(".codex-log")).toContainText("Aufgabe gestoppt");
  console.log(
    "PASS: single-use approval and cancellation through the real bridge",
  );

  await input.fill("Gemini-Entwurf bleibt");
  await gemini.getByLabel("KI-Anbieter").selectOption("codex");
  await expect(
    codex.getByRole("textbox", { name: "Nachricht an Codex" }),
  ).toHaveValue("Codex-Entwurf bleibt");
  await expect(codex.locator(".codex-message.assistant")).toHaveCount(0);
  await codex.getByLabel("KI-Anbieter").selectOption("gemini");
  await expect(input).toHaveValue("Gemini-Entwurf bleibt");
  await gemini.getByRole("button", { name: "Gemini Chat schließen" }).click();
  await page.getByRole("button", { name: "✳ KI-Chat", exact: true }).click();
  await expect(input).toHaveValue("Gemini-Entwurf bleibt");
  console.log(
    "PASS: separate histories and drafts across provider switches and closing the panel",
  );

  await input.fill("change");
  await input.press("Enter");
  await expect(
    gemini.getByRole("button", { name: "Änderungen übernehmen" }),
  ).toBeVisible();
  await page.locator("[data-component]").first().click();
  await gemini.getByRole("button", { name: "Änderungen übernehmen" }).click();
  await expect(gemini.locator(".codex-message.error").last()).toContainText(
    "inzwischen geändert",
  );
  await gemini.getByRole("button", { name: "Verwerfen", exact: true }).click();
  await gemini.getByRole("button", { name: "Neuer Gemini Chat" }).click();
  await expect(input).toHaveValue("");
  await expect(gemini.locator(".codex-welcome")).toBeVisible();
  await page.screenshot({ path: path.join(output, "gemini-empty.png") });
  console.log("PASS: conflict protection and new chat");
  if (errors.length) throw new Error(errors.join("\n"));
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify(
      {
        passed: true,
        actual,
        errors,
        note: "Real ACP bridge with local simulated Gemini agent; no live model requests",
      },
      null,
      2,
    ),
  );
} finally {
  clearTimeout(watchdog);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app.close();
}
