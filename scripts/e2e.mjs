import { _electron as electron, chromium, expect } from "@playwright/test";
import { pathToFileURL } from "node:url";
import fs from "node:fs/promises";
import path from "node:path";
const executablePath = path.resolve(
  process.env.WWB_EXECUTABLE_PATH || "dist/win-unpacked/WinWebBuilder.exe",
);
const output = path.resolve("test-results/e2e");
await fs.mkdir(output, { recursive: true });
const checks = [],
  errors = [];
let app, page;
const watchdog = setTimeout(() => {
  console.error("E2E-Zeitlimit erreicht. Testprozess wird beendet.");
  app?.process().kill();
}, 90000);
const record = (message) => {
  checks.push(message);
  console.log("PASS", message);
};
async function start() {
  const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath, env, timeout: 30000 });
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await app.context().setOffline(true);
  await page
    .getByRole("heading", { name: "Hier nimmt deine Idee Form an." })
    .waitFor();
  await app.evaluate(({ dialog }) => {
    globalThis.wwbOpen = [];
    globalThis.wwbSave = [];
    dialog.showOpenDialog = async () => {
      const paths = globalThis.wwbOpen.shift();
      return { canceled: !paths, filePaths: paths || [] };
    };
    dialog.showSaveDialog = async () => {
      const file = globalThis.wwbSave.shift();
      return { canceled: !file, filePath: file };
    };
    dialog.showMessageBox = async () => ({
      response: 1,
      checkboxChecked: false,
    });
  });
}
const openPaths = async (paths) =>
  app.evaluate((_electron, value) => {
    globalThis.wwbOpen.push(value);
  }, paths);
const savePath = async (file) =>
  app.evaluate((_electron, value) => {
    globalThis.wwbSave.push(value);
  }, file);
const canvas = (name) => page.frameLocator(`iframe[title="${name}"]`);
const exists = async (file) => {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
};
async function saveAs(file) {
  await savePath(file);
  await page
    .getByRole("button", { name: "Speichern unter", exact: true })
    .click();
  await expect.poll(() => exists(file)).toBe(true);
  await expect(page.locator(".save-state")).toHaveText("Gespeichert");
}
async function inspectExport(dir, title, mobileSize, tabletSize, desktopSize) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1200, height: 900 },
      offline: true,
    });
    const website = await context.newPage();
    await website.goto(pathToFileURL(path.join(dir, "index.html")).href);
    await expect(
      website.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(website.locator("img").first()).toHaveJSProperty(
      "complete",
      true,
    );
    expect(
      await website
        .locator("img")
        .first()
        .evaluate((img) => img.naturalWidth),
    ).toBeGreaterThan(0);
    for (const [width, size] of [
      [767, mobileSize],
      [768, tabletSize],
      [1023, tabletSize],
      [1024, desktopSize],
      [375, mobileSize],
    ]) {
      await website.setViewportSize({ width, height: 900 });
      expect(await website.evaluate(() => window.innerWidth)).toBe(width);
      await expect(
        website.getByRole("heading", { name: title, exact: true }),
      ).toHaveCSS("font-size", size);
    }
    await expect(
      website.getByRole("heading", { name: title, exact: true }),
    ).toHaveCSS("font-size", mobileSize);
    if (await website.locator(".ww-navtoggle").count()) {
      await website.locator(".ww-navtoggle").click();
      await expect(website.locator(".ww-navtoggle")).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await expect(website.locator(".ww-navlinks")).toBeVisible();
    }
    await website.screenshot({
      path: path.join(
        output,
        dir.includes("imported")
          ? "imported-export-mobile.png"
          : "created-export-mobile.png",
      ),
      fullPage: true,
    });
  } finally {
    await browser.close();
  }
}
try {
  await start();
  await page.getByRole("button", { name: "Erweiterte Bedienung", exact: true }).click();
  let frame = canvas("Desktop");
  let heading = frame.getByRole("heading", {
    name: "Ideen bekommen Raum.",
    exact: true,
  });
  await expect(heading).toBeVisible();
  record("Executable startet offline mit Workspace und Website-Canvas");
  await page.screenshot({ path: path.join(output, "editor.png") });
  await heading.click();
  await page.getByLabel("Schriftgröße", { exact: true }).fill("52px");
  await expect(heading).toHaveCSS("font-size", "52px");
  await page.getByRole("button", { name: "▯ Tablet", exact: true }).click();
  await page.getByLabel("Schriftgröße", { exact: true }).fill("35px");
  await expect(
    canvas("Tablet").getByRole("heading", {
      name: "Ideen bekommen Raum.",
      exact: true,
    }),
  ).toHaveCSS("font-size", "35px");
  await page.getByRole("button", { name: "▯ Mobil", exact: true }).click();
  frame = canvas("Mobil");
  heading = frame.getByRole("heading", {
    name: "Ideen bekommen Raum.",
    exact: true,
  });
  await page.getByLabel("Schriftgröße", { exact: true }).fill("27px");
  await expect(heading).toHaveCSS("font-size", "27px");
  await page.getByRole("button", { name: "▰ Desktop", exact: true }).click();
  await expect(
    canvas("Desktop").getByRole("heading", {
      name: "Ideen bekommen Raum.",
      exact: true,
    }),
  ).toHaveCSS("font-size", "52px");
  await page.getByRole("button", { name: "▯ Mobil", exact: true }).click();
  await page
    .getByRole("button", { name: "Schriftgröße zurücksetzen", exact: true })
    .click();
  await expect(
    canvas("Mobil").getByRole("heading", {
      name: "Ideen bekommen Raum.",
      exact: true,
    }),
  ).toHaveCSS("font-size", "52px");
  await page.getByLabel("Schriftgröße", { exact: true }).fill("27px");
  await page.getByLabel("Auf Mobilgerät ausblenden", { exact: true }).check();
  await expect(
    canvas("Mobil").getByRole("heading", {
      name: "Ideen bekommen Raum.",
      exact: true,
    }),
  ).toBeHidden();
  await page.getByLabel("Auf Mobilgerät ausblenden", { exact: true }).uncheck();
  record("Geräte-Styles, Override-Reset und gerätespezifische Sichtbarkeit");
  await page.getByRole("button", { name: "▰ Desktop", exact: true }).click();
  frame = canvas("Desktop");
  heading = frame.getByRole("heading", {
    name: "Ideen bekommen Raum.",
    exact: true,
  });
  await heading.dblclick();
  await heading.fill("Mein neuer Webauftritt");
  await page
    .getByRole("heading", { name: "Hier nimmt deine Idee Form an." })
    .click();
  await expect(
    frame.getByRole("heading", { name: "Mein neuer Webauftritt", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(
    frame.getByRole("heading", { name: "Ideen bekommen Raum.", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(
    frame.getByRole("heading", { name: "Mein neuer Webauftritt", exact: true }),
  ).toBeVisible();
  record("Inline-Textbearbeitung und Undo/Redo");
  await page.getByLabel("Bausteine suchen").fill("Textabsatz");
  await page.locator('[data-component="p"]').click();
  const newParagraph = frame
    .getByText("Erzähle deine Geschichte.", { exact: false })
    .last();
  await expect(newParagraph).toBeVisible();
  const before = await frame.locator("p").count();
  await page.getByRole("button", { name: "Duplizieren", exact: true }).click();
  expect(await frame.locator("p").count()).toBe(before + 1);
  await page.getByRole("button", { name: "Löschen", exact: true }).click();
  expect(await frame.locator("p").count()).toBe(before);
  record("Komponenten einfügen, duplizieren und löschen");
  await page.getByLabel("Bausteine suchen").fill("Überschrift H2");
  heading = frame.getByRole("heading", {
    name: "Mein neuer Webauftritt",
    exact: true,
  });
  await page
    .locator('[data-component="h2"]')
    .dragTo(heading, { targetPosition: { x: 20, y: 3 } });
  const added = frame.getByRole("heading", {
    name: "Deine Überschrift",
    exact: true,
  });
  await expect(added).toBeVisible();
  expect(await added.evaluate((el) => el.nextElementSibling?.textContent)).toBe(
    "Mein neuer Webauftritt",
  );
  record("Drag-and-Drop aus Palette an genaue DOM-Position");
  const headingBox = await heading.boundingBox(),
    sourceBox = await added.boundingBox();
  await page.mouse.move(sourceBox.x + 20, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    headingBox.x + 20,
    headingBox.y + headingBox.height - 3,
    { steps: 8 },
  );
  await page.mouse.move(
    headingBox.x + 21,
    headingBox.y + headingBox.height - 3,
  );
  await page.mouse.up();
  expect(
    await added.evaluate((el) => el.previousElementSibling?.textContent),
  ).toBe("Mein neuer Webauftritt");
  await page.getByRole("button", { name: "Ebenen", exact: true }).click();
  const sourceLayer = page.locator(".layer").filter({
    has: page.locator('.layer-select[title="Deine Überschrift"]'),
  });
  const destinationLayer = page.locator(".layer").filter({
    has: page.locator('.layer-select[title="Mein neuer Webauftritt"]'),
  });
  await sourceLayer.dragTo(destinationLayer, {
    targetPosition: { x: 80, y: 2 },
  });
  expect(await added.evaluate((el) => el.nextElementSibling?.textContent)).toBe(
    "Mein neuer Webauftritt",
  );
  record("Bestehende Elemente im Canvas und im Ebenenbaum umgeordnet");
  await frame.locator("img").first().click();
  await page.getByRole("button", { name: "Medien", exact: true }).click();
  await page.getByLabel("Bildaktion", { exact: true }).selectOption("replace");
  await openPaths([path.resolve("fixtures/import/garten.svg")]);
  await page
    .getByRole("button", { name: "Datei zum Ersetzen wählen", exact: true })
    .click();
  await expect(frame.locator("img").first()).toHaveJSProperty("complete", true);
  expect(
    await frame
      .locator("img")
      .first()
      .evaluate((img) => img.naturalWidth),
  ).toBeGreaterThan(0);
  record("Lokales Medium über Dateidialog eingebettet und zugewiesen");
  await page
    .locator(".inspector summary")
    .filter({ hasText: "Hintergrund & Rahmen" })
    .click();
  await page
    .getByRole("button", {
      name: "Hintergrundbild aus Medien wählen",
      exact: true,
    })
    .click();
  await page.locator(".asset-card").click();
  await expect(frame.locator("img").first()).toHaveCSS(
    "background-size",
    "cover",
  );
  record("Hintergrundbild aus lokalen Medien über den Inspektor zugewiesen");
  await page.getByRole("button", { name: "Ebenen", exact: true }).click();
  await page
    .locator(".layer-select")
    .filter({ hasText: /Seite$/ })
    .click();
  await page.getByRole("button", { name: "Bausteine", exact: true }).click();
  await page.getByLabel("Bausteine suchen").fill("Kontaktbereich");
  await page.locator('[data-component="contact"]').click();
  await page.getByRole("button", { name: "◫ Vergleich", exact: true }).click();
  await page.getByRole("button", { name: "▷ Vorschau", exact: true }).click();
  await canvas("Desktop")
    .getByLabel("Name", { exact: true })
    .fill("Lokaler Test");
  await canvas("Desktop")
    .getByLabel("E-Mail", { exact: true })
    .fill("test@example.invalid");
  await canvas("Desktop")
    .getByLabel("Nachricht", { exact: true })
    .fill("Vorschau ohne Versand.");
  await canvas("Desktop").getByRole("checkbox").check();
  await canvas("Desktop")
    .getByRole("button", { name: "Nachricht senden", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Formular geprüft");
  await canvas("Desktop")
    .locator("body")
    .evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  record(
    "Formularfelder, Browservalidierung und Vorschau ohne tatsächlichen Versand",
  );
  await expect(page.locator("iframe")).toHaveCount(2);
  await page.getByLabel("Navigation synchronisieren", { exact: true }).check();
  await page.getByLabel("Scrollen synchronisieren", { exact: true }).check();
  await canvas("Mobil").locator(".ww-navtoggle").click();
  await expect(canvas("Mobil").locator(".ww-navlinks")).toBeVisible();
  await expect(canvas("Desktop").locator(".ww-navtoggle")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await canvas("Desktop")
    .locator("body")
    .evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect
    .poll(() =>
      canvas("Mobil")
        .locator("body")
        .evaluate(() => window.scrollY),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Mobil quer", exact: true }).click();
  expect(
    await canvas("Mobil")
      .locator("body")
      .evaluate(() => window.innerWidth),
  ).toBe(667);
  await page
    .getByRole("button", { name: "Mobil hochkant", exact: true })
    .click();
  await page.screenshot({ path: path.join(output, "split-preview.png") });
  record(
    "Interaktive Split-Vorschau, Hamburger-Menü, Navbar-/Scrollsynchronisation und Querformat",
  );
  await page.getByRole("button", { name: "Vollbild öffnen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(page.getByRole("button", { name: "Vollbild verlassen", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.elementFromPoint(10, 10)?.closest(".topbar"))).toBeNull();
  expect(await canvas("Mobil").locator("body").evaluate(() => window.innerWidth)).toBe(375);
  await page.getByRole("button", { name: "Vollbild verlassen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.getByRole("button", { name: "✎ Bearbeiten", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "◫ Vergleich", exact: true }).click();
  await page.getByRole("button", { name: "▰ Desktop", exact: true }).click();
  await page.getByRole("button", { name: "Vollbild öffnen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const frame = document.querySelector('iframe[title="Desktop"]');
    return Math.abs(frame.getBoundingClientRect().width - window.innerWidth);
  })).toBeLessThan(2);
  await canvas("Desktop").getByLabel("Name", { exact: true }).fill("Vollbild-Test");
  await page.screenshot({ path: path.join(output, "fullscreen-preview.png") });
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.focus();
    window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
  });
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.getByRole("button", { name: "✎ Bearbeiten", exact: true })).toBeVisible();
  record("Vollbildvorschau nutzt die Bildschirmbreite; Split/Mobil bleiben erhalten; Rückkehr per Button und Escape aus dem fokussierten Formular");
  await page.getByRole("button", { name: "✎ Bearbeiten", exact: true }).click();
  const created = path.join(output, "created.wwb");
  await saveAs(created);
  const stored = JSON.parse(await fs.readFile(created, "utf8"));
  expect(stored.assets).toHaveLength(1);
  record("Projektdatei über UI gespeichert, inklusive eingebetteter Medien");
  const createdExport = await fs.mkdtemp(path.join(output, "created-export-"));
  await openPaths([createdExport]);
  await page
    .getByRole("button", { name: "↗ Website exportieren", exact: true })
    .click();
  await expect
    .poll(() => exists(path.join(createdExport, "index.html")))
    .toBe(true);
  await inspectExport(
    createdExport,
    "Mein neuer Webauftritt",
    "27px",
    "35px",
    "52px",
  );
  record(
    "Export außerhalb des Editors offline geprüft, inklusive Mobil-CSS und Menü",
  );
  await app.close();
  app = null;
  await start();
  await openPaths([created]);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(
    canvas("Desktop").getByRole("heading", {
      name: "Mein neuer Webauftritt",
      exact: true,
    }),
  ).toBeVisible();
  record("App-Neustart und vollständiges Wiederöffnen des erstellten Projekts");
  await openPaths([path.resolve("fixtures/import/index.html")]);
  await page
    .getByRole("button", { name: "HTML importieren", exact: true })
    .click();
  await expect(
    canvas("Desktop").getByRole("heading", {
      name: "Willkommen im Grünen",
      exact: true,
    }),
  ).toBeVisible();
  const imported = path.join(output, "imported.wwb");
  await saveAs(imported);
  const importExport = await fs.mkdtemp(path.join(output, "imported-export-"));
  await openPaths([importExport]);
  await page
    .getByRole("button", { name: "↗ Website exportieren", exact: true })
    .click();
  await expect
    .poll(() => exists(path.join(importExport, "index.html")))
    .toBe(true);
  await inspectExport(
    importExport,
    "Willkommen im Grünen",
    "28px",
    "36px",
    "48px",
  );
  await app.close();
  app = null;
  await start();
  await openPaths([imported]);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(
    canvas("Desktop").getByRole("heading", {
      name: "Willkommen im Grünen",
      exact: true,
    }),
  ).toBeVisible();
  record("HTML/CSS-Import mit Medien, Speichern, Neustart, Laden und Export");
  const invalid = path.join(output, "invalid.wwb");
  await fs.writeFile(invalid, '{"version":2}');
  await openPaths([invalid]);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page.getByRole("status")).toBeVisible();
  await expect(
    canvas("Desktop").getByRole("heading", {
      name: "Willkommen im Grünen",
      exact: true,
    }),
  ).toBeVisible();
  record("Ungültiges Projekt ersetzt den geöffneten Inhalt nicht");
  const unsafe = path.join(
    await fs.mkdtemp(path.join(output, "unsupported-")),
    "unsupported.html",
  );
  await fs.writeFile(
    unsafe,
    "<script>window.importExecuted=true</script><style>@media(max-width:500px){h1{color:red}}</style><h1>Reduzierter Import</h1><iframe src='https://example.invalid'></iframe>",
  );
  await openPaths([unsafe]);
  await page
    .getByRole("button", { name: "HTML importieren", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Importbericht" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(
    canvas("Desktop").getByRole("heading", {
      name: "Willkommen im Grünen",
      exact: true,
    }),
  ).toBeVisible();
  await openPaths([unsafe]);
  await page
    .getByRole("button", { name: "HTML importieren", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reduzierten Import übernehmen", exact: true })
    .click();
  await expect(
    canvas("Desktop").getByRole("heading", {
      name: "Reduzierter Import",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await canvas("Desktop")
      .locator("body")
      .evaluate(() => window.importExecuted),
  ).toBeUndefined();
  record(
    "Importbericht, Abbruch ohne Datenverlust und keine Ausführung fremder Skripte",
  );
  expect(errors).toEqual([]);
  record("Keine JavaScript-Laufzeitfehler in der Editor-Oberfläche");
} catch (error) {
  if (page)
    await page
      .screenshot({ path: path.join(output, "failure.png") })
      .catch(() => {});
  throw error;
} finally {
  clearTimeout(watchdog);
  if (app) await app.close();
  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify({ date: new Date().toISOString(), checks, errors }, null, 2),
  );
}
