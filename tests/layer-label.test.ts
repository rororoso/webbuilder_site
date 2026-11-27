import { describe, expect, it } from "vitest";
import { node } from "../src/shared/model";
import { layerLabel } from "../src/editor/layer-label";

describe("Namen in der Ebenenliste", () => {
  it("zeigt verschachtelten Text und aktualisiert den Namen nach Änderungen", () => {
    const title = node("h2", "h2", "", {}, [
      node("#text", "Text", "Hallo "), node("strong", "strong", "Welt"),
      node("br", "br"), node("#text", "Text", "  und\n Freunde"),
    ]);
    expect(layerLabel(title)).toBe("Hallo Welt und Freunde");
    title.children[1].text = "Berlin";
    expect(layerLabel(title)).toBe("Hallo Berlin und Freunde");
    expect(title.name).toBe("h2");
  });

  it("benennt Bereiche nach ihrer Überschrift und ignoriert Skripte und versteckte Texte", () => {
    const area = node("section", "section", "", {}, [
      node("script", "script", "window.secret = 'Code';"),
      node("h2", "h2", "Versteckt", {}, [], { hidden: "" }),
      node("p", "p", "Einleitung"), node("h2", "h2", "Unsere Events"),
      node("p", "p", "Details"),
    ]);
    expect(layerLabel(area)).toBe("Abschnitt · Unsere Events");
    expect(layerLabel(node("body", "body", "", {}, [area]))).toBe("Seite");
    expect(layerLabel(node("div", "div", "", {}, [node("style", "style", ".secret {}")]))).toBe("Bereich");
  });

  it("nutzt Bildbeschreibungen, Beschriftungen und sinnvolle Ersatznamen", () => {
    expect(layerLabel(node("img", "img", "", {}, [], { alt: "Alter Bahnhof" }))).toBe("Bild · Alter Bahnhof");
    expect(layerLabel(node("button", "button", "", {}, [], { "aria-label": "Menü öffnen" }))).toBe("Menü öffnen");
    expect(layerLabel(node("input", "input", "", {}, [], { placeholder: "E-Mail", value: "privat", type: "password" }))).toBe("Eingabefeld · E-Mail");
    expect(layerLabel(node("div", "Bildergalerie"))).toBe("Bildergalerie");
    expect(layerLabel(node("nav", "nav"))).toBe("Navigation");
  });

  it("kürzt lange Texte ohne den Inhalt zu verändern", () => {
    const paragraph = node("p", "p", "Ein langer Text ".repeat(40));
    expect(layerLabel(paragraph).length).toBeLessThanOrEqual(80);
    expect(layerLabel(paragraph)).toMatch(/…$/);
    expect(paragraph.text).toBe("Ein langer Text ".repeat(40));
  });
});
