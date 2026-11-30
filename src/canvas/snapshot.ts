import { assetFiles, assetPath, attrAllowed, safeUrl, tags, walk, type Project } from "../shared/model";
import { runtimeImages } from "../serialization/runtime-images";

export interface RuntimeSnapshot {
  path: string;
  body: string;
  htmlAttrs: Record<string, string>;
  styles: { css: string; from: string }[];
}
export interface RenderedSnapshot {
  body: string;
  htmlAttrs: Record<string, string>;
  css: string;
}

/** Runs only inside the isolated website frame, never in the editor document. */
function captureRuntime(token: string) {
  const originals = new Map<Element, { children: Node[]; text: string[] }>();
  document.querySelectorAll("[data-node-id]").forEach((el) => {
    originals.set(el, { children: [...el.childNodes], text: [...el.childNodes].map((n) => n.nodeType === Node.TEXT_NODE ? n.textContent || "" : "") });
  });
  let queued = false, last = "";
  const send = () => {
    queued = false;
    const body = document.body.cloneNode(true) as HTMLElement;
    const live = [document.body, ...document.body.querySelectorAll("*")];
    const copy = [body, ...body.querySelectorAll("*")];
    live.forEach((el, i) => {
      const clone = copy[i];
      const before = originals.get(el);
      if (before && (before.children.length !== el.childNodes.length || before.children.some((n, k) => n !== el.childNodes[k] || (n.nodeType === Node.TEXT_NODE && n.textContent !== before.text[k]))))
        clone.setAttribute("data-wwb-generated", "true");
      if (el instanceof HTMLCanvasElement) {
        try { (clone as HTMLElement).style.backgroundImage = 'url("' + el.toDataURL() + '")'; } catch { /* Tainted canvases cannot be copied. */ }
      }
      if (el instanceof HTMLInputElement) clone.setAttribute("value", el.value);
      if (el instanceof HTMLTextAreaElement) clone.textContent = el.value;
      if (el instanceof HTMLOptionElement) clone.toggleAttribute("selected", el.selected);
    });
    body.querySelectorAll("script").forEach((el) => el.remove());
    const snapshot: RuntimeSnapshot = {
      path: decodeURIComponent(location.pathname).replace(/^\//, ""),
      body: body.outerHTML,
      htmlAttrs: Object.fromEntries([...document.documentElement.attributes].map((a) => [a.name, a.value])),
      styles: [...document.styleSheets].flatMap((sheet) => {
        try { return [{ css: [...sheet.cssRules].map((rule) => rule.cssText).join("\n"), from: sheet.href || location.href }]; } catch { return []; }
      }),
    };
    const serialized = JSON.stringify(snapshot);
    if (serialized === last) return;
    last = serialized;
    parent.postMessage({ type: "wwb:snapshot", token, snapshot }, "*");
  };
  const schedule = () => { if (!queued) { queued = true; setTimeout(send, 100); } };
  window.addEventListener("load", async () => {
    await document.fonts.ready;
    new MutationObserver(schedule).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    schedule();
  });
  window.addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.token !== token || event.data?.type !== "wwb:snapshot-scroll") return;
    const top = event.data.top;
    if (typeof top === "number" && Number.isFinite(top)) { scrollTo({ top, behavior: "instant" }); schedule(); }
  });
}

export function runtimeSnapshotScript(token: string): string {
  return "(" + captureRuntime.toString() + ")(" + JSON.stringify(token) + ");";
}

/** Convert the rendered page into inert editor markup with portable resources. */
export function prepareSnapshot(snapshot: RuntimeSnapshot, project: Project): RenderedSnapshot {
  const ids = new Set<string>();
  walk(project.root, (n) => ids.add(n.id));
  const resources = new Map(assetFiles(project.assets).map((a) => [assetPath(a), `data:${a.mime};base64,${a.data}`]));
  const base = "https://wwb.local/" + snapshot.path;
  const resource = (value: string, from = base) => {
    if (/^(data:|blob:|#)/.test(value)) return value;
    try {
      const url = new URL(value, from);
      return resources.get(decodeURIComponent(url.pathname).replace(/^\//, "")) || "";
    } catch { return ""; }
  };
  const stylesheet = (value: string, from = base) => value.replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (_all, _quote: string, url: string) => 'url("' + resource(url, from) + '")');
  const srcset = (value: string) => {
    const candidates: string[] = [];
    let rest = value;
    while (rest.trim()) {
      rest = rest.replace(/^[\s,]+/, "");
      const match = /^([^\s]+)([\s\S]*)$/.exec(rest);
      if (!match) break;
      const url = match[1]; rest = match[2];
      let descriptor = "";
      if (!url.endsWith(",")) {
        const end = rest.indexOf(",");
        descriptor = (end < 0 ? rest : rest.slice(0, end)).trim();
        rest = end < 0 ? "" : rest.slice(end + 1);
      }
      candidates.push(resource(url.replace(/,+$/, "")) + (descriptor ? " " + descriptor : ""));
    }
    return candidates.join(", ");
  };
  const doc = new DOMParser().parseFromString(snapshot.body, "text/html");
  for (const image of doc.querySelectorAll("img")) {
    const raw = image.getAttribute("src") || "";
    let source = raw;
    try { if (!/^data:/.test(raw)) source = decodeURIComponent(new URL(raw, base).pathname).replace(/^\//, ""); } catch { /* Keep the original source. */ }
    image.setAttribute("data-wwb-original-src", source);
  }
  for (const image of runtimeImages(project)) {
    const anchor = doc.querySelector('[data-node-id="' + image.attrs["data-wwb-image-anchor"] + '"]');
    const candidates = [...(anchor?.querySelectorAll("img") || [])].filter((el) => el.getAttribute("data-wwb-original-src") === image.attrs["data-wwb-image-source"] || el.getAttribute("data-wwb-runtime-image") === image.id);
    const target = candidates[Number(image.attrs["data-wwb-image-index"])];
    if (target) { target.setAttribute("data-node-id", image.id); target.removeAttribute("data-wwb-generated"); }
  }
  for (const el of [doc.body, ...doc.body.querySelectorAll("*")]) {
    const tag = el.localName;
    if (["script", "iframe", "object", "embed", "link", "meta", "base"].includes(tag) || (!tags.has(tag) && !/^[a-z]+-[\w-]+$/.test(tag))) { el.remove(); continue; }
    for (const attr of [...el.attributes]) {
      if (attr.name === "data-node-id") {
        if (!ids.has(attr.value)) el.removeAttribute(attr.name);
      } else if (!attrAllowed(attr.name) || (["href", "src", "poster", "action", "xlink:href"].includes(attr.name) && !safeUrl(attr.value))) el.removeAttribute(attr.name);
      else if (["src", "poster"].includes(attr.name)) el.setAttribute(attr.name, resource(attr.value));
      else if (attr.name === "srcset") el.setAttribute(attr.name, srcset(attr.value));
      else if (attr.name === "style") el.setAttribute(attr.name, stylesheet(attr.value));
    }
    if (el.hasAttribute("data-node-id")) el.classList.add("ww-" + el.getAttribute("data-node-id"));
    if (tag === "style") el.textContent = stylesheet(el.textContent || "");
  }
  return {
    body: doc.body.outerHTML,
    htmlAttrs: Object.fromEntries(Object.entries(snapshot.htmlAttrs).filter(([key]) => attrAllowed(key))),
    css: snapshot.styles.map((sheet) => stylesheet(sheet.css, sheet.from)).join("\n"),
  };
}
