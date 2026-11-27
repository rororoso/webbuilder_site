import { describe, expect, it } from "vitest";
import { node } from "../src/shared/model";
import { canEditText, textParts } from "../src/shared/text";

describe("Importierte Textbereiche", () => {
  it("erlaubt Plakattexte mit Zeilenumbruch und eigenständig formatiertem Untertitel", () => {
    const title = node("div", "Plakat", "", {}, [
      node("#text", "Text", "STATION"), node("br", "Umbruch"),
      node("#text", "Text", "SOUND"),
      node("span", "Untertitel", "VOL. 02", {}, [], { class: "poster-outline" }),
    ]);
    expect(canEditText(title)).toBe(true);
    const parts = textParts(title);
    expect(parts.map((p) => p.text)).toEqual(["STATION", "SOUND", "VOL. 02"]);
    parts[0].text = "NEUE STATION";
    expect(title.children[1].tag).toBe("br");
    expect(title.children[3].attrs.class).toBe("poster-outline");
  });

  it("erlaubt verschachtelte Hervorhebungen, Bildunterschriften und Zusammenfassungen", () => {
    for (const tag of ["p", "div", "li", "figcaption", "summary", "h3"]) {
      const text = node(tag, "Text", "Ein ", {}, [
        node("b", "Fett", "wichtiger ", {}, [node("em", "Kursiv", "Text")]),
        node("br", "Umbruch"), node("abbr", "Abkürzung", "HTML"),
      ]);
      expect(canEditText(text)).toBe(true);
      expect(textParts(text).map((p) => p.text)).toEqual(["Ein ", "wichtiger ", "Text", "HTML"]);
    }
  });

  it("schützt Layouts, Medien, Skripte und Formulare vor Text-Ersetzung", () => {
    for (const tag of ["article", "form", "input", "script", "style", "svg", "img", "body"])
      expect(canEditText(node(tag, tag, "Inhalt"))).toBe(false);
    expect(canEditText(node("div", "Layout", "", {}, [node("p", "Absatz", "Text")]))).toBe(false);
    expect(canEditText(node("p", "Bild", "", {}, [node("img", "Foto")]))).toBe(false);
    expect(canEditText(node("div", "Layout", "", {}, [
      node("span", "Inline", "", {}, [node("div", "Block", "Text")]),
    ]))).toBe(false);
  });
});
