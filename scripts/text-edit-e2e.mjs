import { _electron as electron, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const output = path.resolve("test-results/text-edit");
await fs.mkdir(output, { recursive: true });
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  executablePath: path.resolve(process.env.WWB_EXECUTABLE_PATH || "dist/win-unpacked/WinWebBuilder.exe"),
  env,
});
const checks = [], errors = [];
const record = (value) => { checks.push(value); console.log("PASS", value); };
try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(error.message));
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  }, path.resolve(process.env.WWB_KOKO_SITE || "C:/Users/robin/Documents/Koko_Website_HTML", "index.html"));
  await page.getByRole("button", { name: "HTML importieren", exact: true }).click();
  await page.getByLabel("Projektseite").selectOption("events.html");
  const frame = page.frameLocator("iframe").first();
  const poster = frame.locator(".rave-art .poster-title");
  const blur = () => page.getByRole("heading", { name: "Hier nimmt deine Idee Form an." }).click();
  const selectFirstText = () => poster.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el.firstChild);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  const edit = async (value) => {
    await poster.dblclick({ position: { x: 15, y: 15 } });
    await expect(poster).toHaveAttribute("contenteditable", "true");
    await selectFirstText();
    await page.keyboard.insertText(value);
  };
  const structure = async (title) => {
    await expect(poster).toContainText(title);
    await expect(poster.locator("br")).toHaveCount(1);
    await expect(poster.locator(".poster-outline")).toHaveText("VOL. 02");
  };
  await edit("STATION LIVE");
  await blur();
  await structure("STATION LIVE");
  record("Plakat-DIV direkt mit Doppelklick bearbeitet; Umbruch und formatierter Untertitel bleiben erhalten");
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await structure("STATION");
  await expect(poster).not.toContainText("LIVE");
  record("Rückgängig stellt Text und Struktur wieder her");

  await edit("VERWORFEN");
  await page.keyboard.press("Escape");
  await structure("STATION");
  await expect(poster).not.toContainText("VERWORFEN");
  record("Escape verwirft die Bearbeitung ohne Zeilenumbrüche oder Formatierung zu verlieren");

  await poster.click({ position: { x: 15, y: 15 } });
  await expect(page.getByLabel("Textabschnitt 1", { exact: true })).toHaveValue("STATION");
  await page.getByLabel("Textabschnitt 1", { exact: true }).fill("NEUE STATION");
  await page.getByLabel("Textabschnitt 2", { exact: true }).fill("NEUER SOUND");
  await structure("NEUE STATION");
  await expect(poster).toContainText("NEUER SOUND");
  await page.getByLabel("Projektseite").selectOption("team.html");
  await page.getByLabel("Projektseite").selectOption("events.html");
  await structure("NEUE STATION");
  await expect(poster).toContainText("NEUER SOUND");
  record("Textabschnitte im Eigenschaftenbereich editierbar und nach Seitenwechsel erhalten");

  const heading = frame.locator(".event-info h3").last();
  await heading.dblclick();
  await heading.fill("Station Sound – neuer Name");
  await blur();
  await expect(heading).toHaveText("Station Sound – neuer Name");
  record("Auch die normale Veranstaltungsüberschrift ist weiterhin direkt editierbar");

  await poster.dblclick({ position: { x: 15, y: 15 } });
  await selectFirstText();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("EXTRA");
  await blur();
  await expect(poster.locator("br")).toHaveCount(2);
  await expect(poster.locator(".poster-outline")).toHaveText("VOL. 02");
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await structure("NEUE STATION");
  record("Enter erzeugt einen neuen Zeilenumbruch; Undo erhält den Untertitel");

  const saved = path.join(output, "edited.wwb");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, saved);
  await page.getByRole("button", { name: "Speichern unter", exact: true }).click();
  await expect.poll(async () => {
    try { return JSON.parse(await fs.readFile(saved, "utf8")).pages.length; }
    catch { return 0; }
  }).toBe(5);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page.getByLabel("Projektseite")).toHaveValue("events.html");
  await structure("NEUE STATION");
  await expect(poster).toContainText("NEUER SOUND");
  await expect(heading).toHaveText("Station Sound – neuer Name");
  record("Gespeichertes Projekt erneut geöffnet: Plakat, Untertitel und Veranstaltungsname bleiben erhalten");
  await page.screenshot({ path: path.join(output, "event-text-edit.png") });
  expect(errors).toEqual([]);
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify({ date: new Date().toISOString(), checks, errors }, null, 2));
} finally {
  await app.close();
}
