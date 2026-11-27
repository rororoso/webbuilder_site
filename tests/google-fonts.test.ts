import { afterEach, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import {
  importFile,
  exportProject,
  saveProject,
  readProject,
} from "../electron/files";

const url =
  "https://fonts.googleapis.com/css2?family=Rubik+Spray+Paint&family=Sofia+Sans:wght@400;600;800;900&display=swap";
const fontUrl = "https://fonts.gstatic.com/s/sofia/v1/latin.woff2";
const fontBytes = new Uint8Array([119, 79, 70, 50, 0, 1, 2, 3]);
afterEach(() => vi.unstubAllGlobals());

async function site(run: (folder: string) => Promise<void>) {
  await fs.mkdir("test-results", { recursive: true });
  const folder = await fs.mkdtemp(path.resolve("test-results/google-fonts-"));
  try {
    await run(folder);
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
}

it("übernimmt Google Fonts einmal für mehrere Seiten und exportiert sie nach dem Speichern offline", async () => {
  const fetcher = vi.fn(async (reference: string) => {
    if (reference === url)
      return new Response(
        `@font-face{font-family:'Sofia Sans';font-weight:400 900;src:url('${fontUrl}') format('woff2');unicode-range:U+0000-00FF}@font-face{font-family:'Sofia Sans';font-weight:600;src:url(${fontUrl}) format('woff2')}`,
      );
    if (reference === fontUrl) return new Response(fontBytes);
    throw new Error("Unexpected request: " + reference);
  });
  vi.stubGlobal("fetch", fetcher);
  await site(async (folder) => {
    await fs.mkdir(path.join(folder, "pages"));
    // A pre-existing directory must never be overwritten by downloaded fonts.
    await fs.mkdir(path.join(folder, "assets/wwb-google-fonts"), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(folder, "assets/wwb-google-fonts/keep.txt"),
      "keep",
    );
    for (const page of ["index.html", "pages/team.html"])
      await fs.writeFile(
        path.join(folder, page),
        `<head><link rel="stylesheet" href="${url.replaceAll("&", "&amp;")}" integrity="old-hash" media="screen"></head><body><h1>Hallo</h1></body>`,
      );
    const result = await importFile(path.join(folder, "index.html"));
    expect(result.warnings).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      result.project.assets.filter((a) => a.mime === "font/woff2"),
    ).toHaveLength(1);
    const stylesheet = result.project.assets.find(
      (a) => a.mime === "text/css",
    )!;
    const font = result.project.assets.find((a) => a.mime === "font/woff2")!;
    expect(stylesheet.path).toMatch(/^assets\/wwb-google-fonts-2\//);
    expect(result.project.source?.css).toContain("asset:" + font.id);
    expect(result.project.source?.head).not.toContain("fonts.googleapis.com");
    expect(result.project.source?.head).not.toContain("integrity=");
    expect(result.project.source?.head).toContain('media="screen"');
    fetcher.mockImplementation(async () => {
      throw new Error("offline");
    });
    const file = path.join(folder, "project.wwb");
    await saveProject(file, result.project);
    const restored = await readProject(file);
    const output = path.join(folder, "export");
    await exportProject(output, restored);
    const head = await fs.readFile(
      path.join(output, "pages/team.html"),
      "utf8",
    );
    expect(head).toContain('href="../' + stylesheet.path + '"');
    expect(head).not.toContain("fonts.googleapis.com");
    const css = await fs.readFile(path.join(output, stylesheet.path!), "utf8");
    expect(css).toContain('url("' + font.name + '")');
    expect(css).toContain("unicode-range:U+0000-00FF");
    expect(css).not.toContain("fonts.gstatic.com");
    expect(await fs.readFile(path.join(output, font.path!))).toEqual(
      Buffer.from(fontBytes),
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

it("behält bei fehlender Internetverbindung das Stylesheet und meldet den fehlgeschlagenen Download", async () => {
  const fetcher = vi.fn(async () => {
    throw new Error("offline");
  });
  vi.stubGlobal("fetch", fetcher);
  await site(async (folder) => {
    for (const page of ["index.html", "team.html"])
      await fs.writeFile(
        path.join(folder, page),
        `<link rel="stylesheet" href="${url}"><h1>Text</h1>`,
      );
    const result = await importFile(path.join(folder, "index.html"));
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain(
      "konnte nicht lokal übernommen werden",
    );
    expect(result.warnings[0]).toContain("offline");
    expect(result.project.source?.head).toContain("fonts.googleapis.com");
    expect(result.project.assets).toHaveLength(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

it("lädt keine fremden Hosts aus einer Schriftdefinition und erhält bei Fehlern den Original-Link", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response("@font-face{src:url(https://example.org/private.woff2)}"),
  );
  vi.stubGlobal("fetch", fetcher);
  await site(async (folder) => {
    await fs.writeFile(
      path.join(folder, "index.html"),
      `<link rel="stylesheet" href="${url}">`,
    );
    const result = await importFile(path.join(folder, "index.html"));
    expect(result.warnings.join(" ")).toContain(
      "Nicht unterstützte Google-Fonts-Ressource",
    );
    expect(result.project.assets).toHaveLength(0);
    expect(result.project.source?.head).toContain("fonts.googleapis.com");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

it("übernimmt protokollrelative Google-Fonts-Links und lässt andere Stylesheets unverändert", async () => {
  const fetcher = vi.fn(async (reference: string) =>
    reference.includes("fonts.googleapis.com")
      ? new Response(`@font-face{src:url(${fontUrl})}`)
      : new Response(fontBytes),
  );
  vi.stubGlobal("fetch", fetcher);
  await site(async (folder) => {
    await fs.writeFile(
      path.join(folder, "index.html"),
      `<link rel="stylesheet" href="${url.replace("https:", "")}"><link rel="stylesheet" href="https://example.org/style.css">`,
    );
    const result = await importFile(path.join(folder, "index.html"));
    expect(result.warnings).toEqual([
      "index.html: Externes Stylesheet bleibt extern: https://example.org/style.css",
    ]);
    expect(result.project.source?.head).not.toContain("fonts.googleapis.com");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

it("übernimmt die gemeldete variable Sofia-Sans-Anfrage mit endungslosen Google-Schriftadressen", async () => {
  const variableUrl = "https://fonts.googleapis.com/css2?family=Rubik+Spray+Paint&family=Sofia+Sans:wght@400..900&display=swap";
  const variableFont = "https://fonts.gstatic.com/l/font?kit=Yq67-LCVXSLy9uPBwlAThu1SY8Cx8rlT69B6sM_mjAJawvwiebco4E1Oz1Ok&skey=ad5a8090a951d69a&v=v20";
  const fetcher = vi.fn(async (reference: string) => {
    if (reference === variableUrl) return new Response(`@font-face{font-family:'Rubik Spray Paint';src:url(${fontUrl}) format('woff2')}@font-face{font-family:'Sofia Sans';font-weight:400 900;src:url(${variableFont}) format('woff2');unicode-range:U+0000-00FF}`);
    if (reference === variableFont || reference === fontUrl) return new Response(fontBytes);
    throw new Error("Unexpected request: " + reference);
  });
  vi.stubGlobal("fetch", fetcher);
  await site(async (folder) => {
    for (const page of ["index.html", "events.html", "404.html"])
      await fs.writeFile(path.join(folder, page), `<link rel="stylesheet" href="${variableUrl.replaceAll("&", "&amp;")}"><h1>Äöü Sofia Sans</h1>`);
    const result = await importFile(path.join(folder, "index.html"));
    expect(result.warnings).toEqual([]);
    expect(result.project.assets.filter((a) => a.mime === "font/woff2")).toHaveLength(2);
    expect(fetcher).toHaveBeenCalledTimes(3);
    const sheet = result.project.assets.find((a) => a.mime === "text/css")!;
    const css = Buffer.from(sheet.data, "base64").toString("utf8");
    expect(css).toContain("font-weight:400 900");
    expect(css).toContain("unicode-range:U+0000-00FF");
    expect(css).not.toContain("fonts.gstatic.com");
    expect(result.project.pages?.every((p) => !p.source?.head.includes("fonts.googleapis.com"))).toBe(true);
    const saved = path.join(folder, "variable.wwb");
    await saveProject(saved, result.project);
    fetcher.mockImplementation(async () => { throw new Error("offline"); });
    const output = path.join(folder, "export");
    await exportProject(output, await readProject(saved));
    expect(await fs.readFile(path.join(output, sheet.path!), "utf8")).toBe(css);
    for (const font of result.project.assets.filter((a) => a.mime === "font/woff2")) {
      expect(font.path).toMatch(/\.woff2$/);
      expect(await fs.readFile(path.join(output, font.path!))).toEqual(Buffer.from(fontBytes));
    }
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});

it("bestimmt das lokale Schriftformat anhand des Inhalts und lehnt HTML-Antworten ab", async () => {
  const endpoint = "https://fonts.gstatic.com/l/font?kit=sample&v=v20";
  const fetcher = vi.fn(async (reference: string) => reference === url
    ? new Response(`@font-face{font-family:'Sofia Sans';src:url(${endpoint}) format('truetype')}`)
    : new Response(new Uint8Array([0, 1, 0, 0, 0, 2, 3, 4])));
  vi.stubGlobal("fetch", fetcher);
  await site(async (folder) => {
    await fs.writeFile(path.join(folder, "index.html"), `<link rel="stylesheet" href="${url}">`);
    const result = await importFile(path.join(folder, "index.html"));
    expect(result.warnings).toEqual([]);
    expect(result.project.assets.find((a) => a.mime === "font/ttf")?.path).toMatch(/\.ttf$/);
    fetcher.mockImplementation(async (reference: string) => reference === url
      ? new Response(`@font-face{src:url(${endpoint}) format('woff2')}`)
      : new Response("<html>Not a font</html>"));
    const invalid = await importFile(path.join(folder, "index.html"));
    expect(invalid.project.assets).toHaveLength(0);
    expect(invalid.warnings.join(" ")).toContain("keine unterstützte Schriftdatei");
    expect(invalid.project.source?.head).toContain("fonts.googleapis.com");
  });
});
