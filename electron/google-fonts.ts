import { createHash, randomUUID } from "node:crypto";
import postcss from "postcss";
import valueParser from "postcss-value-parser";
import type { Asset } from "../src/shared/model";

// Keep downloaded resources inside the project, shared by all imported pages.
export function googleFontsImporter(
  registry: Map<string, Asset>,
  occupied: string[],
): (reference: string) => Promise<string | null> {
  let directory = "assets/wwb-google-fonts",
    suffix = 2;
  while (occupied.some((p) => p === directory || p.startsWith(directory + "/")))
    directory = "assets/wwb-google-fonts-" + suffix++;
  const sheets = new Map<string, Promise<string>>();
  const fonts = new Map<string, Promise<Asset>>();
  const hash = (url: string) =>
    createHash("sha256").update(url).digest("hex").slice(0, 24);
  const makeAsset = (file: string, mime: string, bytes: Buffer): Asset => ({
    id: "a" + randomUUID().replaceAll("-", ""),
    name: file,
    path: directory + "/" + file,
    mime,
    data: bytes.toString("base64"),
  });
  async function download(url: string, limit: number): Promise<Buffer> {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        // Request WOFF2 with all unicode ranges for Chromium-based previews.
        "User-Agent":
          "Mozilla/5.0 AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
      },
    });
    if (!response.ok || !response.body)
      throw new Error(
        "Download fehlgeschlagen (HTTP " + response.status + ").",
      );
    const reader = response.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) throw new Error("Schriftressource ist zu groß.");
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
    }
    return Buffer.concat(chunks);
  }
  async function stylesheet(url: string): Promise<string> {
    const sheet = postcss.parse(
      (await download(url, 2 * 1024 * 1024)).toString("utf8"),
    );
    const declarations: postcss.Declaration[] = [];
    sheet.walkDecls("src", (d) => {
      declarations.push(d);
    });
    if (!declarations.length || declarations.length > 128)
      throw new Error("Keine unterstützten Schriftdefinitionen gefunden.");
    const downloaded = new Map<string, Asset>();
    await Promise.all(
      declarations.map(async (d) => {
        const parsed = valueParser(d.value),
          urls: valueParser.FunctionNode[] = [];
        parsed.walk((n) => {
          if (n.type === "function" && n.value.toLowerCase() === "url")
            urls.push(n);
        });
        for (const node of urls) {
          const raw = valueParser
            .stringify(node.nodes)
            .trim()
            .replace(/^(['"])(.*)\1$/s, "$2");
          const font = new URL(raw, url);
          const namedFont = /\.(woff2?|ttf|otf)$/i.test(font.pathname);
          const variableFont = font.pathname === "/l/font" && !!font.searchParams.get("kit");
          if (
            font.protocol !== "https:" ||
            font.hostname !== "fonts.gstatic.com" ||
            font.port ||
            font.username ||
            font.password ||
            (!namedFont && !variableFont)
          )
            throw new Error("Nicht unterstützte Google-Fonts-Ressource.");
          const key = font.href;
          if (!fonts.has(key))
            fonts.set(
              key,
              download(key, 10 * 1024 * 1024).then((bytes) => {
                // Google may serve variable/subset fonts via /l/font?kit=…,
                // which has no filename. The bytes determine the local type.
                const signature = bytes.subarray(0, 4).toString("latin1");
                const extension = signature === "wOF2" ? "woff2" : signature === "wOFF" ? "woff" : signature === "OTTO" ? "otf" : signature === "\u0000\u0001\u0000\u0000" || signature === "true" ? "ttf" : undefined;
                if (!extension) throw new Error("Die Google-Fonts-Antwort enthält keine unterstützte Schriftdatei.");
                return makeAsset(
                  hash(key) + "." + extension,
                  "font/" + extension,
                  bytes,
                );
              }),
            );
          const asset = await fonts.get(key)!;
          downloaded.set(asset.path!, asset);
          node.nodes = [
            {
              type: "string",
              quote: '"',
              value: asset.name,
              sourceIndex: 0,
              sourceEndIndex: asset.name.length,
            },
          ];
        }
        d.value = parsed.toString();
      }),
    );
    if (!downloaded.size) throw new Error("Keine Schriftdateien gefunden.");
    const asset = makeAsset(
      hash(url) + ".css",
      "text/css",
      Buffer.from(sheet.toString()),
    );
    for (const [key, font] of downloaded) registry.set(key, font);
    registry.set(asset.path!, asset);
    return asset.path!;
  }
  return async (reference) => {
    let url: URL;
    try {
      url = new URL(reference, "https://fonts.googleapis.com");
    } catch {
      return null;
    }
    if (
      !/^(https:)?\/\//i.test(reference) ||
      url.protocol !== "https:" ||
      url.hostname !== "fonts.googleapis.com" ||
      url.port ||
      url.username ||
      url.password ||
      !["/css", "/css2"].includes(url.pathname)
    )
      return null;
    if (!sheets.has(url.href)) sheets.set(url.href, stylesheet(url.href));
    return sheets.get(url.href)!;
  };
}
