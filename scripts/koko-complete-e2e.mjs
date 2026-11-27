import { _electron as electron, chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

const source = path.resolve(process.env.WWB_KOKO_SITE || "C:/Users/robin/Documents/Koko_Webs_Elia/kokolores-website");
const output = path.resolve("test-results/koko-complete");
await fs.mkdir(output, { recursive: true });
const checks = [], errors = [], visual = [];
const record = (text) => { checks.push(text); console.log("PASS", text); };
await build({ entryPoints: ["./electron/files.ts"], bundle: true, platform: "node", format: "cjs", outfile: path.join(output, "files.cjs") });
const { importFile, exportProject } = createRequire(import.meta.url)(path.join(output, "files.cjs"));
const imported = await importFile(path.join(source, "index.html"));
await fs.writeFile(path.join(output, "import-report.json"), JSON.stringify({ warnings: imported.warnings, pages: imported.project.pages.map((p) => p.path), assets: imported.project.assets.map((a) => a.path) }, null, 2));
expect(imported.warnings).toEqual([]);
expect(imported.project.pages).toHaveLength(12);
const exportDir = path.join(output, "website");
await exportProject(exportDir, imported.project);
for (const asset of imported.project.assets) {
  if (asset.path.startsWith("assets/wwb-google-fonts/")) continue;
  expect(await fs.readFile(path.join(exportDir, asset.path))).toEqual(await fs.readFile(path.join(source, asset.path)));
}
record("Alle 12 Seiten ohne Warnungen importiert; sämtliche Originalressourcen bytegenau exportiert");
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
let app, page, browser;
const saved = path.resolve("examples/Kokolores-vollstaendig.wwb");
await fs.mkdir(path.dirname(saved), { recursive: true });
try {
  if (!process.env.WWB_KOKO_VISUAL_ONLY) {
  app = await electron.launch({ executablePath: path.resolve("dist/win-unpacked/WinWebBuilder.exe"), env });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.getByRole("button", { name: "HTML importieren", exact: true }).waitFor();
  await app.evaluate(({ dialog }, file) => {
    globalThis.saves = [];
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.saves.shift() });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, path.join(source, "index.html"));
  await page.getByRole("button", { name: "HTML importieren", exact: true }).click();
  await expect(page.getByLabel("Projektseite").locator("option")).toHaveCount(12);
  expect(await page.getByRole("dialog", { name: "Importbericht" }).count()).toBe(0);
  const frame = () => page.frameLocator("iframe").first();
  const select = async (file) => { await page.getByLabel("Projektseite").selectOption(file); await expect(page.locator(".preview-loading")).toHaveCount(0, { timeout: 15000 }); await expect(frame().locator("body")).toBeAttached(); };
  for (const file of imported.project.pages.map((p) => p.path)) {
    await select(file);
    // The editor must never execute meta redirects.
    await expect(page.getByLabel("Projektseite")).toHaveValue(file);
    if (!["einblicke.html", "raeume.html"].includes(file)) await expect(frame().locator("h1")).toBeVisible();
    const broken = await frame().locator("body").evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => { img.loading = "eager"; return img.decode().catch(() => {}); }));
      return [...document.images].filter((img) => (img.getAttribute("src") || img.getAttribute("srcset")) && !img.naturalWidth).map((img) => img.getAttribute("src"));
    });
    expect(broken, file + " Editorbilder").toEqual([]);
    await page.screenshot({ path: path.join(output, "editor-" + file + ".png") });
  }
  record("Alle 12 Seiten im Editor einschließlich Redirects, Canvas, Schriften und responsiven Bildern geprüft");
  await select("index.html");
  const heading = frame().locator("h1");
  const original = await heading.textContent();
  await heading.dblclick();
  await heading.fill("KOKO TESTBEARBEITUNG");
  await page.getByRole("heading", { name: "Hier nimmt deine Idee Form an." }).click();
  await select("team.html"); await select("index.html");
  await expect(heading).toHaveText("KOKO TESTBEARBEITUNG");
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(heading).toHaveText(original);
  record("Visuelle Textbearbeitung, Seitenwechsel und Undo funktionieren");
  await page.getByRole("button", { name: "Events bearbeiten", exact: true }).click();
  await page.getByLabel("Website-Datei", { exact: true }).selectOption({ label: "js/events.js" });
  const content = page.getByLabel("Dateiinhalt", { exact: true });
  await content.fill((await content.inputValue()).replace("Station Sound Vol.2", "Station Sound TEST"));
  await page.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Schließen", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Schließen", exact: true }).click();
  await page.getByRole("button", { name: "▷ Vorschau", exact: true }).click();
  await select("events.html");
  await expect(frame().locator("[data-event-grid] .post")).toHaveCount(3);
  await expect(frame().locator("[data-event-grid]")).toContainText("Station Sound TEST");
  expect(await frame().locator("body").evaluate(() => {
    let parentBlocked = false;
    try { void parent.document.body; } catch { parentBlocked = true; }
    return { parentBlocked, desktop: typeof window.desktop, node: typeof require };
  })).toEqual({ parentBlocked: true, desktop: "undefined", node: "undefined" });
  await frame().locator('[data-filter="PARTY"]').click();
  await expect(frame().locator("[data-event-grid] .post:visible")).toHaveCount(1);
  await frame().locator('[data-filter=""]').click();
  const calendar = path.join(output, "event.ics");
  await app.evaluate(({ session }, file) => session.defaultSession.once("will-download", (_event, item) => item.setSavePath(file)), calendar);
  await frame().locator("[data-ics]").first().click();
  await expect.poll(async () => fs.readFile(calendar, "utf8").catch(() => "")).toContain("BEGIN:VCALENDAR");
  record("Zentrale Event-Datei bearbeitet; Eventfilter und Kalenderdownload funktionieren");
  await page.getByRole("button", { name: "▯ Mobil", exact: true }).click();
  await frame().locator(".menu-btn").click();
  await expect(frame().locator("#menu")).toBeVisible();
  await frame().locator('#menu a[href="fotos.html"]').click();
  await expect(page.getByLabel("Projektseite")).toHaveValue("fotos.html");
  await frame().locator("[data-gallery] a").first().click();
  await expect(frame().locator("dialog.lightbox")).toBeVisible();
  const before = await frame().locator("[data-lb-img]").getAttribute("src");
  await frame().locator("[data-lb-next]").click();
  expect(await frame().locator("[data-lb-img]").getAttribute("src")).not.toBe(before);
  await expect.poll(() => frame().locator("[data-lb-img]").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await frame().locator("[data-lb-close]").click();
  record("Mobiles Menü, Navigation und Fotogalerie einschließlich Weiterblättern geprüft");
  await select("verein.html");
  await frame().locator("[data-tl-next]").click();
  await expect(frame().locator(".stop").nth(1)).toHaveAttribute("aria-selected", "true");
  await frame().locator("[data-tl-play]").click();
  await expect(frame().locator("[data-tl-play]")).toHaveAttribute("aria-pressed", "true");
  await select("team.html");
  await frame().locator(".pass").first().click();
  await expect(frame().locator("dialog.match")).toBeVisible();
  await frame().locator("[data-yes]").click();
  await frame().locator("[data-undo]").click();
  await frame().locator("[data-close]").click();
  record("Vereins-Zeitstrahl mit Autoplay und Team-Match mit Undo geprüft");
  await select("404.html");
  await expect(frame().locator("canvas")).toBeVisible();
  await frame().locator("[data-start]").click();
  await expect(frame().locator("[data-overlay]")).toHaveAttribute("hidden", "");
  await expect.poll(() => frame().locator("[data-score]").textContent()).not.toBe("0");
  await select("kontakt.html");
  await frame().locator("[data-contact-form] button[type=submit]").click();
  await expect(frame().locator("#f-name")).toHaveAttribute("aria-invalid", "true");
  await frame().locator("#f-thema").selectOption({ label: "Booking" });
  await expect(frame().locator("[data-booking-note]")).toBeVisible();
  await frame().locator("[data-map-load]").click();
  await expect(frame().locator("[data-map] iframe")).toHaveAttribute("src", /^https:\/\/www.google.com\/maps/);
  await expect(frame().frameLocator("[data-map] iframe").locator("body")).toContainText(/Google|Karte|Maps|Bahnhof|Kokolores/, { timeout: 20000 });
  await frame().locator("[data-map] iframe").screenshot({ path: path.join(output, "map.png") });
  record("404-Spiel läuft; Kontaktformular validiert, Booking-Hinweis und Online-Karte funktionieren");
  await select("einblicke.html");
  await expect(page.getByLabel("Projektseite")).toHaveValue("fotos.html");
  await select("raeume.html");
  await expect(page.getByLabel("Projektseite")).toHaveValue("kontakt.html");
  record("Beide Weiterleitungsseiten funktionieren in der Vorschau");
  await page.getByRole("button", { name: "✎ Bearbeiten", exact: true }).click();
  // Remove the deliberate test edit before delivering the project.
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await select("index.html");
  await app.evaluate((_e, file) => globalThis.saves.push(file), saved);
  await page.getByRole("button", { name: "Speichern unter", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Gespeichert");
  await app.close(); app = null;
  app = await electron.launch({ executablePath: path.resolve("dist/win-unpacked/WinWebBuilder.exe"), env });
  page = await app.firstWindow();
  await page.getByRole("button", { name: "Öffnen", exact: true }).waitFor();
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); dialog.showMessageBox = async () => ({ response: 1 }); }, saved);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page.getByLabel("Projektseite").locator("option")).toHaveCount(12);
  await expect(frame().locator("h1")).toBeVisible();
  record("Vollständiges portables Projekt gespeichert und nach Neustart wieder geöffnet");
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const file of imported.project.pages.map((p) => p.path)) for (const width of [375, 1200]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", deviceScaleFactor: 1 });
    await context.addInitScript(() => {
      const NativeDate = Date;
      window.Date = class extends NativeDate {
        constructor(...args) { super(...(args.length ? args : ["2026-11-25T12:00:00Z"])); }
        static now() { return new NativeDate("2026-11-25T12:00:00Z").getTime(); }
      };
    });
    const screenshots = [];
    for (const folder of [source, exportDir]) {
      const site = await context.newPage();
      site.on("pageerror", (e) => errors.push(file + ": " + e.message));
      await site.goto(pathToFileURL(path.join(folder, file)).href);
      if (file === "einblicke.html") await site.waitForURL(/\/fotos\.html$/);
      if (file === "raeume.html") await site.waitForURL(/\/kontakt\.html#proberaum$/);
      await site.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((img) => { img.loading = "eager"; return img.decode().catch(() => {}); })); });
      await site.screenshot({ path: path.join(output, (folder === source ? "original-" : "export-") + file + "-" + width + ".png"), fullPage: true, animations: "disabled" }).then((s) => screenshots.push(s));
      await site.close();
    }
    const a = PNG.sync.read(screenshots[0]), b = PNG.sync.read(screenshots[1]);
    const sameSize = a.width === b.width && a.height === b.height;
    const pixels = sameSize ? pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.1 }) : null;
    visual.push({ file, width, originalHeight: a.height, exportHeight: b.height, pixels, fraction: pixels === null ? null : pixels / (a.width * a.height) });
    expect(sameSize, file + " dimensions").toBe(true);
    // Small glyph rasterization differences occur between remote and localized
    // variable fonts. Layout dimensions must still match exactly.
    expect(pixels / (a.width * a.height), file + " visual difference").toBeLessThan(0.0025);
    await context.close();
  }
  record("Alle 12 Original- und Exportseiten bei 375 und 1200 Pixeln gerendert und verglichen");
  expect(errors).toEqual([]);
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, "failure.png") }).catch(() => {});
  throw error;
} finally {
  if (browser) await browser.close();
  if (app) await app.close();
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify({ source, checks, errors, visual }, null, 2));
}
