import { it, expect } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import {
  importFile,
  exportProject,
  readProject,
  saveProject,
} from "../electron/files";
import { importHtml, resolveSiteReference } from "../src/serialization/import";
import {
  validateProject,
  pageList,
  walk,
  type WebNode,
} from "../src/shared/model";
import { useEditor } from "../src/editor/store";
it("erhält Inline-SVG, b, details und alle zugehörigen Textinhalte", async () => {
  const html =
    '<body><svg viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg><details><summary>Mehr</summary><p>Text <b>bleibt</b> erhalten.</p></details></body>';
  const result = await importHtml(html, {
    text: async () => "",
    asset: async () => {
      throw new Error("missing");
    },
  });
  const nodes: WebNode[] = [];
  walk(result.project.root, (n) => nodes.push(n));
  expect(result.warnings).toEqual([]);
  expect(nodes.find((n) => n.tag === "svg")?.attrs.viewBox).toBe("0 0 10 10");
  expect(nodes.find((n) => n.tag === "b")?.children[0].text).toBe("bleibt");
  expect(nodes.find((n) => n.tag === "details")?.children).toHaveLength(2);
  expect(() => validateProject(result.project)).not.toThrow();
});
it("erhält CSS-Variablen, Pseudoklassen, Animationen und beliebige Media Queries", async () => {
  const rules =
    ":root{--ink:red} .a>b:hover:after{color:var(--ink);width:calc(100% - 20px)} @media(max-width:760px){.a{display:block}} @media(prefers-reduced-motion:reduce){*{animation:none!important}} @keyframes move{to{transform:translateX(10px)}}";
  const result = await importHtml(
    "<style>" + rules + '</style><div class="a"><b>Inhalt</b></div>',
    {
      text: async () => "",
      asset: async () => {
        throw new Error("missing");
      },
    },
  );
  expect(result.project.source?.css).toBe(rules);
  expect(result.warnings).toEqual([]);
});
it("importiert mehrere Seiten, Schriften, Skripte und Lizenzen portabel und exportiert sie wieder", async () => {
  const folder = await fs.mkdtemp(path.resolve("test-results/site-"));
  try {
    await fs.mkdir(path.join(folder, "assets"));
    await fs.mkdir(path.join(folder, "pages"));
    const style =
      "@font-face{font-family:Test;src:url(assets/test.ttf)} :root{--ink:red} .hero p:hover{color:var(--ink)} @media(max-width:760px){h1{font-size:24px}}";
    await fs.writeFile(path.join(folder, "styles.css"), style);
    await fs.writeFile(
      path.join(folder, "site.js"),
      'document.body.dataset.loaded="yes";',
    );
    await fs.writeFile(
      path.join(folder, "assets/test.ttf"),
      Buffer.from([0, 1, 0, 0, 1]),
    );
    await fs.writeFile(path.join(folder, "assets/LICENSE.txt"), "Font-Lizenz");
    await fs.writeFile(
      path.join(folder, "index.html"),
      '<html lang="de"><head><title>Home</title><link rel="stylesheet" href="styles.css"><script src="site.js" defer></script></head><body><h1>Start</h1><a href="pages/team.html">Team</a></body></html>',
    );
    await fs.writeFile(
      path.join(folder, "pages/team.html"),
      '<html lang="de"><head><title>Team</title><link rel="stylesheet" href="../styles.css"><script src="../site.js" defer></script></head><body><h1>Menschen</h1><details><summary>Details</summary><b>Alle da</b></details></body></html>',
    );
    const result = await importFile(path.join(folder, "index.html"));
    expect(result.warnings).toEqual([]);
    expect(result.project.pages?.map((p) => p.path)).toEqual([
      "index.html",
      "pages/team.html",
    ]);
    expect(result.project.assets.map((a) => a.path)).toEqual(
      expect.arrayContaining([
        "styles.css",
        "site.js",
        "assets/test.ttf",
        "assets/LICENSE.txt",
      ]),
    );
    useEditor.getState().load(result.project);
    useEditor.getState().change((p) => {
      p.title = "Home bearbeitet";
    });
    useEditor.getState().switchPage("pages/team.html");
    useEditor.getState().change((p) => {
      p.title = "Team bearbeitet";
    });
    useEditor.getState().switchPage("index.html");
    expect(useEditor.getState().project.title).toBe("Home bearbeitet");
    expect(
      pageList(useEditor.getState().project).find(
        (p) => p.path === "pages/team.html",
      )?.title,
    ).toBe("Team bearbeitet");
    const saved = path.join(folder, "test.wwb");
    await saveProject(saved, useEditor.getState().project);
    const restored = await readProject(saved);
    expect(restored.pages).toHaveLength(2);
    const output = path.join(folder, "export");
    await exportProject(output, restored);
    expect(await fs.readFile(path.join(output, "styles.css"), "utf8")).toBe(
      style,
    );
    expect(await fs.readFile(path.join(output, "site.js"), "utf8")).toBe(
      'document.body.dataset.loaded="yes";',
    );
    expect(await fs.readFile(path.join(output, "assets/test.ttf"))).toEqual(
      Buffer.from([0, 1, 0, 0, 1]),
    );
    expect(
      await fs.readFile(path.join(output, "assets/LICENSE.txt"), "utf8"),
    ).toBe("Font-Lizenz");
    expect(
      await fs.readFile(path.join(output, "pages/team.html"), "utf8"),
    ).toContain("<details>");
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
});
it("weist Ressourcen außerhalb des Website-Ordners und gefährliche Projektpfade zurück", () => {
  expect(() => resolveSiteReference("index.html", "../outside.css")).toThrow();
  expect(resolveSiteReference("pages/team.html", "../assets/font.ttf")).toBe(
    "assets/font.ttf",
  );
  const p = useEditor.getState().project;
  expect(() => validateProject({ ...p, pagePath: "../escape.html" })).toThrow();
});
