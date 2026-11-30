import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  validateProject,
  walk,
  type Project,
  type Asset,
  type SitePage,
  pageList,
  assetPath,
  assetFiles,
  safeSitePath,
} from "../src/shared/model";
import { exportFiles } from "../src/serialization/render";
import { importHtml } from "../src/serialization/import";
import { googleFontsImporter } from "./google-fonts";
const mime: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "video/ogg",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".txt": "text/plain",
  ".json": "application/json",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
  ".pdf": "application/pdf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};
export async function readAsset(file: string): Promise<Asset> {
  const type = mime[path.extname(file).toLowerCase()];
  if (!type) throw new Error("Dieses Medienformat wird nicht unterstützt.");
  const stat = await fs.stat(file);
  if (stat.size > 100 * 1024 * 1024)
    throw new Error("Medien dürfen höchstens 100 MB groß sein.");
  let bytes = await fs.readFile(file);
  if (type === "image/svg+xml") {
    const svg = bytes.toString("utf8");
    if (
      /<script|<foreignObject|\bon\w+\s*=|(?:href|src)\s*=\s*["']?(?:https?:|file:|javascript:)/i.test(
        svg,
      )
    )
      throw new Error("SVG enthält aktive oder externe Inhalte.");
    bytes = Buffer.from(svg);
  }
  return {
    id: "a" + randomUUID().replaceAll("-", ""),
    name: path.basename(file),
    mime: type,
    data: bytes.toString("base64"),
  };
}
export async function atomicWrite(
  file: string,
  data: string | Buffer,
): Promise<void> {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await fs.writeFile(temp, data);
    await fs.rename(temp, file);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}
export async function readProject(file: string): Promise<Project> {
  const stat = await fs.stat(file);
  if (stat.size > 300 * 1024 * 1024)
    throw new Error("Projektdatei ist größer als 300 MB.");
  return validateProject(JSON.parse(await fs.readFile(file, "utf8")));
}
export async function saveProject(file: string, p: Project): Promise<void> {
  await atomicWrite(file, JSON.stringify(validateProject(p), null, 2));
}
export async function importFile(file: string) {
  const directory = path.dirname(file);
  async function local(relative: string) {
    const decoded = decodeURIComponent(relative.split(/[?#]/)[0]);
    const full = path.resolve(directory, decoded);
    const real = await fs.realpath(full),
      base = await fs.realpath(directory),
      rel = path.relative(base, real);
    if (rel.startsWith("..") || path.isAbsolute(rel))
      throw new Error("Import-Ressourcen müssen im Website-Ordner liegen.");
    return real;
  }
  const paths: string[] = [];
  async function scan(dir: string) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (
        entry.name.startsWith(".") ||
        ["node_modules", "dist", "build"].includes(entry.name)
      )
        continue;
      const absolute = path.join(dir, entry.name);
      if (entry.isSymbolicLink())
        throw new Error(
          "Symbolische Verknüpfungen im Website-Ordner werden nicht importiert: " +
            entry.name,
        );
      if (entry.isDirectory()) await scan(absolute);
      else if (entry.isFile())
        paths.push(path.relative(directory, absolute).replaceAll("\\", "/"));
      if (paths.length > 2000)
        throw new Error("Der Website-Ordner enthält mehr als 2000 Dateien.");
    }
  }
  await scan(directory);
  paths.sort((a, b) => a.localeCompare(b));
  const registry = new Map<string, Asset>();
  const localizeStylesheet = googleFontsImporter(registry, paths);
  const asset = async (r: string) => {
    if (registry.has(r)) return registry.get(r)!;
    const a = { ...(await readAsset(await local(r))), path: r };
    registry.set(r, a);
    return a;
  };
  for (const r of paths.filter((p) => !/\.html?$/i.test(p))) {
    if (!mime[path.extname(r).toLowerCase()]) continue;
    await asset(r);
  }
  const pages: SitePage[] = [],
    warnings = new Set<string>();
  for (const r of paths.filter((p) => /\.html?$/i.test(p))) {
    const result = await importHtml(
      await fs.readFile(await local(r), "utf8"),
      {
        text: async (p) =>
          registry.has(p)
            ? Buffer.from(registry.get(p)!.data, "base64").toString("utf8")
            : fs.readFile(await local(p), "utf8"),
        asset,
        localizeStylesheet,
      },
      r,
    );
    pages.push({
      path: r,
      title: result.project.title,
      language: result.project.language,
      root: result.project.root,
      source: result.project.source,
    });
    result.warnings.forEach((w) => warnings.add(r + ": " + w));
  }
  const entry = path.relative(directory, file).replaceAll("\\", "/"),
    active = pages.find((p) => p.path === entry);
  if (!active)
    throw new Error("Die gewählte HTML-Datei konnte nicht importiert werden.");
  return {
    project: {
      version: 1 as const,
      title: active.title,
      language: active.language,
      root: active.root,
      source: active.source,
      pagePath: active.path,
      pages,
      assets: [...registry.values()],
      navbarBreakpoint: 767,
    },
    warnings: [...warnings],
  };
}
export async function exportProject(
  directory: string,
  p: Project,
): Promise<void> {
  validateProject(p);
  const assets = assetFiles(p.assets);
  const used = new Set<string>();
  for (const page of pageList(p))
    walk(page.root, (n) => {
      for (const value of [
        ...Object.values(n.attrs),
        ...Object.values(n.styles).flatMap(Object.values),
      ])
        for (const match of value.matchAll(/asset:([\w-]+)/g))
          used.add(match[1]);
    });
  for (const a of p.assets) if (used.has(a.id)) for (const variant of a.variants || []) used.add(variant.id);
  if (p.source || p.pages) for (const a of assets) used.add(a.id);
  for (const id of used)
    if (!assets.some((a) => a.id === id))
      throw new Error("Ein verwendetes Medium fehlt: " + id);
  const files = exportFiles(p);
  for (const name of [
    ...Object.keys(files),
    ...assets.filter((a) => used.has(a.id)).map(assetPath),
  ])
    if (!safeSitePath(name)) throw new Error("Ungültiger Exportpfad: " + name);
  await fs.mkdir(path.join(directory, "assets"), { recursive: true });
  for (const [name, data] of Object.entries(files)) {
    const destination = path.join(directory, name);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await atomicWrite(destination, data);
  }
  for (const id of used) {
    const a = assets.find((a) => a.id === id);
    if (!a) throw new Error("Ein verwendetes Medium fehlt: " + id);
    const destination = path.join(directory, assetPath(a));
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await atomicWrite(destination, Buffer.from(a.data, "base64"));
  }
}
