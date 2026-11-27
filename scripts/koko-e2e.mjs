import { _electron as electron, chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
const source = path.resolve(
  process.env.WWB_KOKO_SITE || "C:/Users/robin/Documents/Koko_Website_HTML",
);
const output = path.resolve("test-results/koko");
await fs.mkdir(output, { recursive: true });
await fs.mkdir("examples", { recursive: true });
const checks = [],
  visual = [],
  errors = [];
const record = (text) => {
  checks.push(text);
  console.log("PASS", text);
};
await build({
  entryPoints: ["./electron/files.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: path.join(output, "files.cjs"),
});
const { importFile } = createRequire(import.meta.url)(
  path.join(output, "files.cjs"),
);
const imported = await importFile(path.join(source, "index.html"));
await fs.writeFile(
  path.join(output, "import-report.json"),
  JSON.stringify(
    {
      warnings: imported.warnings,
      pages: imported.project.pages.map((p) => p.path),
      resources: imported.project.assets.map((a) => ({
        path: a.path,
        mime: a.mime,
        bytes: Buffer.from(a.data, "base64").length,
      })),
    },
    null,
    2,
  ),
);
expect(imported.warnings).toEqual([]);
expect(imported.project.pages).toHaveLength(5);
record(
  "Originalordner vollständig ohne Importwarnungen gelesen: fünf Seiten, Schriften, CSS, Skripte und Lizenzen",
);
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
let app, page, browser;
const timeout = setTimeout(() => app?.process().kill(), 180000);
try {
  app = await electron.launch({
    executablePath: path.resolve(
      process.env.WWB_EXECUTABLE_PATH ||
        "dist/win-unpacked/WinWebBuilder.exe",
    ),
    env,
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error")
      console.log(
        "RENDERER",
        m
          .text()
          .replace(/data:[^'\"]+/g, "data:[eingebettet]")
          .slice(0, 400),
      );
  });
  await app.context().setOffline(true);
  await page
    .getByRole("heading", { name: "Hier nimmt deine Idee Form an." })
    .waitFor();
  await app.evaluate(
    ({ dialog }, source) => {
      globalThis.wwbOpen = [[source]];
      globalThis.wwbSave = [];
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: globalThis.wwbOpen.shift() || [],
      });
      dialog.showSaveDialog = async () => ({
        canceled: false,
        filePath: globalThis.wwbSave.shift(),
      });
      dialog.showMessageBox = async () => ({
        response: 1,
        checkboxChecked: false,
      });
    },
    path.join(source, "index.html"),
  );
  await page
    .getByRole("button", { name: "HTML importieren", exact: true })
    .click();
  await expect(page.getByLabel("Projektseite")).toHaveValue("index.html");
  await expect(page.getByLabel("Projektseite").locator("option")).toHaveCount(
    5,
  );
  expect(
    await page.getByRole("dialog", { name: "Importbericht" }).count(),
  ).toBe(0);
  const frame = () => page.frameLocator("iframe").first();
  for (const file of [
    "index.html",
    "events.html",
    "team.html",
    "einblicke.html",
    "kontakt.html",
  ]) {
    await page.getByLabel("Projektseite").selectOption(file);
    await expect(frame().locator("h1")).toBeVisible();
    const fonts = await frame()
      .locator("body")
      .evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].map((f) => ({
          family: f.family,
          status: f.status,
        }));
      });
    expect(
      fonts.some((f) => f.family === "Lilita" && f.status === "loaded"),
    ).toBe(true);
    expect(fonts.some((f) => f.family === "DM" && f.status === "loaded")).toBe(
      true,
    );
  }
  await page.getByLabel("Projektseite").selectOption("index.html");
  expect(await frame().locator("svg").count()).toBeGreaterThan(3);
  expect(await frame().locator("details").count()).toBe(3);
  await page.screenshot({ path: path.join(output, "editor-desktop.png") });
  record(
    "Alle fünf Seiten im Editor auswählbar; Originalschriften, SVGs und aufklappbare Inhalte erhalten",
  );
  const paragraph = frame().locator(".about-copy>p:not(.eyebrow)").first(),
    originalText = await paragraph.textContent();
  await paragraph.dblclick();
  await paragraph.fill("Bearbeitung bleibt beim Seitenwechsel erhalten.");
  await page
    .getByRole("heading", { name: "Hier nimmt deine Idee Form an." })
    .click();
  await page.getByLabel("Projektseite").selectOption("team.html");
  await page.getByLabel("Projektseite").selectOption("index.html");
  await expect(paragraph).toHaveText(
    "Bearbeitung bleibt beim Seitenwechsel erhalten.",
  );
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(paragraph).toHaveText(originalText);
  const originalFont = await paragraph.evaluate(
    (el) => getComputedStyle(el).fontSize,
  );
  await paragraph.click();
  await page.getByLabel("Schriftgröße", { exact: true }).fill("23px");
  await expect(paragraph).toHaveCSS("font-size", "23px");
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(paragraph).toHaveCSS("font-size", originalFont);
  record(
    "Importierte Inhalte editierbar, Seitenwechsel verlustfrei und Undo wirksam",
  );
  await page.getByRole("button", { name: "▷ Vorschau", exact: true }).click();
  await expect(frame().locator("#hero-title")).toBeVisible();
  const previewFonts = await frame()
    .locator("body")
    .evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter((f) => ["DM", "Lilita"].includes(f.family))
        .map((f) => ({ family: f.family, status: f.status }));
    });
  expect(previewFonts.length).toBe(3);
  expect(previewFonts.every((f) => f.status === "loaded")).toBe(true);
  const isolation = await frame()
    .locator("body")
    .evaluate(() => {
      let parentBlocked = false;
      try {
        void parent.document.body;
      } catch {
        parentBlocked = true;
      }
      return {
        parentBlocked,
        desktop: typeof window.desktop,
        node: typeof require,
      };
    });
  expect(isolation).toEqual({
    parentBlocked: true,
    desktop: "undefined",
    node: "undefined",
  });
  await frame().locator("details summary").first().click();
  await expect(frame().locator("details").first()).toHaveAttribute("open", "");
  record(
    "Native Details-Funktion und isolierte Vorschau ohne Zugriff auf Editor oder Node",
  );
  await page.getByRole("button", { name: "▯ Mobil", exact: true }).click();
  await frame().locator(".menu-toggle").click();
  await expect(frame().locator(".menu-toggle")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await frame().locator('#navigation a[href="team.html"]').click();
  await expect(page.getByLabel("Projektseite")).toHaveValue("team.html");
  await expect(frame().locator(".board-dot").first()).toBeAttached();
  await frame().locator(".board-next").click();
  await expect
    .poll(() =>
      frame()
        .locator("#board-track")
        .evaluate((el) => el.scrollLeft),
    )
    .toBeGreaterThan(0);
  record(
    "Mobiles Originalmenü, seitenübergreifende Navigation und Team-Karussell mit Original-JavaScript",
  );
  await page.getByRole("button", { name: "◫ Vergleich", exact: true }).click();
  await expect(page.locator("iframe")).toHaveCount(2);
  const mobile = page.frameLocator('iframe[title="Mobil"]'),
    desktop = page.frameLocator('iframe[title="Desktop"]');
  await page.getByLabel("Navigation synchronisieren", { exact: true }).check();
  await mobile.locator(".menu-toggle").click();
  await expect(desktop.locator(".menu-toggle")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.getByLabel("Scrollen synchronisieren", { exact: true }).check();
  await mobile
    .locator("body")
    .evaluate(() =>
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: "instant",
      }),
    );
  await expect
    .poll(() => desktop.locator("body").evaluate(() => scrollY))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "◫ Vergleich", exact: true }).click();
  record(
    "Originalwebsite in parallelen Ansichten mit Navigation und Scrollen synchronisiert",
  );
  await page.getByLabel("Projektseite").selectOption("events.html");
  const eventButton = frame().locator('[data-event="cocktails"]');
  await eventButton.scrollIntoViewIfNeeded();
  await page.locator("iframe").scrollIntoViewIfNeeded();
  const local = await eventButton.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        viewportWidth: innerWidth,
        viewportHeight: innerHeight,
      };
    }),
    outer = await page.locator("iframe").boundingBox();
  const point = {
    x:
      outer.x +
      ((local.x + local.width / 2) * outer.width) / local.viewportWidth,
    y:
      outer.y +
      ((local.y + local.height / 2) * outer.height) / local.viewportHeight,
  };
  expect(
    await page.evaluate(
      (p) => document.elementFromPoint(p.x, p.y)?.tagName,
      point,
    ),
  ).toBe("IFRAME");
  await page.mouse.click(point.x, point.y);
  await expect(frame().locator("#event-dialog")).toBeVisible();
  await expect(frame().locator("#event-dialog-title")).toHaveText(
    "Space Cocktails im Rathaus",
  );
  await frame().locator("#event-dialog .dialog-close").click();
  await expect(frame().locator("#event-dialog")).toBeHidden();
  record(
    "Event-Dialog einschließlich dynamischer Inhalte und Schließen funktionsfähig",
  );
  await page.getByLabel("Projektseite").selectOption("einblicke.html");
  await frame().locator("[data-photo]").first().click();
  await expect(frame().locator("#photo-dialog")).toBeVisible();
  const before = await frame().locator("#lightbox-image").getAttribute("src");
  await frame().locator("#photo-next").click();
  expect(await frame().locator("#lightbox-image").getAttribute("src")).not.toBe(
    before,
  );
  expect(
    await frame()
      .locator("#lightbox-image")
      .evaluate((img) => img.naturalWidth),
  ).toBeGreaterThan(0);
  await frame().locator("#photo-dialog .dialog-close").click();
  record("Bildergalerie und Lightbox mit Weiterblättern funktionieren");
  await page.screenshot({ path: path.join(output, "preview-mobile.png") });
  await page.getByRole("button", { name: "✎ Bearbeiten", exact: true }).click();
  await page.getByRole("button", { name: "▰ Desktop", exact: true }).click();
  await page.getByLabel("Projektseite").selectOption("index.html");
  await expect(frame().locator("#hero-title")).toBeVisible();
  const saved = path.resolve("examples/Kokolores.wwb");
  await app.evaluate((_electron, file) => globalThis.wwbSave.push(file), saved);
  await page
    .getByRole("button", { name: "Speichern unter", exact: true })
    .click();
  await expect(page.locator(".save-state")).toHaveText("Gespeichert");
  const exportDir = await fs.mkdtemp(path.join(output, "website-"));
  await app.evaluate(
    (_electron, folder) => globalThis.wwbOpen.push([folder]),
    exportDir,
  );
  await page
    .getByRole("button", { name: "↗ Website exportieren", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Website exportiert");
  for (const resource of imported.project.assets) {
    expect(await fs.readFile(path.join(exportDir, resource.path))).toEqual(
      await fs.readFile(path.join(source, resource.path)),
    );
  }
  record(
    "Export enthält alle Originalressourcen einschließlich Schriftlizenzen bytegenau",
  );
  await app.close();
  app = null;
  app = await electron.launch({
    executablePath: path.resolve(
      process.env.WWB_EXECUTABLE_PATH ||
        "dist/win-unpacked/WinWebBuilder.exe",
    ),
    env,
  });
  page = await app.firstWindow();
  await page
    .getByRole("heading", { name: "Hier nimmt deine Idee Form an." })
    .waitFor();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, saved);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page.getByLabel("Projektseite").locator("option")).toHaveCount(
    5,
  );
  await expect(frame().locator("#hero-title")).toBeVisible();
  record(
    "Portables Kokolores-Projekt gespeichert und nach App-Neustart mit allen Seiten geöffnet",
  );
  browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const file of [
    "index.html",
    "events.html",
    "team.html",
    "einblicke.html",
    "kontakt.html",
  ])
    for (const width of [375, 768, 1200]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        deviceScaleFactor: 1,
        reducedMotion: "reduce",
        offline: true,
      });
      const screenshots = [];
      for (const folder of [source, exportDir]) {
        const site = await context.newPage();
        site.on("pageerror", (e) => errors.push(file + ": " + e.message));
        await site.goto(pathToFileURL(path.join(folder, file)).href);
        await site.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            [...document.images].map((img) => {
              img.loading = "eager";
              return img.decode().catch(() => {});
            }),
          );
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
        });
        screenshots.push(
          await site.screenshot({ animations: "disabled", fullPage: true }),
        );
        await site.close();
      }
      const a = PNG.sync.read(screenshots[0]),
        b = PNG.sync.read(screenshots[1]),
        diff = new PNG({ width: a.width, height: a.height });
      expect({ width: b.width, height: b.height }).toEqual({
        width: a.width,
        height: a.height,
      });
      const pixels = pixelmatch(a.data, b.data, diff.data, a.width, a.height, {
        threshold: 0.05,
      });
      visual.push({ file, width, pixels, total: a.width * a.height });
      await fs.writeFile(
        path.join(
          output,
          file.replace(".html", "") + "-" + width + "-export.png",
        ),
        screenshots[1],
      );
      if (pixels) {
        await fs.writeFile(
          path.join(
            output,
            file.replace(".html", "") + "-" + width + "-original.png",
          ),
          screenshots[0],
        );
        await fs.writeFile(
          path.join(
            output,
            file.replace(".html", "") + "-" + width + "-diff.png",
          ),
          PNG.sync.write(diff),
        );
      }
      expect(
        pixels,
        `${file} bei ${width}px muss dem Original entsprechen`,
      ).toBe(0);
      await context.close();
    }
  record(
    "15 visuelle Vergleiche: alle fünf exportierten Seiten bei 375, 768 und 1200 Pixeln entsprechen dem Original pixelgenau",
  );
  expect(errors).toEqual([]);
} catch (error) {
  if (page && !page.isClosed())
    await page
      .screenshot({ path: path.join(output, "failure.png"), timeout: 5000 })
      .catch(() => {});
  throw error;
} finally {
  clearTimeout(timeout);
  if (browser) await browser.close();
  if (app) await app.close();
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify(
      { date: new Date().toISOString(), source, checks, visual, errors },
      null,
      2,
    ),
  );
}
