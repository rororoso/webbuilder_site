import { _electron as electron, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
const output = path.resolve("test-results/codex");
await fs.mkdir(output, { recursive: true });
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
  await page.getByRole("button", { name: "✳ KI-Chat", exact: true }).click();
  await expect(
    page.getByRole("complementary", { name: "Codex Chat" }),
  ).toBeVisible();
  // Exercise the installed app-server handshake without making a model request.
  const actual = await page.evaluate(async () => {
    try {
      const status = await window.desktop.codex.connect();
      return {
        connected: status.connected,
        graft: status.graft,
        signedIn: !!status.account,
        authType: status.authType,
        models: status.models.length,
      };
    } catch (error) {
      return { error: String(error) };
    }
  });
  console.log("Installed Codex handshake:", JSON.stringify(actual));
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const send = (event) =>
      BrowserWindow.getAllWindows()[0].webContents.send("codex:event", event);
    let project, mode;
    for (const name of ["connect", "send", "stop", "reset", "respond"])
      ipcMain.removeHandler("codex:" + name);
    ipcMain.handle("codex:connect", () => ({
      connected: true,
      account: "Testkonto · plus",
      authType: "chatgpt",
      graft: true,
      models: [{ id: "fixture", name: "Codex Test", isDefault: true }],
    }));
    ipcMain.handle("codex:reset", () => {});
    ipcMain.handle("codex:send", (_event, input) => {
      project = structuredClone(input.project);
      mode = input.prompt;
      if (mode === "wait") return;
      send({
        type: "activity",
        id: "graft-" + mode,
        label: "winweb_graft · graft_find_code",
        detail: "[graft] tokens saved ≈ 1.250",
        done: true,
      });
      if (mode === "approve") {
        send({
          type: "approval",
          id: "permission",
          label: "Befehl erlauben?",
          detail: "graft build",
        });
        return;
      }
      project.title = "Codex E2E website";
      send({
        type: "message",
        id: "reply-" + mode,
        text: "**Fertig.** Deine Website ist aktualisiert.",
        delta: true,
      });
      send({ type: "done", status: "completed", project });
    });
    ipcMain.handle("codex:respond", (_event, id, answer) => {
      if (id === "permission") {
        if (answer !== true) throw new Error("Expected explicit approval");
        send({
          type: "question",
          id: "question",
          questions: [
            {
              id: "color",
              question: "Welche Farbe?",
              options: [{ label: "Blau", description: "Blue" }],
            },
          ],
        });
      } else {
        if (answer.color !== "Blau")
          throw new Error("Expected question answer");
        send({ type: "message", id: "answered", text: "Antwort erhalten." });
        send({ type: "done", status: "completed" });
      }
    });
    ipcMain.handle("codex:stop", () =>
      send({ type: "done", status: "interrupted" }),
    );
  });
  await page.getByRole("button", { name: "Codex erneut verbinden" }).click();
  await expect(page.locator(".codex-connection")).toContainText("Testkonto");
  const input = page.getByRole("textbox", { name: "Nachricht an Codex" });
  await input.fill("change");
  await input.press("Enter");
  await expect(
    page.getByRole("button", { name: "Änderungen übernehmen" }),
  ).toBeVisible();
  await expect(page.locator(".codex-message.assistant strong")).toHaveText(
    "Fertig.",
  );
  await page.screenshot({ path: path.join(output, "chat-proposal.png") });
  await page.getByRole("button", { name: "Änderungen übernehmen" }).click();
  await expect(page.locator(".project-heading > strong")).toHaveText(
    "Codex E2E website",
  );
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".project-heading > strong")).not.toHaveText(
    "Codex E2E website",
  );
  console.log("PASS: streamed chat, Graft activity, apply and undo");
  await input.fill("stale");
  await input.press("Enter");
  await expect(
    page.getByRole("button", { name: "Änderungen übernehmen" }),
  ).toBeVisible();
  await page.locator("[data-component]").first().click();
  await page.getByRole("button", { name: "Änderungen übernehmen" }).click();
  await expect(page.locator(".codex-message.error").last()).toContainText(
    "inzwischen geändert",
  );
  await page.getByRole("button", { name: "Verwerfen", exact: true }).click();
  console.log("PASS: concurrent editor changes are protected");
  await input.fill("approve");
  await input.press("Enter");
  await page.getByRole("button", { name: "Einmal erlauben" }).click();
  await page.getByLabel("Welche Farbe?").selectOption("Blau");
  await page.getByRole("button", { name: "Antwort senden" }).click();
  await expect(page.locator(".codex-log")).toContainText("Antwort erhalten");
  console.log("PASS: explicit permission and question responses");
  await input.fill("wait");
  await input.press("Enter");
  await page.getByRole("button", { name: "Codex stoppen" }).click();
  await expect(page.locator(".codex-log")).toContainText("Aufgabe gestoppt");
  await input.fill("Draft remains");
  await page.getByRole("button", { name: "Codex Chat schließen" }).click();
  await page.getByRole("button", { name: "✳ KI-Chat", exact: true }).click();
  await expect(input).toHaveValue("Draft remains");
  await page.getByRole("button", { name: "Neuer Codex Chat" }).click();
  await expect(input).toHaveValue("");
  await expect(page.locator(".codex-welcome")).toBeVisible();
  await page.screenshot({ path: path.join(output, "chat-empty.png") });
  console.log("PASS: stop, panel persistence and new chat");
  if (errors.length) throw new Error(errors.join("\n"));
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify({ actual, errors, passed: true }, null, 2),
  );
} finally {
  clearTimeout(watchdog);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app.close();
}
