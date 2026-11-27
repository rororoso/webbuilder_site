import { _electron as electron, chromium, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const source = path.resolve(process.env.WWB_KOKO_SITE || "C:/Users/robin/Documents/Koko_Webs_Elia/kokolores-website");
const output = path.resolve("test-results/google-fonts-regression");
await fs.mkdir(output, { recursive: true });
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: path.resolve(process.env.WWB_EXECUTABLE_PATH || "dist/win-unpacked/WinWebBuilder.exe"), env });
const checks = [], errors = [];
let page, browser;
const watchdog = setTimeout(() => app.process().kill(), 150000);
const record = (text) => { checks.push(text); console.log("PASS", text); };
try {
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await app.evaluate(({ dialog }, input) => {
    globalThis.fontPaths = [[input]];
    globalThis.fontSave = "";
    globalThis.fontDownloads = [];
    const originalFetch = globalThis.fetch;
    globalThis.fontOriginalFetch = originalFetch;
    globalThis.fetch = async (input, options) => {
      const url = String(input);
      const response = await originalFetch(input, options);
      if (new URL(url).hostname === "fonts.gstatic.com") globalThis.fontDownloads.push(url);
      return response;
    };
    dialog.showOpenDialog = async () => { const paths = globalThis.fontPaths.shift(); return { canceled: !paths, filePaths: paths || [] }; };
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.fontSave });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, path.join(source, "index.html"));
  const queue = (paths) => app.evaluate((_e, value) => globalThis.fontPaths.push(value), paths);
  await page.getByRole("button", { name: "HTML importieren", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("HTML-Website importiert.", { timeout: 60000 });
  await expect(page.getByRole("dialog", { name: "Importbericht", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Projektseite").locator("option")).toHaveCount(12);
  await expect(page.locator(".preview-loading")).toHaveCount(0, { timeout: 20000 });
  const fonts = await page.evaluate(async () => {
    const doc = document.querySelector('iframe:not([data-runtime])').contentDocument;
    const result = {};
    for (const family of ["Rubik Spray Paint", "Sofia Sans"]) {
      const faces = await doc.fonts.load(`400 32px "${family}"`, "ÄÖÜäöüß");
      result[family] = faces.map((face) => ({ status: face.status, family: face.family }));
    }
    const bold = await doc.fonts.load('700 24px "Sofia Sans"', "Äöü variable Schrift");
    result.bold = bold.map((face) => ({ status: face.status, family: face.family }));
    return result;
  });
  for (const faces of Object.values(fonts)) {
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.every((face) => face.status === "loaded")).toBe(true);
  }
  const requests = await app.evaluate(() => globalThis.fontDownloads);
  const extensionless = requests.filter((url) => new URL(url).pathname === "/l/font");
  console.log("Live font downloads:", requests.length, "extensionless:", extensionless.length);
  await fs.writeFile(path.join(output, "fonts.json"), JSON.stringify({ fonts, downloads: requests }, null, 2));
  await page.screenshot({ path: path.join(output, "imported-original-site.png") });
  record("Originalwebsite mit allen zwölf Seiten ohne Importwarnung geladen; Rubik Spray Paint und variable Sofia Sans tatsächlich als Schriften geladen");

  const saved = path.join(output, "google-fonts.wwb");
  await app.evaluate((_e, file) => { globalThis.fontSave = file; }, saved);
  await page.getByRole("button", { name: "Speichern unter", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Gespeichert");
  const project = JSON.parse(await fs.readFile(saved, "utf8"));
  expect(project.assets.filter((a) => a.mime.startsWith("font/")).length).toBeGreaterThan(0);
  await app.evaluate(() => { globalThis.fetch = async () => { throw new Error("Netzwerk für Offline-Prüfung gesperrt"); }; });
  await queue([saved]);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page.getByLabel("Projektseite").locator("option")).toHaveCount(12);
  const exported = path.join(output, "export");
  await fs.mkdir(exported, { recursive: true });
  await queue([exported]);
  await page.getByRole("button", { name: "↗ Website exportieren", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Website exportiert", { timeout: 20000 });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const site = await browser.newPage();
  await site.route("**/*", (route) => /^(file:|data:)/.test(route.request().url()) ? route.continue() : route.abort());
  await site.goto(pathToFileURL(path.join(exported, "index.html")).href);
  const offline = await site.evaluate(async () => {
    const result = {};
    for (const family of ["Rubik Spray Paint", "Sofia Sans"]) {
      const faces = await document.fonts.load(`400 32px "${family}"`, "ÄÖÜäöüß");
      result[family] = faces.length > 0 && faces.every((face) => face.status === "loaded");
    }
    const bold = await document.fonts.load('700 24px "Sofia Sans"', "Äöü variable Schrift");
    result.bold = bold.length > 0 && bold.every((face) => face.status === "loaded");
    return result;
  });
  expect(Object.values(offline).every(Boolean)).toBe(true);
  expect(errors).toEqual([]);
  record("Projekt ohne Netzwerk wieder geöffnet und exportiert; beide Originalschriften und Sofia Sans in Gewicht 700 laden im externen Offline-Browser");

  // Replay the exact endpoint variant independently of Google's response
  // variation. Only CSS is replayed; font bytes come from the real endpoint.
  const fixture = path.join(output, "extensionless-source");
  await fs.mkdir(fixture, { recursive: true });
  const cssUrl = "https://fonts.googleapis.com/css2?family=Rubik+Spray+Paint&family=Sofia+Sans:wght@400..900&display=swap";
  const recordedCss = await fs.readFile(path.resolve("fixtures/google-fonts/variable-response.css"), "utf8");
  await fs.writeFile(path.join(fixture, "index.html"), `<head><link rel="stylesheet" href="${cssUrl.replaceAll("&", "&amp;")}"></head><body><h1>Originalschriften Äöüß</h1></body>`);
  await app.evaluate((_e, { cssUrl, css }) => {
    globalThis.fontEndpointRequests = [];
    globalThis.fetch = async (input, options) => {
      if (String(input) === cssUrl) return new Response(css, { headers: { "Content-Type": "text/css" } });
      globalThis.fontEndpointRequests.push(String(input));
      return globalThis.fontOriginalFetch(input, options);
    };
  }, { cssUrl, css: recordedCss });
  await queue([path.join(fixture, "index.html")]);
  await page.getByRole("button", { name: "HTML importieren", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("HTML-Website importiert.", { timeout: 30000 });
  await expect(page.getByRole("dialog", { name: "Importbericht", exact: true })).toHaveCount(0);
  expect(await app.evaluate(() => globalThis.fontEndpointRequests.some((url) => new URL(url).pathname === "/l/font"))).toBe(true);
  const regressionExport = path.join(output, "extensionless-export");
  await fs.mkdir(regressionExport, { recursive: true });
  await queue([regressionExport]);
  await page.getByRole("button", { name: "↗ Website exportieren", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Website exportiert", { timeout: 20000 });
  await site.goto(pathToFileURL(path.join(regressionExport, "index.html")).href);
  expect(await site.evaluate(async () => {
    const regular = await document.fonts.load('400 24px "Rubik Spray Paint"', "Äöüß");
    const variable = await document.fonts.load('700 24px "Sofia Sans"', "Äöüß");
    return regular.length > 0 && variable.length > 0 && [...regular, ...variable].every((face) => face.status === "loaded");
  })).toBe(true);
  expect(errors).toEqual([]);
  record("Endungslose /l/font-Variante in der EXE mit festgehaltener API-Antwort und echten Schriftdateien reproduziert; Offline-Browser lädt beide Schriften erfolgreich");
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, "failure.png") }).catch(() => {});
  throw error;
} finally {
  clearTimeout(watchdog);
  await browser?.close();
  await app.close();
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify({ checks, errors }, null, 2));
}
