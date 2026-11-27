import { parse, serialize, type DefaultTreeAdapterMap } from "parse5";
import postcss from "postcss";
import valueParser from "postcss-value-parser";
import {
  node,
  tags,
  attrAllowed,
  safeUrl,
  relativeSitePath,
  type Project,
  type WebNode,
  type Asset,
} from "../shared/model";
type HtmlNode = DefaultTreeAdapterMap["node"];
export interface ImportResult {
  project: Project;
  warnings: string[];
}
export interface ImportIO {
  text: (relative: string) => Promise<string>;
  asset: (relative: string) => Promise<Asset>;
  localizeStylesheet?: (url: string) => Promise<string | null>;
}
export function resolveSiteReference(
  from: string,
  reference: string,
): string | null {
  if (!reference || /^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(reference)) return null;
  const path = decodeURIComponent(reference.split(/[?#]/)[0]).replaceAll(
    "\\",
    "/",
  );
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length)
        throw new Error(
          "Ressource liegt außerhalb des Website-Ordners: " + reference,
        );
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}
export async function importHtml(
  html: string,
  io: ImportIO,
  pagePath = "index.html",
): Promise<ImportResult> {
  const warnings = new Set<string>(),
    assets: Asset[] = [],
    cache = new Map<string, string>();
  const doc = parse(html),
    htmlElement = doc.childNodes.find(
      (n) => "tagName" in n && n.tagName === "html",
    ) as DefaultTreeAdapterMap["element"];
  const head = htmlElement.childNodes.find(
    (n) => n.nodeName === "head",
  ) as DefaultTreeAdapterMap["element"];
  const body = htmlElement.childNodes.find(
    (n) => n.nodeName === "body",
  ) as DefaultTreeAdapterMap["element"];
  const titleNode = head.childNodes.find((n) => n.nodeName === "title") as
    DefaultTreeAdapterMap["element"] | undefined;
  const title =
    titleNode?.childNodes.map((n) => ("value" in n ? n.value : "")).join("") ||
    "Importierte Website";
  const htmlAttrs = Object.fromEntries(
    htmlElement.attrs
      .filter((a) => attrAllowed(a.name))
      .map((a) => [a.name, a.value]),
  );
  const language = /^[a-zA-Z-]{2,20}$/.test(htmlAttrs.lang || "")
    ? htmlAttrs.lang
    : "de";
  const load = async (reference: string, from = pagePath) => {
    if (
      reference.startsWith("data:") ||
      reference.startsWith("asset:") ||
      reference.startsWith("#")
    )
      return reference;
    let path: string | null;
    try {
      path = resolveSiteReference(from, reference);
    } catch (error) {
      warnings.add(String(error));
      return reference;
    }
    if (!path) {
      warnings.add(
        "Externe Ressource bleibt extern und ist offline nicht verfügbar: " +
          reference,
      );
      return reference;
    }
    if (cache.has(path)) return cache.get(path)!;
    try {
      const a = await io.asset(path);
      assets.push({ ...a, path: a.path || path });
      const ref = "asset:" + a.id;
      cache.set(path, ref);
      return ref;
    } catch (error) {
      warnings.add(
        "Ressource konnte nicht geladen werden: " +
          path +
          " (" +
          (error instanceof Error ? error.message : String(error)) +
          ")",
      );
      return reference;
    }
  };
  async function rewriteCss(
    css: string,
    from: string,
    seen = new Set<string>(),
  ): Promise<string> {
    try {
      const sheet = postcss.parse(css);
      const declarations: postcss.Declaration[] = [];
      sheet.walkDecls((d) => {
        declarations.push(d);
      });
      for (const d of declarations) {
        const parsed = valueParser(d.value),
          urls: valueParser.FunctionNode[] = [];
        parsed.walk((n) => {
          if (n.type === "function" && n.value.toLowerCase() === "url")
            urls.push(n);
        });
        for (const u of urls) {
          const raw = valueParser
            .stringify(u.nodes)
            .trim()
            .replace(/^(['"])(.*)\1$/s, "$2");
          const ref = await load(raw, from);
          u.nodes = [
            {
              type: "string",
              quote: '"',
              value: ref,
              sourceIndex: 0,
              sourceEndIndex: ref.length,
            },
          ];
        }
        d.value = parsed.toString();
      }
      const imports: postcss.AtRule[] = [];
      sheet.walkAtRules("import", (r) => {
        imports.push(r);
      });
      for (const rule of imports) {
        const parsed = valueParser(rule.params),
          first = parsed.nodes[0];
        const ref =
          first?.type === "string"
            ? first.value
            : first?.type === "function"
              ? valueParser
                  .stringify(first.nodes)
                  .replace(/^(['"])(.*)\1$/s, "$2")
              : "";
        const path = resolveSiteReference(from, ref);
        if (!path || seen.has(path)) {
          warnings.add(
            "CSS-Import konnte nicht eingebettet werden: " + rule.params,
          );
          continue;
        }
        try {
          const next = new Set(seen);
          next.add(path);
          const text = await rewriteCss(await io.text(path), path, next),
            conditions = valueParser.stringify(parsed.nodes.slice(1)).trim();
          const replacement = conditions
            ? postcss.parse("@media " + conditions + "{" + text + "}")
            : postcss.parse(text);
          rule.replaceWith(...replacement.nodes);
        } catch {
          warnings.add("Stylesheet konnte nicht geladen werden: " + path);
        }
      }
      return sheet.toString();
    } catch {
      warnings.add(
        "Stylesheet konnte nicht vollständig gelesen werden: " + from,
      );
      return css;
    }
  }
  const styles: string[] = [];
  for (const item of head.childNodes) {
    if (!("tagName" in item)) continue;
    const attrs = Object.fromEntries(item.attrs.map((a) => [a.name, a.value]));
    if (
      item.tagName === "link" &&
      attrs.rel?.split(/\s+/).includes("stylesheet")
    ) {
      let path = resolveSiteReference(pagePath, attrs.href || "");
      if (!path && io.localizeStylesheet) {
        try {
          path = await io.localizeStylesheet(attrs.href || "");
          if (path) {
            item.attrs.find((a) => a.name === "href")!.value = relativeSitePath(
              pagePath,
              path,
            );
            item.attrs = item.attrs.filter((a) => a.name !== "integrity");
          }
        } catch (error) {
          warnings.add(
            "Externes Stylesheet konnte nicht lokal übernommen werden: " +
              attrs.href +
              " (" +
              (error instanceof Error ? error.message : String(error)) +
              ")",
          );
          continue;
        }
      }
      if (!path) {
        warnings.add("Externes Stylesheet bleibt extern: " + attrs.href);
        continue;
      }
      try {
        styles.push(
          await rewriteCss(await io.text(path), path, new Set([path])),
        );
      } catch {
        warnings.add("Stylesheet konnte nicht geladen werden: " + path);
      }
    } else if (item.tagName === "style")
      styles.push(
        await rewriteCss(
          item.childNodes.map((n) => ("value" in n ? n.value : "")).join(""),
          pagePath,
        ),
      );
  }
  async function convert(h: HtmlNode): Promise<WebNode | null> {
    if (h.nodeName === "#text" && "value" in h)
      return node("#text", "Text", h.value);
    if (h.nodeName === "#comment" && "data" in h)
      return node("#comment", "Kommentar", h.data);
    if (!("tagName" in h)) return null;
    if (!tags.has(h.tagName) && !/^[a-z]+-[\w-]+$/.test(h.tagName)) {
      warnings.add("Nicht unterstütztes eingebettetes Element: " + h.tagName);
      return null;
    }
    const attrs: Record<string, string> = {};
    for (const a of h.attrs) {
      const key = a.prefix ? a.prefix + ":" + a.name : a.name;
      if (!attrAllowed(key)) {
        warnings.add(
          "Aktives oder reserviertes Attribut nicht übernommen: " + key,
        );
        continue;
      }
      if (
        ["href", "src", "poster", "xlink:href", "action"].includes(key) &&
        !safeUrl(a.value)
      ) {
        warnings.add("Nicht erlaubte URL entfernt: " + key);
        continue;
      }
      if (key === "srcset" && ["img", "source"].includes(h.tagName)) {
        // A data URL may contain commas. Only trailing commas and descriptor
        // separators terminate a candidate (HTML's srcset tokenization).
        const candidates: string[] = [];
        let rest = a.value;
        while (rest.trim()) {
          rest = rest.replace(/^[\s,]+/, "");
          const match = /^([^\s]+)([\s\S]*)$/.exec(rest);
          if (!match) break;
          const url = match[1];
          rest = match[2];
          let descriptor = "";
          if (!url.endsWith(",")) {
            const end = rest.indexOf(",");
            descriptor = (end < 0 ? rest : rest.slice(0, end)).trim();
            rest = end < 0 ? "" : rest.slice(end + 1);
          }
          const ref = await load(url.replace(/,+$/, ""));
          candidates.push(ref + (descriptor ? " " + descriptor : ""));
        }
        attrs[key] = candidates.join(", ");
      } else if (["src", "poster"].includes(key) && !["script"].includes(h.tagName))
        attrs[key] = await load(a.value);
      else if (key === "style")
        attrs[key] = await rewriteCss("x{" + a.value + "}", pagePath).then(
          (css) => css.slice(css.indexOf("{") + 1, css.lastIndexOf("}")),
        );
      else attrs[key] = a.value;
    }
    const n = node(
      h.tagName,
      attrs.id || attrs["aria-label"] || h.tagName,
      "",
      {},
      [],
      attrs,
    );
    if (h.tagName === "script" || h.tagName === "style") {
      n.text = h.childNodes.map((c) => ("value" in c ? c.value : "")).join("");
      return n;
    }
    const children =
      h.tagName === "template" && "content" in h
        ? h.content.childNodes
        : h.childNodes;
    for (const child of children) {
      const value = await convert(child);
      if (value) n.children.push(value);
    }
    return n;
  }
  const root = (await convert(body))!;
  return {
    project: {
      version: 1,
      title,
      language,
      root,
      assets,
      navbarBreakpoint: 767,
      pagePath,
      source: { head: serialize(head), css: styles.join("\n"), htmlAttrs },
    },
    warnings: [...warnings],
  };
}
