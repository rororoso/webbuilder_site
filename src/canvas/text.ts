import { find, node, type WebNode } from "../shared/model";
import { inlineTextTags, type TextContent } from "../shared/text";

/** Read text edits without importing editor attributes or arbitrary pasted HTML. */
export function readTextContent(element: HTMLElement, original: WebNode): TextContent {
  const used = new Set([original.id]);
  const read = (dom: Node): WebNode[] => {
    if (dom.nodeType === 3) return [node("#text", "Text", dom.textContent || "")];
    if (dom.nodeType === 8) return [node("#comment", "Kommentar", dom.textContent || "")];
    if (dom.nodeType !== 1) return [];
    const el = dom as HTMLElement, tag = el.localName;
    if (["script", "style", "iframe", "object"].includes(tag)) return [];
    const children = [...el.childNodes].flatMap(read);
    if (!inlineTextTags.has(tag))
      return ["div", "p"].includes(tag)
        ? [node("br", "Zeilenumbruch"), ...children]
        : children;
    const source = find(original, el.dataset.nodeId || "");
    const result = source && source.tag === tag && !used.has(source.id)
      ? structuredClone(source)
      : node(tag, tag);
    used.add(result.id);
    result.text = "";
    result.children = children;
    return [result];
  };
  return { text: "", children: [...element.childNodes].flatMap(read) };
}
