import { describe, it, expect } from "vitest";
import { HtmlValidate } from "html-validate";
import postcss from "postcss";
import {
  newProject,
  createComponent,
  catalog,
} from "../src/components/catalog";
import { css, exportFiles, assetName } from "../src/serialization/render";
import { importHtml } from "../src/serialization/import";
import { walk, type WebNode } from "../src/shared/model";
const io = {
  text: async () => "",
  asset: async () => {
    throw new Error("missing");
  },
};
describe("Website-Serialisierung", () => {
  it("meldet manuell doppelt gesetzte HTML-IDs vor dem Export", () => {
    const p = newProject();
    p.root.children[0].attrs.id = "doppelt";
    p.root.children[1].attrs.id = "doppelt";
    expect(() => exportFiles(p)).toThrow("eindeutig");
  });
  it("trennt Basis-, Tablet- und Mobilregeln und erhält Display beim Einblenden", () => {
    const p = newProject(),
      n = p.root.children[1];
    n.styles.mobile.padding = "10px";
    n.styles.tablet.padding = "20px";
    n.hidden.mobile = true;
    const result = css(p);
    expect(result).toContain("@media (max-width: 767px)");
    expect(result).toContain(
      "@media (min-width: 768px) and (max-width: 1023px)",
    );
    expect(n.styles.base.display).toBe("grid");
    expect(result).toContain("display: none !important");
    n.hidden.mobile = false;
    expect(css(p)).not.toContain(".ww-" + n.id + " { display: none !important");
  });
  it("exportiert ohne Editor-Bridge und mit benötigter Navigation", () => {
    const p = newProject();
    const files = exportFiles(p);
    expect(files["index.html"]).not.toMatch(
      /data-node-id|contenteditable|iframe|nodeIntegration/,
    );
    expect(files["index.html"]).toContain("script.js");
    expect(files["script.js"]).toContain("aria-expanded");
    expect(() => postcss.parse(files["style.css"])).not.toThrow();
  });
  it("erzeugt für alle Komponenten gültiges HTML", async () => {
    const p = newProject();
    p.root.children = catalog
      .filter(
        (c) =>
          !["input", "email", "textarea", "checkbox", "submit"].includes(c.key),
      )
      .map((c) => createComponent(c.key));
    const validator = new HtmlValidate({
      extends: ["html-validate:recommended"],
      rules: {
        "heading-level": "off",
      },
    });
    const result = await validator.validateString(exportFiles(p)["index.html"]);
    expect(
      result.results
        .flatMap((r) => r.messages)
        .map((m) => m.ruleId + ": " + m.message),
    ).toEqual([]);
  });
  it("ersetzt Asset-Referenzen und hält Dateinamen im Zielordner", () => {
    const p = newProject();
    p.assets = [
      {
        id: "a1",
        name: "../image test.svg",
        mime: "image/svg+xml",
        data: "PHN2Zy8+",
      },
    ];
    p.root.children = [createComponent("img")];
    p.root.children[0].attrs.src = "asset:a1";
    expect(exportFiles(p)["index.html"]).toContain(
      "assets/" + assetName(p.assets[0]),
    );
    expect(assetName(p.assets[0])).not.toMatch(/[\\/]/);
  });
});
describe("HTML/CSS-Import", () => {
  it("erhält Priorität über Basis- und Media-Regeln hinweg", async () => {
    const result = await importHtml(
      '<style>#x{font-size:50px} @media(max-width:767px){h1{font-size:20px;color:blue!important}}</style><h1 id="x" style="color:red">Hi</h1>',
      io,
    );
    const h = result.project.root.children[0];
    expect(h.attrs.style).toBe("color:red");
    expect(result.project.source?.css).toContain("#x{font-size:50px}");
    expect(result.project.source?.css).toContain(
      "h1{font-size:20px;color:blue!important}",
    );
    expect(result.warnings).toEqual([]);
  });
  it("erhält relative Hintergrundbilder aus verknüpften Stylesheets", async () => {
    const result = await importHtml(
      '<link rel="stylesheet" href="css/style.css"><div>Hi</div>',
      {
        text: async () => "div{background-image:url(../garten.svg)}",
        asset: async (relative) => {
          expect(relative).toBe("garten.svg");
          return {
            id: "abg",
            name: "garten.svg",
            mime: "image/svg+xml",
            data: "PHN2Zy8+",
          };
        },
      },
    );
    expect(result.project.source?.css).toContain('url("asset:abg")');
    expect(result.warnings).toEqual([]);
  });
  it("übernimmt Attribute, Inline-Styles und Geräte-Overrides mit CSS-Priorität", async () => {
    const html =
      '<html lang="de"><head><title>Test</title><style>p {color:red} .text {color:blue} #intro {color:green} @media(max-width:767px){p{font-size:18px}}</style></head><body><p id="intro" class="text" style="padding: 4px">Hallo</p></body></html>';
    const result = await importHtml(html, io);
    const n = result.project.root.children[0];
    expect(n.attrs.style).toContain("padding: 4px");
    expect(result.project.source?.css).toContain("#intro {color:green}");
    expect(result.project.source?.css).toContain(
      "@media(max-width:767px){p{font-size:18px}}",
    );
    expect(n.children[0].text).toBe("Hallo");
    expect(result.warnings).toEqual([]);
  });
  it("respektiert !important vor spezifischeren normalen Regeln", async () => {
    const result = await importHtml(
      '<style>p{color:red!important} #x{color:blue}</style><p id="x" style="color:green">Hi</p>',
      io,
    );
    expect(result.project.source?.css).toContain(
      "p{color:red!important} #x{color:blue}",
    );
    expect(result.project.root.children[0].attrs.style).toBe("color:green");
  });
  it("erhält Skripte, komplexe Selektoren und eigene Breakpoints; filtert Eventattribute", async () => {
    const result = await importHtml(
      '<script>alert(1)</script><style>div p{color:red}@media(max-width:600px){p{color:green}}</style><p onclick="bad()">Hi</p>',
      io,
    );
    expect(result.project.source?.head).toContain("<script>alert(1)</script>");
    expect(result.project.source?.css).toContain(
      "div p{color:red}@media(max-width:600px){p{color:green}}",
    );
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings.join(" ")).toContain("onclick");
    expect(exportFiles(result.project)["index.html"]).not.toContain("bad()");
  });
  it("bettet lokale Medien ein und meldet fehlende Medien", async () => {
    const result = await importHtml(
      '<img src="ok.svg" alt="Test"><img src="missing.png" alt="Fehlt">',
      {
        ...io,
        asset: async (r) => {
          if (r !== "ok.svg") throw new Error("missing");
          return {
            id: "atest",
            name: "ok.svg",
            mime: "image/svg+xml",
            data: "PHN2Zy8+",
          };
        },
      },
    );
    expect(result.project.assets).toHaveLength(1);
    expect(result.project.root.children[0].attrs.src).toBe("asset:atest");
    expect(result.warnings.join(" ")).toContain("missing.png");
  });
  it("erhält Texte und unterstützte Styles über Export und erneuten Import", async () => {
    const first = await importHtml(
      "<style>h1{font-size:40px}@media(max-width:767px){h1{font-size:24px}}</style><h1>Meine Seite</h1>",
      io,
    );
    const files = exportFiles(first.project);
    const second = await importHtml(files["index.html"], {
      ...io,
      text: async () => files["style.css"],
    });
    let heading: WebNode | undefined;
    walk(second.project.root, (n) => {
      if (n.tag === "h1") heading = n;
    });
    expect(heading?.children[0].text).toBe("Meine Seite");
    expect(second.project.source?.css).toContain(
      "h1{font-size:40px}@media(max-width:767px){h1{font-size:24px}}",
    );
  });
});
