import { describe, it, expect } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { newProject } from "../src/components/catalog";
import {
  saveProject,
  readProject,
  importFile,
  exportProject,
  readAsset,
} from "../electron/files";
describe("Lokale Dateien", () => {
  it("speichert portabel, lädt neu und exportiert mit Medien", async () => {
    const dir = await fs.mkdtemp(path.resolve("test-results/files-"));
    try {
      const p = newProject();
      const image = path.join(dir, "test.svg");
      await fs.writeFile(image, '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="purple"/></svg>');
      p.assets = [await readAsset(image)];
      p.root.children[1].children[1].attrs.src = "asset:" + p.assets[0].id;
      const file = path.join(dir, "projekt.wwb");
      await saveProject(file, p);
      const moved = path.join(dir, "verschoben.wwb");
      await fs.rename(file, moved);
      expect(await readProject(moved)).toEqual(p);
      const exportDir = path.join(dir, "export");
      await exportProject(exportDir, p);
      expect(
        await fs.readFile(path.join(exportDir, "index.html"), "utf8"),
      ).toContain("<!DOCTYPE html>");
      expect(await fs.readdir(path.join(exportDir, "assets"))).toHaveLength(1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
  it("importiert lokal erzeugte Testdateien mit verknüpftem CSS", async () => {
    const dir = await fs.mkdtemp(path.resolve("test-results/import-"));
    try {
      await fs.writeFile(path.join(dir, "index.html"), '<!doctype html><html><head><title>Importtest</title><link rel="stylesheet" href="style.css"></head><body><h1>Test</h1><img src="test.svg" alt="Testbild"></body></html>');
      await fs.writeFile(path.join(dir, "style.css"), 'body { color: purple; }');
      await fs.writeFile(path.join(dir, "test.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="purple"/></svg>');
      const result = await importFile(path.join(dir, "index.html"));
      expect(result.project.title).toBe("Importtest");
      expect(result.project.assets.filter((a) => a.mime.startsWith("image/"))).toHaveLength(1);
      expect(result.project.assets.some((a) => a.path === "style.css")).toBe(true);
      expect(result.warnings).toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
  it("weist beschädigte Dateien zurück ohne vorherige Datei zu überschreiben", async () => {
    const dir = await fs.mkdtemp(path.resolve("test-results/invalid-"));
    try {
      const file = path.join(dir, "invalid.wwb");
      await fs.writeFile(file, '{"version":2}');
      await expect(readProject(file)).rejects.toThrow();
      expect(await fs.readFile(file, "utf8")).toBe('{"version":2}');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
