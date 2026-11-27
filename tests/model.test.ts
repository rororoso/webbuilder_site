import { describe, it, expect, beforeEach } from "vitest";
import {
  node,
  place,
  find,
  validateProject,
  canInsert,
  safeStyle,
  safeUrl,
  walk,
} from "../src/shared/model";
import {
  newProject,
  createComponent,
  catalog,
} from "../src/components/catalog";
import { useEditor } from "../src/editor/store";
describe("Dokumentbefehle", () => {
  it("hält HTML-IDs beim wiederholten Einfügen von Vorlagen eindeutig", () => {
    const s = useEditor.getState();
    s.load(newProject());
    const root = useEditor.getState().project.root.id;
    s.insert("contact", root, "inside");
    s.insert("contact", root, "inside");
    const ids: string[] = [];
    walk(useEditor.getState().project.root, (n) => {
      if (n.attrs.id) ids.push(n.attrs.id);
    });
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("kontakt-2");
  });
  it("erneuert Menü-Referenzen beim Duplizieren einer Navbar", () => {
    const s = useEditor.getState();
    s.load(newProject());
    s.select(useEditor.getState().project.root.children[0].id);
    s.duplicate();
    const nav = find(
      useEditor.getState().project.root,
      useEditor.getState().selected,
    )!;
    const toggle = nav.children.find((n) => n.kind === "navtoggle")!,
      links = nav.children.find((n) => n.kind === "navlinks")!;
    expect(toggle.attrs["aria-controls"]).toBe(links.attrs.id);
    expect(nav.children[2].attrs.id).not.toBe(
      useEditor.getState().project.root.children[0].children[2].attrs.id,
    );
  });
  beforeEach(() => useEditor.getState().load(newProject()));
  it("validiert alle Komponenten und das Ausgangsprojekt", () => {
    for (const c of catalog) {
      const p = newProject();
      p.root.children.push(createComponent(c.key));
      expect(validateProject(p).version).toBe(1);
    }
  });
  it("verschiebt vor/nach und innerhalb ohne Elemente zu verlieren", () => {
    const a = node("div", "A"),
      b = node("div", "B"),
      c = node("p", "C", "Text"),
      root = node("body", "Seite", "", {}, [a, b, c]);
    expect(place(root, c, a.id, "inside")).toBe(true);
    expect(a.children[0].id).toBe(c.id);
    expect(root.children).toHaveLength(2);
    expect(place(root, c, b.id, "after")).toBe(true);
    expect(root.children.map((n) => n.id)).toEqual([a.id, b.id, c.id]);
  });
  it("verhindert Zyklen, ungültige Eltern und verschachtelte Formulare", () => {
    const p = node("div", "Parent"),
      c = node("div", "Child");
    p.children = [c];
    expect(canInsert(c, p)).toBe(false);
    expect(canInsert(node("img", "Bild"), p)).toBe(false);
    const form = node("form", "Formular", "", {}, [node("div", "Inner")]);
    const root = node("body", "Seite", "", {}, [form]);
    expect(
      place(root, node("form", "Neu"), form.children[0].id, "inside"),
    ).toBe(false);
  });
  it("stellt Struktur und Styles mit Undo und Redo wieder her", () => {
    const s = useEditor.getState();
    s.insert("h2");
    const id = useEditor.getState().selected;
    s.change((p) => {
      find(p.root, id)!.styles.mobile["font-size"] = "20px";
    });
    expect(
      find(useEditor.getState().project.root, id)!.styles.mobile["font-size"],
    ).toBe("20px");
    s.undo();
    expect(
      find(useEditor.getState().project.root, id)!.styles.mobile["font-size"],
    ).toBeUndefined();
    s.undo();
    expect(find(useEditor.getState().project.root, id)).toBeUndefined();
    s.redo();
    s.redo();
    expect(
      find(useEditor.getState().project.root, id)!.styles.mobile["font-size"],
    ).toBe("20px");
  });
  it("gruppiert zusammengehörige Eingaben", () => {
    const s = useEditor.getState();
    s.change((p) => {
      p.title = "A";
    }, "title");
    s.change((p) => {
      p.title = "AB";
    }, "title");
    s.undo();
    expect(useEditor.getState().project.title).toBe("Meine Website");
  });
  it("markiert parallele Änderungen während Speichern weiterhin ungespeichert", () => {
    const s = useEditor.getState(),
      revision = s.revision;
    s.change((p) => {
      p.title = "Spätere Änderung";
    });
    s.saved("test.wwb", revision);
    expect(useEditor.getState().dirty).toBe(true);
  });
  it("weist unbekannte Versionen, doppelte IDs und aktive Inhalte zurück", () => {
    const p = newProject();
    expect(() => validateProject({ ...p, version: 2 })).toThrow();
    p.root.children[0].id = p.root.id;
    expect(() => validateProject(p)).toThrow();
    expect(safeStyle("color", "red;}</style><script>")).toBe(false);
    expect(safeUrl("javascript:alert(1)")).toBe(false);
    expect(() =>
      validateProject({ ...newProject(), language: 'x" onload="bad' }),
    ).toThrow();
  });
  it("dupliziert mit neuen internen IDs", () => {
    const s = useEditor.getState();
    s.select(s.project.root.children[1].id);
    s.duplicate();
    const ids: string[] = [];
    walk(useEditor.getState().project.root, (n) => ids.push(n.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
