import { _electron as electron, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const output = path.resolve("test-results/runtime-editor");
await fs.mkdir(output, { recursive: true });
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: path.resolve("dist/win-unpacked/WinWebBuilder.exe"), env });
const checks = [], errors = [];
let page;
const record = (message) => { checks.push(message); console.log("PASS", message); };
try {
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("BROWSER", m.text().slice(0, 500)); });
  await page.getByRole("button", { name: "Öffnen", exact: true }).waitFor();
  await page.getByRole("button", { name: "Erweiterte Bedienung", exact: true }).click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, path.resolve("examples/Kokolores-vollstaendig.wwb"));
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  const frame = () => page.frameLocator('iframe:not([data-runtime])').first();
  const select = async (file) => {
    await page.getByLabel("Projektseite").selectOption(file);
    await expect(page.locator(".preview-loading")).toHaveCount(0, { timeout: 15000 });
  };
  const signature = async () => frame().locator("[data-next-event] .post").evaluate(async (el) => {
    await document.fonts.ready;
    await Promise.all([...el.querySelectorAll("img")].map((img) => img.decode().catch(() => {})));
    const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
    return { text: el.textContent.replace(/\s+/g, " ").trim(), width: rect.width, height: rect.height, font: css.font, background: css.backgroundColor, images: [...el.querySelectorAll("img")].map((img) => ({ width: img.naturalWidth, height: img.naturalHeight })) };
  });
  for (const device of ["▰ Desktop", "▯ Mobil"]) {
    await page.getByRole("button", { name: device, exact: true }).click();
    await expect(frame().locator("[data-next-event] .post")).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".preview-loading")).toHaveCount(0);
    const editor = await signature();
    await page.screenshot({ path: path.join(output, device.endsWith("Mobil") ? "editor-mobile.png" : "editor-desktop.png") });
    await page.getByRole("button", { name: "▷ Vorschau", exact: true }).click();
    await expect(frame().locator("[data-next-event] .post")).toBeVisible();
    const preview = await signature();
    expect(editor.text).toBe(preview.text);
    expect(editor.images).toEqual(preview.images);
    expect(editor.images.every((img) => img.width > 0)).toBe(true);
    expect(editor.font).toBe(preview.font);
    expect(editor.background).toBe(preview.background);
    expect(Math.abs(editor.width - preview.width)).toBeLessThan(1);
    expect(Math.abs(editor.height - preview.height)).toBeLessThan(1);
    await page.getByRole("button", { name: "✎ Bearbeiten", exact: true }).click();
  }
  record("Nächstes Event auf index.html in Editor und Vorschau: gleicher Text, Bilder, Schrift, Farben und Abmessungen auf Desktop und Mobil");
  const runtime = page.frameLocator("iframe[data-runtime]");
  expect(await runtime.locator("body").evaluate(() => {
    let parentBlocked = false;
    try { void parent.document.body; } catch { parentBlocked = true; }
    return { parentBlocked, desktop: typeof window.desktop, node: typeof require };
  })).toEqual({ parentBlocked: true, desktop: "undefined", node: "undefined" });
  await runtime.locator("[data-next-event] .post__title").evaluate((el) => { el.textContent = "Spät dynamisch aktualisiert"; });
  await expect(frame().locator("[data-next-event]")).toContainText("Spät dynamisch aktualisiert");
  record("Spätere DOM-Aktualisierungen werden übernommen; Website bleibt vom Editor und Node isoliert");
  await frame().locator("[data-next-event] .post__title").click();
  await expect(page.locator(".inspector")).toContainText("Dynamischer Inhalt");
  await page.getByLabel("Padding gesamt", { exact: true }).fill("18px");
  await expect(frame().locator("[data-next-event]")).toHaveCSS("padding", "18px");
  await expect(frame().locator("[data-next-event] .post")).toBeVisible();
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  record("Dynamischer Event-Container auswählbar und gestaltbar; Undo erhält die Event-Karte");
  await page.getByRole("button", { name: "▰ Desktop", exact: true }).click();
  await select("index.html");
  const heading = frame().locator("h1"), original = await heading.textContent();
  await heading.dblclick();
  await heading.fill("Text bleibt im gerenderten Editor bearbeitbar");
  await page.getByRole("heading", { name: "Hier nimmt deine Idee Form an." }).click();
  await expect(heading).toHaveText("Text bleibt im gerenderten Editor bearbeitbar");
  await select("team.html"); await select("index.html");
  await expect(heading).toHaveText("Text bleibt im gerenderten Editor bearbeitbar");
  await expect(frame().locator("[data-next-event] .post")).toBeVisible();
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(heading).toHaveText(original);
  record("Normale Texte bleiben direkt editierbar; Seitenwechsel und Undo erhalten die dynamische Darstellung");
  await page.getByRole("button", { name: "Events bearbeiten", exact: true }).click();
  await page.getByRole("button", { name: "Expertenansicht (Code)", exact: true }).click();
  await page.getByLabel("Website-Datei", { exact: true }).selectOption({ label: "js/events.js" });
  const content = page.getByLabel("Dateiinhalt", { exact: true });
  await content.fill((await content.inputValue()).replace("Station Sound Vol.2", "Event-Daten synchron bearbeitet"));
  await page.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Schließen", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Schließen", exact: true }).click();
  await expect(frame().locator("[data-next-event]")).toContainText("Event-Daten synchron bearbeitet");
  await select("events.html");
  await expect(frame().locator("[data-event-grid] .post")).toHaveCount(3);
  await expect(frame().locator("[data-event-grid]")).toContainText("Event-Daten synchron bearbeitet");
  await page.getByRole("button", { name: "▷ Vorschau", exact: true }).click();
  await expect(frame().locator("[data-event-grid]")).toContainText("Event-Daten synchron bearbeitet");
  await page.getByRole("button", { name: "✎ Bearbeiten", exact: true }).click();
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  record("Bearbeitete Event-Daten aktualisieren index.html und events.html in beiden Ansichten");
  await select("404.html");
  await expect(frame().locator("canvas")).toHaveCSS("background-image", /^url\("data:image\/png;base64,/);
  await select("fotos.html");
  await frame().locator("[data-gallery] a").last().scrollIntoViewIfNeeded();
  await expect(frame().locator("[data-gallery] a").last()).toBeVisible();
  const reveal = frame().locator(".reveal").last();
  await reveal.scrollIntoViewIfNeeded();
  await expect(reveal).toHaveCSS("opacity", "1");
  await select("verein.html");
  await expect(frame().locator(".tl-panel:not([hidden])")).toHaveCount(1);
  await select("einblicke.html");
  await expect(page.getByLabel("Projektseite")).toHaveValue("einblicke.html");
  record("Canvas-Bild, Galerie, Laufzeit-Sichtbarkeit im Zeitstrahl und editierbare Weiterleitungsseite geprüft");
  expect(errors).toEqual([]);
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, "failure.png") }).catch(() => {});
  throw error;
} finally {
  await app.close();
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify({ checks, errors }, null, 2));
}
