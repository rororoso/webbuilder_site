import {
  type Project,
  type WebNode,
  type Styles,
  walk,
  assetPath,
  assetFiles,
  relativeSitePath,
  pageList,
  onPage,
} from "../shared/model";
import { photoCandidates, photoSrcset, responsivePhotoScript } from "./responsive-photos";
import { runtimeImages, runtimeImageScript } from "./runtime-images";
export const escapeHtml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const voids = new Set([
  "img",
  "input",
  "hr",
  "br",
  "source",
  "track",
  "col",
  "wbr",
]);
export function assetUrl(p: Project, value: string, exported = false): string {
  return value.replace(/asset:([\w-]+)/g, (_all, id: string) => {
    const a = assetFiles(p.assets).find((a) => a.id === id);
    return a
      ? exported
        ? relativeSitePath(p.pagePath || "index.html", assetPath(a))
        : `data:${a.mime};base64,${a.data}`
      : "";
  });
}
export function assetName(a: { id: string; name: string }): string {
  return a.id + "-" + a.name.replace(/[^a-zA-Z0-9._-]/g, "_");
}
export function htmlNode(
  n: WebNode,
  p: Project,
  editor = false,
  exported = false,
  depth = 1,
  parentTag = "",
): string {
  if (n.kind === "runtime-image") return "";
  if (n.tag === "#text") return escapeHtml(n.text);
  if (n.tag === "#comment")
    return "<!--" + n.text.replaceAll("-->", "-- >") + "-->";
  const needsClass =
    !p.source ||
    !!n.kind ||
    Object.values(n.styles).some((s) => Object.keys(s).length) ||
    Object.values(n.hidden).some(Boolean);
  const attrs: Record<string, string> = {
    ...n.attrs,
    class: [
      n.attrs.class,
      needsClass ? "ww-" + n.id : "",
      n.kind ? "ww-" + n.kind : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
  if (!attrs.class) delete attrs.class;
  if (runtimeImages(p).some((image) => image.attrs["data-wwb-image-anchor"] === n.id)) attrs["data-wwb-image-anchor"] = n.id;
  if (editor) Object.assign(attrs, { "data-node-id": n.id });
  const photo = n.tag === "img" && !n.attrs.srcset
    ? p.assets.find((a) => a.variants?.length && (n.attrs.src === "asset:" + a.id || n.attrs.src === assetPath(a))) : undefined;
  let sources = "";
  if (photo) {
    const files = photoCandidates(photo);
    const url = (a: (typeof files)[number]) => assetUrl(p, "asset:" + a.id, exported);
    attrs.srcset = photoSrcset(files, "image/jpeg", (a) => "asset:" + a.id);
    attrs.sizes ||= "100vw";
    sources = ["image/avif", "image/webp"].map((mime) => {
      const set = photoSrcset(files, mime, url);
      return set ? '<source type="' + mime + '" srcset="' + escapeHtml(set) + '" sizes="' + escapeHtml(attrs.sizes) + '">' : "";
    }).join("");
  }
  const booleanAttrs = new Set([
    "controls",
    "autoplay",
    "loop",
    "muted",
    "required",
    "checked",
    "disabled",
    "open",
    "defer",
    "async",
    "multiple",
    "readonly",
    "selected",
    "hidden",
    "novalidate",
    "formnovalidate",
    "reversed",
  ]);
  const att = Object.entries(attrs)
    .map(([k, v]) =>
      booleanAttrs.has(k)
        ? " " + k
        : " " + k + '="' + escapeHtml(assetUrl(p, v, exported)) + '"',
    )
    .join("");
  const open = "<" + n.tag + att + ">";
  if (voids.has(n.tag)) return sources ? (parentTag === "picture" ? sources + open : '<picture style="display:contents">' + sources + open + "</picture>") : open;
  if (["script", "style"].includes(n.tag))
    return open + n.text + "</" + n.tag + ">";
  const block =
    !p.source &&
    [
      "body",
      "main",
      "section",
      "div",
      "nav",
      "header",
      "footer",
      "form",
      "article",
    ].includes(n.tag);
  const inner =
    escapeHtml(n.text) +
    n.children
      .map((c) => htmlNode(c, p, editor, exported, depth + 1, n.tag))
      .join(block ? "\n" + "  ".repeat(depth) : "");
  return (
    open +
    (block && inner ? "\n" + "  ".repeat(depth) : "") +
    inner +
    (block && inner ? "\n" + "  ".repeat(Math.max(0, depth - 1)) : "") +
    "</" +
    n.tag +
    ">"
  );
}
const decl = (s: Styles, p: Project, exported: boolean) =>
  Object.entries(s)
    .map(
      ([k, v]) =>
        `  ${k}: ${assetUrl(p, v, exported)}${p.source && !/!important\s*$/i.test(v) ? " !important" : ""};`,
    )
    .join("\n");
export function css(
  p: Project,
  exported = false,
  onlyOverrides = false,
): string {
  let out = p.source
    ? onlyOverrides
      ? ""
      : assetUrl(p, p.source.css, exported) + "\n"
    : "* { box-sizing: border-box; }\nhtml { scroll-behavior: smooth; }\nbody { margin: 0; }\nimg, video { max-width: 100%; }\nbutton, input, textarea, select { font: inherit; }\na { color: inherit; }\n";
  const tablet: string[] = [],
    mobile: string[] = [],
    desktop: string[] = [];
  let navbar = false,
    button = false;
  walk(p.root, (n) => {
    if (n.tag === "#text") return;
    if (n.kind === "navbar") navbar = true;
    if (n.kind === "button") button = true;
    const selector = ".ww-" + n.id + (n.kind === "runtime-image" ? ".ww-" + n.id : "");
    if (Object.keys(n.styles.base).length)
      out += `${selector} {\n${decl(n.styles.base, p, exported)}\n}\n`;
    if (Object.keys(n.styles.tablet).length)
      tablet.push(`${selector} {\n${decl(n.styles.tablet, p, exported)}\n}`);
    if (Object.keys(n.styles.mobile).length)
      mobile.push(`${selector} {\n${decl(n.styles.mobile, p, exported)}\n}`);
    if (n.hidden.base)
      desktop.push(`${selector} { display: none !important; }`);
    if (n.hidden.tablet)
      tablet.push(`${selector} { display: none !important; }`);
    if (n.hidden.mobile)
      mobile.push(`${selector} { display: none !important; }`);
  });
  if (button)
    out +=
      ".ww-button { transition: filter .15s, transform .15s; }\n.ww-button:hover { filter: brightness(.9); transform: translateY(-1px); }\n";
  if (navbar)
    out += `.ww-navtoggle { display: none; cursor: pointer; }\n@media (max-width: ${p.navbarBreakpoint}px) {\n.ww-navtoggle { display: block; }\n.ww-navbar .ww-navlinks { display: none; position: absolute; left: 0; right: 0; top: 100%; padding: 24px; background: #fff; z-index: 10; flex-direction: column; box-shadow: 0 8px 16px #0001; }\n.ww-navbar .ww-navlinks.is-open { display: flex; }\n}\n`;
  if (desktop.length)
    out += "@media (min-width: 1024px) {\n" + desktop.join("\n") + "\n}\n";
  if (tablet.length)
    out +=
      "@media (min-width: 768px) and (max-width: 1023px) {\n" +
      tablet.join("\n") +
      "\n}\n";
  if (mobile.length)
    out += "@media (max-width: 767px) {\n" + mobile.join("\n") + "\n}\n";
  return out;
}
export const runtime = `document.addEventListener('click',function(e){var b=e.target.closest('.ww-navtoggle');if(!b)return;var nav=b.closest('.ww-navbar');var links=nav&&nav.querySelector('.ww-navlinks');if(!links)return;var open=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',String(open));b.setAttribute('aria-label',open?'Menü schließen':'Menü öffnen');links.classList.toggle('is-open',open);});document.addEventListener('keydown',function(e){if(e.key!=='Escape')return;document.querySelectorAll('.ww-navtoggle').forEach(function(b){b.setAttribute('aria-expanded','false');b.closest('.ww-navbar')?.querySelector('.ww-navlinks')?.classList.remove('is-open');});});`;
export function exportFiles(p: Project, editorMarkers = false): Record<string, string> {
  if (p.source || p.pages?.length) {
    const pages = pageList(p),
      files: Record<string, string> = {},
      occupied = new Set([
        ...assetFiles(p.assets).map(assetPath),
        ...pages.map((page) => page.path),
      ]);
    let styleFile = "custom.css",
      index = 2;
    while (occupied.has(styleFile)) styleFile = "custom-" + index++ + ".css";
    const styles = pages
      .map((page) => css(onPage(p, page), true, true))
      .join("\n")
      .trim();
    let generatedNav = false;
    for (const page of pages) {
      const current = onPage(p, page);
      validateHtmlIds(current);
      let nav = false;
      walk(page.root, (n) => {
        if (n.kind === "navbar") nav = true;
      });
      generatedNav ||= nav;
      let head =
        page.source?.head ||
        '<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
      const title = "<title>" + escapeHtml(page.title) + "</title>";
      head = /<title[\s>]/i.test(head)
        ? head.replace(/<title[^>]*>[\s\S]*?<\/title>/i, () => title)
        : head + title;
      if (styles)
        head +=
          '\n<link rel="stylesheet" href="' +
          relativeSitePath(page.path, styleFile) +
          '">';
      if (nav)
        head +=
          '\n<script src="' +
          relativeSitePath(page.path, "wwb-navigation.js") +
          '" defer></script>';
      const imageScript = runtimeImageScript(current) + responsivePhotoScript(current);
      if (imageScript) head += "\n<script>" + imageScript + "</script>";
      const attrs = { ...page.source?.htmlAttrs, lang: page.language };
      files[page.path] =
        "<!DOCTYPE html>\n<html" +
        Object.entries(attrs)
          .map(([k, v]) => " " + k + '="' + escapeHtml(v) + '"')
          .join("") +
        "><head>" +
        head +
        "</head>" +
        htmlNode(page.root, current, editorMarkers, true) +
        "</html>\n";
    }
    if (styles) files[styleFile] = styles + "\n";
    if (generatedNav) files["wwb-navigation.js"] = runtime;
    return files;
  }
  let nav = false;
  validateHtmlIds(p);
  walk(p.root, (n) => {
    if (n.kind === "navbar") nav = true;
  });
  const body = htmlNode(p.root, p, false, true);
  return {
    "index.html": `<!DOCTYPE html>\n<html lang="${escapeHtml(p.language)}">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${escapeHtml(p.title)}</title>\n  <link rel="stylesheet" href="style.css">\n${nav ? '  <script src="script.js" defer></script>\n' : ""}${responsivePhotoScript(p) ? "<script>" + responsivePhotoScript(p) + "</script>" : ""}</head>\n${body}\n</html>\n`,
    "style.css": css(p, true),
    ...(nav ? { "script.js": runtime } : {}),
  };
}
function validateHtmlIds(p: Project): void {
  const htmlIds = new Set<string>();
  walk(p.root, (n) => {
    if (n.attrs.id) {
      if (/\s/.test(n.attrs.id) || htmlIds.has(n.attrs.id))
        throw new Error(
          "HTML-IDs müssen eindeutig sein und dürfen keine Leerzeichen enthalten: " +
            n.attrs.id,
        );
      htmlIds.add(n.attrs.id);
    }
  });
}
