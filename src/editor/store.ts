import { create } from "zustand";
import { newProject, createComponent } from "../components/catalog";
import {
  find,
  parentOf,
  place,
  uid,
  type Project,
  type WebNode,
  type Device,
  validateProject,
  walk,
  syncPage,
  pageList,
  onPage,
} from "../shared/model";
interface State {
  project: Project;
  selected: string;
  device: Device;
  past: Project[];
  future: Project[];
  dirty: boolean;
  filePath: string;
  revision: number;
  select: (id: string) => void;
  setDevice: (d: Device) => void;
  switchPage: (path: string) => void;
  change: (recipe: (p: Project) => void, group?: string) => void;
  insert: (
    key: string,
    target?: string,
    mode?: "inside" | "before" | "after",
  ) => void;
  move: (
    id: string,
    target: string,
    mode: "inside" | "before" | "after",
  ) => void;
  remove: () => void;
  duplicate: () => void;
  undo: () => void;
  redo: () => void;
  load: (p: Project, path?: string) => void;
  applyAgent: (
    p: Project,
    expectedRevision: number,
    expectedPage: string,
  ) => void;
  saved: (path: string, revision: number) => void;
}
let lastGroup = "",
  lastTime = 0;
const initial = newProject();
export const useEditor = create<State>((set, get) => ({
  project: initial,
  selected: initial.root.id,
  device: "base",
  past: [],
  future: [],
  dirty: false,
  filePath: "",
  revision: 0,
  select: (id) => set({ selected: id }),
  setDevice: (device) => set({ device }),
  switchPage: (path) => {
    const s = get(),
      pages = pageList(s.project),
      page = pages.find((p) => p.path === path);
    if (!page || path === s.project.pagePath) return;
    lastGroup = "";
    set({
      project: onPage({ ...s.project, pages }, page),
      selected: page.root.id,
    });
  },
  change: (recipe, group = "") => {
    const s = get(),
      p = structuredClone(s.project);
    recipe(p);
    syncPage(p);
    if (JSON.stringify(p) === JSON.stringify(s.project)) return;
    const now = Date.now(),
      merge = !!group && lastGroup === group && now - lastTime < 800;
    lastGroup = group;
    lastTime = now;
    set({
      project: p,
      past: merge ? s.past : [...s.past.slice(-99), s.project],
      future: [],
      dirty: true,
      revision: s.revision + 1,
    });
  },
  insert: (key, target, mode) => {
    const s = get(),
      n = createComponent(key);
    const existing = new Set<string>(),
      renamed = new Map<string, string>();
    walk(s.project.root, (e) => {
      if (e.attrs.id) existing.add(e.attrs.id);
    });
    walk(n, (e) => {
      if (e.attrs.id) {
        const original = e.attrs.id;
        let next = original,
          index = 2;
        while (existing.has(next)) next = original + "-" + index++;
        existing.add(next);
        if (next !== original) {
          renamed.set(original, next);
          e.attrs.id = next;
        }
      }
    });
    walk(n, (e) => {
      if (e.attrs.href?.startsWith("#") && renamed.has(e.attrs.href.slice(1)))
        e.attrs.href = "#" + renamed.get(e.attrs.href.slice(1));
      for (const attr of ["for", "aria-controls"])
        if (renamed.has(e.attrs[attr]))
          e.attrs[attr] = renamed.get(e.attrs[attr])!;
    });
    let dest = target || s.selected;
    let position = mode;
    if (!position) {
      const selected = find(s.project.root, dest);
      position =
        selected &&
        [
          "body",
          "main",
          "div",
          "section",
          "header",
          "footer",
          "form",
          "nav",
        ].includes(selected.tag)
          ? "inside"
          : "after";
    }
    if (!find(s.project.root, dest)) {
      dest = s.project.root.id;
      position = "inside";
    }
    let ok = false;
    get().change((p) => {
      ok = place(p.root, n, dest, position!);
    });
    if (ok) set({ selected: n.id });
  },
  move: (id, target, mode) =>
    get().change((p) => {
      const n = find(p.root, id);
      if (n && n.id !== p.root.id) place(p.root, n, target, mode);
    }),
  remove: () => {
    const id = get().selected;
    let next = "";
    get().change((p) => {
      const parent = parentOf(p.root, id);
      if (parent) {
        parent.children = parent.children.filter((n) => n.id !== id);
        next = parent.id;
      }
    });
    if (next) set({ selected: next });
  },
  duplicate: () => {
    const s = get(),
      n = find(s.project.root, s.selected);
    if (!n || n.id === s.project.root.id) return;
    const copy = structuredClone(n),
      ids = new Map<string, string>();
    const renew = (v: WebNode) => {
      v.id = uid();
      if (v.attrs.id) {
        const next = v.attrs.id + "-" + v.id.slice(-6);
        ids.set(v.attrs.id, next);
        v.attrs.id = next;
      }
      v.children.forEach(renew);
    };
    renew(copy);
    const refs = (v: WebNode) => {
      for (const key of ["for", "aria-controls"])
        if (ids.has(v.attrs[key])) v.attrs[key] = ids.get(v.attrs[key])!;
      if (v.attrs.href?.startsWith("#") && ids.has(v.attrs.href.slice(1)))
        v.attrs.href = "#" + ids.get(v.attrs.href.slice(1));
      v.children.forEach(refs);
    };
    refs(copy);
    let ok = false;
    get().change((p) => {
      ok = place(p.root, copy, n.id, "after");
    });
    if (ok) set({ selected: copy.id });
  },
  undo: () => {
    const s = get();
    if (!s.past.length) return;
    lastGroup = "";
    set({
      project: s.past.at(-1)!,
      past: s.past.slice(0, -1),
      future: [s.project, ...s.future],
      dirty: true,
      revision: s.revision + 1,
    });
  },
  redo: () => {
    const s = get();
    if (!s.future.length) return;
    lastGroup = "";
    set({
      project: s.future[0],
      past: [...s.past, s.project],
      future: s.future.slice(1),
      dirty: true,
      revision: s.revision + 1,
    });
  },
  load: (input, path = "") => {
    const p = validateProject(input);
    lastGroup = "";
    set({
      project: p,
      selected: p.root.id,
      past: [],
      future: [],
      dirty: false,
      filePath: path,
      revision: get().revision + 1,
    });
  },
  applyAgent: (input, expectedRevision, expectedPage) => {
    const s = get();
    if (
      s.revision !== expectedRevision ||
      (s.project.pagePath || "index.html") !== expectedPage
    )
      throw new Error(
        "Das Projekt wurde inzwischen geändert. Bitte Codex erneut mit dem aktuellen Stand beauftragen.",
      );
    const project = validateProject(input);
    lastGroup = "";
    set({
      project,
      selected: find(project.root, s.selected) ? s.selected : project.root.id,
      past: [...s.past.slice(-99), s.project],
      future: [],
      dirty: true,
      revision: s.revision + 1,
    });
  },
  saved: (filePath, revision) =>
    set((s) => ({
      filePath,
      dirty: s.revision === revision ? false : s.dirty,
    })),
}));
