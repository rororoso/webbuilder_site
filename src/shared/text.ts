import type { WebNode } from "./model";

export const inlineTextTags = new Set([
  "#text", "#comment", "br", "wbr", "span", "a", "strong", "em", "b", "i",
  "u", "s", "small", "mark", "code", "cite", "q", "abbr", "time", "sup", "sub",
]);
const textContainers = new Set([
  ...inlineTextTags, "h1", "h2", "h3", "h4", "h5", "h6", "p", "div", "button",
  "label", "li", "dt", "dd", "td", "th", "caption", "figcaption", "summary",
  "address", "pre", "blockquote", "legend",
]);
export type TextContent = Pick<WebNode, "text" | "children">;

/** Only text and inline markup may be edited together, never a page layout. */
export function canEditText(n: WebNode): boolean {
  const inline = (child: WebNode): boolean =>
    inlineTextTags.has(child.tag) && child.children.every(inline);
  return (
    textContainers.has(n.tag) &&
    !["#text", "#comment", "br", "wbr"].includes(n.tag) &&
    n.children.every(inline)
  );
}

/** Independent text fields keep line breaks and styled descendants intact. */
export function textParts(n: WebNode): WebNode[] {
  const parts: WebNode[] = [];
  const visit = (child: WebNode) => {
    if (child.tag === "#comment") return;
    if (child.text || (!child.children.length && child.tag !== "br" && child.tag !== "wbr"))
      parts.push(child);
    child.children.forEach(visit);
  };
  if (canEditText(n)) visit(n);
  return parts;
}
