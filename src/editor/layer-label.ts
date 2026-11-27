import type { WebNode } from "../shared/model";

const ignored = new Set(["script", "style", "template", "noscript", "#comment"]);
const blocks = new Set(["div", "p", "br", "li", "section", "article", "header", "footer", "nav", "main", "h1", "h2", "h3", "h4", "h5", "h6"]);
const names: Record<string, string> = {
  body: "Seite", div: "Bereich", section: "Abschnitt", article: "Artikel",
  main: "Hauptinhalt", header: "Kopfbereich", footer: "Fußbereich", nav: "Navigation",
  aside: "Seitenbereich", img: "Bild", video: "Video", audio: "Audio",
  ul: "Liste", ol: "Liste", li: "Listeneintrag", form: "Formular",
  input: "Eingabefeld", textarea: "Textfeld", select: "Auswahl", iframe: "Einbettung",
  script: "Skript", style: "Styles", br: "Zeilenumbruch", hr: "Trennlinie",
};
const normalize = (value: string) => value.replace(/\s+/g, " ").trim();

// Keep tree rendering bounded even for large imported pages and ignore code.
function content(node: WebNode, headingOnly = false): string {
  let visited = 0, result = "";
  const visit = (n: WebNode): void => {
    if (++visited > 150 || result.length > 160 || ignored.has(n.tag) ||
      n.attrs.hidden !== undefined || n.attrs["aria-hidden"] === "true") return;
    if (headingOnly) {
      if (/^h[1-6]$/.test(n.tag)) { result = content(n); return; }
      for (const child of n.children) {
        visit(child);
        if (result) break;
      }
      return;
    }
    if (blocks.has(n.tag)) result += " ";
    result += n.tag === "img" ? n.attrs.alt || "" : n.text;
    for (const child of n.children) visit(child);
    if (blocks.has(n.tag)) result += " ";
  };
  visit(node);
  return normalize(result);
}

export function layerLabel(node: WebNode): string {
  if (node.tag === "body") return "Seite";
  const fallback = normalize(node.name);
  const kind = names[node.tag] || node.tag;
  const shorten = (value: string) => value.length > 80 ? value.slice(0, 77).trimEnd() + "…" : value;
  if (ignored.has(node.tag)) return fallback && fallback !== node.tag ? fallback : kind;
  const caption = normalize(node.attrs["aria-label"] || node.attrs.alt || node.attrs.title ||
    (["button", "submit", "reset"].includes(node.attrs.type) ? node.attrs.value : "") ||
    node.attrs.placeholder || "");
  const isArea = ["div", "section", "article", "main", "header", "footer", "nav", "aside", "form", "ul", "ol"].includes(node.tag);
  const text = (isArea ? content(node, true) : "") || content(node) || caption;
  if (text) return shorten(isArea || ["img", "video", "audio", "input", "textarea", "select"].includes(node.tag) ? `${kind} · ${text}` : text);
  return shorten(caption || (fallback && fallback !== node.tag ? fallback : kind));
}
