import { z } from "zod";

export type Device = "base" | "tablet" | "mobile";
export type Styles = Record<string, string>;
export interface WebNode {
  id: string;
  tag: string;
  name: string;
  text: string;
  attrs: Record<string, string>;
  styles: Record<Device, Styles>;
  hidden: Record<Device, boolean>;
  children: WebNode[];
  kind?: string;
}
export interface AssetFile {
  id: string;
  name: string;
  mime: string;
  data: string;
  path?: string;
  width?: number;
  height?: number;
}
export interface Asset extends AssetFile {
  variants?: AssetFile[];
}
/** All physical files, while the media collection keeps one entry per upload. */
export const assetFiles = (assets: Asset[]): AssetFile[] => assets.flatMap((a) => [a, ...(a.variants || [])]);
export interface PageSource {
  head: string;
  css: string;
  htmlAttrs: Record<string, string>;
}
export interface SitePage {
  path: string;
  title: string;
  language: string;
  root: WebNode;
  source?: PageSource;
}
export interface Project {
  version: 1;
  title: string;
  language: string;
  root: WebNode;
  assets: Asset[];
  navbarBreakpoint: number;
  pagePath?: string;
  source?: PageSource;
  pages?: SitePage[];
}
export function safeSitePath(value: string): boolean {
  return (
    !!value &&
    !value.startsWith("/") &&
    !value.includes("\\") &&
    !value.includes(":") &&
    !value.includes("\0") &&
    value.split("/").every((part) => !!part && part !== "." && part !== "..")
  );
}
export function pageList(p: Project): SitePage[] {
  const active = {
    path: p.pagePath || "index.html",
    title: p.title,
    language: p.language,
    root: p.root,
    source: p.source,
  };
  return p.pages?.length
    ? p.pages.map((page) => (page.path === active.path ? active : page))
    : [active];
}
export function syncPage(p: Project): void {
  if (p.pages) p.pages = pageList(p);
}
export function onPage(p: Project, page: SitePage): Project {
  return {
    ...p,
    pagePath: page.path,
    title: page.title,
    language: page.language,
    root: page.root,
    source: page.source,
  };
}
export function relativeSitePath(from: string, to: string): string {
  const base = from.split("/").slice(0, -1),
    target = to.split("/");
  while (base.length && target.length && base[0] === target[0]) {
    base.shift();
    target.shift();
  }
  return "../".repeat(base.length) + target.join("/");
}
export const assetPath = (a: Asset) =>
  a.path || "assets/" + a.id + "-" + a.name.replace(/[^a-zA-Z0-9._-]/g, "_");
export const tags = new Set([
  "body",
  "main",
  "header",
  "footer",
  "nav",
  "section",
  "article",
  "aside",
  "div",
  "span",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "img",
  "video",
  "source",
  "button",
  "a",
  "hr",
  "br",
  "form",
  "label",
  "input",
  "textarea",
  "select",
  "option",
  "ul",
  "ol",
  "li",
  "strong",
  "em",
  "small",
  "figure",
  "figcaption",
  "#text",
  "#comment",
  "b",
  "i",
  "u",
  "s",
  "mark",
  "code",
  "pre",
  "blockquote",
  "cite",
  "q",
  "abbr",
  "time",
  "address",
  "details",
  "summary",
  "dialog",
  "audio",
  "track",
  "picture",
  "canvas",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "caption",
  "colgroup",
  "col",
  "dl",
  "dt",
  "dd",
  "fieldset",
  "legend",
  "datalist",
  "optgroup",
  "progress",
  "meter",
  "sup",
  "sub",
  "wbr",
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "path",
  "g",
  "rect",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "line",
  "defs",
  "symbol",
  "use",
  "title",
  "desc",
  "clipPath",
  "mask",
  "linearGradient",
  "radialGradient",
  "stop",
  "pattern",
  "image",
  "text",
  "tspan",
  "filter",
  "feGaussianBlur",
  "feOffset",
  "feBlend",
  "feColorMatrix",
]);
export const attrAllowed = (key: string) =>
  /^[a-zA-Z_:][\w:.-]*$/.test(key) &&
  !/^on/i.test(key) &&
  !["srcdoc", "data-node-id", "contenteditable", "draggable"].includes(
    key.toLowerCase(),
  );
export function safeUrl(value: string): boolean {
  return (
    !/^\s*(javascript|vbscript|file):/i.test(value) &&
    !/^\s*data:(?!image\/(png|jpeg|gif|webp|svg\+xml);)/i.test(value)
  );
}
export function safeStyle(key: string, value: string): boolean {
  return (
    /^[-a-z]+$/.test(key) &&
    !/[{}<>]|@import|expression\s*\(|javascript\s*:|file\s*:/i.test(value)
  );
}
const styleSchema = z
  .record(z.string(), z.string())
  .refine(
    (s) => Object.entries(s).every(([k, v]) => safeStyle(k, v)),
    "Ungültige CSS-Werte",
  );
const nodeSchema: z.ZodType<WebNode> = z.lazy(() =>
  z.object({
    id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    tag: z.string().refine((t) => tags.has(t) || /^[a-z]+-[\w-]+$/.test(t)),
    name: z.string(),
    text: z.string(),
    attrs: z
      .record(z.string(), z.string())
      .refine((a) =>
        Object.entries(a).every(
          ([k, v]) =>
            attrAllowed(k) &&
            (!["src", "href", "action", "poster"].includes(k) || safeUrl(v)),
        ),
      ),
    styles: z.object({
      base: styleSchema,
      tablet: styleSchema,
      mobile: styleSchema,
    }),
    hidden: z.object({
      base: z.boolean(),
      tablet: z.boolean(),
      mobile: z.boolean(),
    }),
    children: z.array(nodeSchema),
    kind: z.string().optional(),
  }),
);
const pathSchema = z.string().refine(safeSitePath, "Ungültiger Website-Pfad");
const sourceSchema = z.object({
  head: z.string(),
  css: z.string(),
  htmlAttrs: z.record(z.string(), z.string()),
});
const pageSchema = z.object({
  path: pathSchema,
  title: z.string().max(500),
  language: z.string().regex(/^[a-zA-Z-]{2,20}$/),
  root: nodeSchema,
  source: sourceSchema.optional(),
});
const assetFileSchema = z.object({
  id: z.string().regex(/^[\w-]+$/),
  name: z.string(),
  mime: z
    .string()
    .regex(
      /^(image\/(png|jpeg|gif|webp|svg\+xml|avif|x-icon)|video\/(mp4|webm|ogg)|audio\/(mpeg|ogg|wav)|font\/(ttf|otf|woff|woff2)|text\/(css|javascript|plain)|application\/(json|pdf|octet-stream))$/,
    ),
  data: z.string().regex(/^[A-Za-z0-9+/=\r\n]*$/),
  path: pathSchema.optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
const projectSchema = z.object({
  version: z.literal(1),
  title: z.string().max(500),
  language: z.string().regex(/^[a-zA-Z-]{2,20}$/),
  root: nodeSchema,
  assets: z.array(assetFileSchema.extend({ variants: z.array(assetFileSchema).max(5).optional() })),
  navbarBreakpoint: z.number().int().min(320).max(2000),
  pagePath: pathSchema.optional(),
  source: sourceSchema.optional(),
  pages: z.array(pageSchema).optional(),
});
export function validateProject(input: unknown): Project {
  if (
    typeof input === "object" &&
    input &&
    "version" in input &&
    input.version !== 1
  )
    throw new Error(
      "Diese Projektversion wird nicht unterstützt. Erwartet wird Version 1.",
    );
  const result = projectSchema.safeParse(input);
  if (!result.success)
    throw new Error(
      "Ungültige Projektdatei: " +
        result.error.issues
          .slice(0, 3)
          .map((i) => i.path.join(".") + ": " + i.message)
          .join("; "),
    );
  const p = result.data as Project;
  const paths = new Set<string>();
  for (const page of pageList(p)) {
    if (paths.has(page.path)) throw new Error("Doppelter Seitenpfad.");
    paths.add(page.path);
    const ids = new Set<string>();
    walk(page.root, (n) => {
      if (ids.has(n.id)) throw new Error("Doppelte Element-ID");
      ids.add(n.id);
    });
    if (page.root.tag !== "body")
      throw new Error("Das Projekt benötigt ein body-Wurzelelement.");
  }
  if (p.pages && !p.pages.some((page) => page.path === p.pagePath))
    throw new Error("Die gewählte Projektseite fehlt.");
  const resourcePaths = new Set<string>();
  const assetIds = new Set<string>();
  for (const a of assetFiles(p.assets)) {
    if (assetIds.has(a.id)) throw new Error("Doppelte Medien-ID: " + a.id);
    assetIds.add(a.id);
    const file = assetPath(a);
    if (resourcePaths.has(file) || paths.has(file))
      throw new Error("Doppelter Ressourcenpfad: " + file);
    resourcePaths.add(file);
  }
  return p;
}
export const uid = () => "n" + crypto.randomUUID().replaceAll("-", "");
export function node(
  tag: string,
  name: string,
  text = "",
  base: Styles = {},
  children: WebNode[] = [],
  attrs: Record<string, string> = {},
): WebNode {
  return {
    id: uid(),
    tag,
    name,
    text,
    attrs,
    styles: { base, tablet: {}, mobile: {} },
    hidden: { base: false, tablet: false, mobile: false },
    children,
  };
}
export function walk(root: WebNode, fn: (n: WebNode) => void): void {
  fn(root);
  root.children.forEach((n) => walk(n, fn));
}
export function find(root: WebNode, id: string): WebNode | undefined {
  if (root.id === id) return root;
  for (const c of root.children) {
    const n = find(c, id);
    if (n) return n;
  }
}
export function parentOf(root: WebNode, id: string): WebNode | undefined {
  if (root.children.some((n) => n.id === id)) return root;
  for (const c of root.children) {
    const p = parentOf(c, id);
    if (p) return p;
  }
}
export const containers = new Set([
  "body",
  "main",
  "header",
  "footer",
  "nav",
  "section",
  "article",
  "aside",
  "div",
  "form",
  "label",
  "ul",
  "ol",
  "li",
  "figure",
]);
export function canInsert(parent: WebNode, child: WebNode): boolean {
  if (!containers.has(parent.tag)) return false;
  if (["ul", "ol"].includes(parent.tag)) return child.tag === "li";
  if (child.tag === "li") return ["ul", "ol"].includes(parent.tag);
  if (
    parent.tag === "form" &&
    (child.tag === "form" || containsTag(child, "form"))
  )
    return false;
  if (
    parent.tag === "label" &&
    (child.tag === "label" || containsTag(child, "label"))
  )
    return false;
  return !find(child, parent.id);
}
function containsTag(n: WebNode, tag: string): boolean {
  return n.children.some((c) => c.tag === tag || containsTag(c, tag));
}
export function canPlace(
  root: WebNode,
  child: WebNode,
  target: string,
  mode: "inside" | "before" | "after",
): boolean {
  const destination =
    mode === "inside" ? find(root, target) : parentOf(root, target);
  if (
    !destination ||
    !canInsert(destination, child) ||
    child.id === target ||
    find(child, target)
  )
    return false;
  let ancestor: WebNode | undefined = destination;
  while (ancestor) {
    if (
      (ancestor.tag === "form" &&
        (child.tag === "form" || containsTag(child, "form"))) ||
      (ancestor.tag === "label" &&
        (child.tag === "label" || containsTag(child, "label")))
    )
      return false;
    ancestor = parentOf(root, ancestor.id);
  }
  return true;
}
export function place(
  root: WebNode,
  child: WebNode,
  target: string,
  mode: "inside" | "before" | "after",
): boolean {
  if (!canPlace(root, child, target, mode)) return false;
  const destination = (
    mode === "inside" ? find(root, target) : parentOf(root, target)
  )!;
  const old = parentOf(root, child.id);
  if (old) old.children = old.children.filter((n) => n.id !== child.id);
  const idx =
    mode === "inside"
      ? destination.children.length
      : destination.children.findIndex((n) => n.id === target) +
        (mode === "after" ? 1 : 0);
  destination.children.splice(idx, 0, child);
  return true;
}
export function textOf(n: WebNode): string {
  return n.text + n.children.map(textOf).join("");
}
