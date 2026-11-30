import { _electron as electron, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

// Use a local image folder containing a six-file family; never change the source website.
if (!process.env.WWB_MEDIA_IMAGES) throw new Error("Set WWB_MEDIA_IMAGES to a folder containing JPG/WebP/AVIF variants.");
const source = path.resolve(process.env.WWB_MEDIA_IMAGES);
const output = path.resolve("test-results/media-library");
const fixture = path.join(output, "site");
await fs.mkdir(path.join(fixture, "img"), { recursive: true });
await fs.mkdir(path.join(fixture, "other"), { recursive: true });
const names = await fs.readdir(source);
const small = names.find((name) => name.endsWith("-800.avif"));
if (!small) throw new Error("Missing -800.avif image family in WWB_MEDIA_IMAGES.");
const stem = small.slice(0, -9);
const files = [".jpg", ".webp", ".avif", "-800.jpg", "-800.webp", "-800.avif"].map((suffix) => stem + suffix);
for (const file of files) await fs.copyFile(path.join(source, file), path.join(fixture, "img", file));
await fs.copyFile(path.join(source, stem + ".jpg"), path.join(fixture, "other", stem + ".jpg"));
await fs.writeFile(path.join(fixture, "index.html"), `<!doctype html><html lang="de"><head><title>Medientest</title></head><body><main>
<picture><source type="image/avif" srcset="img/${stem}-800.avif 800w, img/${stem}.avif 1600w"><source type="image/webp" srcset="img/${stem}-800.webp 800w, img/${stem}.webp 1600w"><img src="img/${stem}.jpg" srcset="img/${stem}-800.jpg 800w, img/${stem}.jpg 1600w" sizes="50vw" alt="Eventfoto"></picture>
<img src="other/${stem}.jpg" alt="Anderer Ordner"></main></body></html>`);
const env = { ...process.env, WWB_PROFILE: path.join(output, "profile") };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: path.resolve("dist/win-unpacked/WinWebBuilder.exe"), env });
const errors = [], checks = [];
const record = (message) => { checks.push(message); console.log("PASS", message); };
const watchdog = setTimeout(() => app.process().kill(), 120000);
try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1500, height: 1000 });
  await app.context().setOffline(true);
  await app.evaluate(({ dialog }, input) => {
    globalThis.mediaLibraryPaths = [[input]];
    globalThis.mediaLibrarySave = "";
    dialog.showOpenDialog = async () => {
      const paths = globalThis.mediaLibraryPaths.shift();
      return { canceled: !paths, filePaths: paths || [] };
    };
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.mediaLibrarySave });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, path.join(fixture, "index.html"));
  const queue = (paths) => app.evaluate((_e, value) => globalThis.mediaLibraryPaths.push(value), paths);
  await page.getByRole("button", { name: "HTML importieren", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("HTML-Website importiert.", { timeout: 30000 });
  await page.getByRole("button", { name: "Medien", exact: true }).click();
  await expect(page.locator(".asset-card")).toHaveCount(2);
  await expect(page.locator(".asset-card strong").first()).toHaveText(stem + ".jpg");
  await expect.poll(() => page.locator(".asset-card img").first().evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
  record("Six variants form one visible, decoded image; the same filename in another folder stays separate");
  await page.getByLabel("Medien suchen", { exact: true }).fill(stem + "-800.avif");
  await expect(page.locator(".asset-card")).toHaveCount(1);
  await expect(page.locator(".asset-card strong")).toHaveText(stem + ".jpg");
  await page.getByLabel("Medien suchen", { exact: true }).fill("");
  await page.screenshot({ path: path.join(output, "media-library.png") });
  record("Searching an invisible variant finds its motif without adding duplicate cards");
  const saved = path.join(output, "library.wwb");
  await app.evaluate((_e, file) => { globalThis.mediaLibrarySave = file; }, saved);
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Gespeichert");
  const project = JSON.parse(await fs.readFile(saved, "utf8"));
  expect(project.assets).toHaveLength(7);
  const exported = path.join(output, "export");
  await fs.mkdir(exported, { recursive: true });
  await queue([exported]);
  await page.getByRole("button", { name: "↗ Website exportieren", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Website exportiert", { timeout: 30000 });
  const html = await fs.readFile(path.join(exported, "index.html"), "utf8");
  for (const file of files) {
    expect(html).toContain("img/" + file);
    expect(await fs.readFile(path.join(exported, "img", file))).toEqual(await fs.readFile(path.join(source, file)));
  }
  expect(html).toContain("srcset=");
  record("Save and export retain all seven original files byte for byte and all responsive references");
  await page.getByLabel("Bildaktion", { exact: true }).selectOption("insert");
  const frame = page.frameLocator('iframe[title="Desktop"]');
  await expect(frame.locator("img")).toHaveCount(2);
  await page.locator(".asset-card").first().click();
  await expect(frame.locator("img")).toHaveCount(3);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(frame.locator("img")).toHaveCount(2);
  record("A grouped card still inserts one image, and Undo restores the page");
  await queue([saved]);
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page.locator(".asset-card")).toHaveCount(2);
  await queue([path.join(source, stem + ".jpg")]);
  await page.getByRole("button", { name: "Nur in Sammlung laden", exact: true }).click();
  await expect(page.locator(".asset-card")).toHaveCount(3);
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Gespeichert");
  expect(JSON.parse(await fs.readFile(saved, "utf8")).assets).toHaveLength(8);
  record("Grouping survives reopening; a new upload adds exactly one asset");
  expect(errors).toEqual([]);
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify({ checks, errors }, null, 2));
} finally {
  clearTimeout(watchdog);
  await app.close();
}
