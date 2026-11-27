import { assetPath, find, node, type Project, type WebNode } from "../shared/model";

export interface RuntimeImageRef {
  anchor: string; source: string; occurrence: number; alt: string; preview: string; page: string;
}
export const runtimeImages = (p: Project) => p.root.children.filter((n) => n.kind === "runtime-image");
export function runtimeImageId(ref: RuntimeImageRef): string {
  let hash = 2166136261;
  for (const char of ref.page + "|" + ref.source) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return "nri_" + ref.anchor + "_" + (hash >>> 0).toString(36) + "_" + ref.occurrence;
}
export function runtimeImageNode(p: Project, ref: RuntimeImageRef): WebNode {
  const id = runtimeImageId(ref), existing = find(p.root, id);
  if (existing) return existing;
  if (!find(p.root, ref.anchor) || (p.pagePath || "index.html") !== ref.page) throw new Error("Bitte das Bild auf der aktuellen Seite erneut auswählen.");
  const asset = p.assets.find((a) => assetPath(a) === ref.source);
  const image = node("img", ref.alt || asset?.name || "Bild", "", {}, [], {
    src: asset ? "asset:" + asset.id : ref.preview,
    alt: ref.alt,
    "data-wwb-image-anchor": ref.anchor,
    "data-wwb-image-source": ref.source,
    "data-wwb-image-index": String(ref.occurrence),
    "data-wwb-image-page": ref.page,
    "data-wwb-image-alt": ref.alt,
  });
  image.id = id;
  image.kind = "runtime-image";
  return image;
}
export function ensureRuntimeImage(p: Project, ref: RuntimeImageRef): WebNode {
  const image = runtimeImageNode(p, ref);
  if (!find(p.root, image.id)) p.root.children.push(image);
  return image;
}

interface ImageRule { id: string; anchor: string; source: string; occurrence: number; src?: string; alt?: string }
/** Runs in the website. Applies persisted changes after dynamic content appears. */
function decorateImages(rules: ImageRule[], page: string) {
  const root = new URL("../".repeat(page.split("/").length - 1) || "./", document.baseURI).pathname;
  const path = (src: string) => {
    if (src.startsWith("data:")) return src;
    try {
      const value = new URL(src, document.baseURI).pathname;
      return decodeURIComponent(value.startsWith(root) ? value.slice(root.length) : value.replace(/^\//, ""));
    } catch { return src; }
  };
  let scheduled = false;
  const apply = () => {
    scheduled = false;
    for (const rule of rules) {
      const anchor = document.querySelector('[data-wwb-image-anchor="' + rule.anchor + '"]');
      if (!anchor) continue;
      const candidates = [...anchor.querySelectorAll<HTMLImageElement>("img")].filter((img) => path(img.getAttribute("src") || "") === rule.source || img.dataset.wwbRuntimeSource === rule.source);
      const image = candidates[rule.occurrence];
      if (!image) continue;
      if (!image.classList.contains("ww-" + rule.id)) image.classList.add("ww-" + rule.id);
      if (image.dataset.wwbRuntimeImage !== rule.id) image.dataset.wwbRuntimeImage = rule.id;
      if (image.dataset.wwbRuntimeSource !== rule.source) image.dataset.wwbRuntimeSource = rule.source;
      if (rule.src && image.getAttribute("src") !== rule.src) {
        image.setAttribute("src", rule.src);
        image.removeAttribute("srcset"); image.removeAttribute("sizes");
        if (image.parentElement?.tagName === "PICTURE") image.parentElement.querySelectorAll("source").forEach((el) => el.remove());
      }
      if (rule.alt !== undefined && image.alt !== rule.alt) image.alt = rule.alt;
    }
  };
  const observer = new MutationObserver(() => { if (!scheduled) { scheduled = true; queueMicrotask(apply); } });
  const start = () => { observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "srcset", "class", "alt"] }); apply(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true }); else start();
}

export function runtimeImageScript(p: Project): string {
  const rules = runtimeImages(p).map((image): ImageRule => {
    const asset = p.assets.find((a) => image.attrs.src === "asset:" + a.id);
    return {
      id: image.id, anchor: image.attrs["data-wwb-image-anchor"], source: image.attrs["data-wwb-image-source"], occurrence: Number(image.attrs["data-wwb-image-index"]),
      ...(image.attrs["data-wwb-image-replaced"] ? { src: asset ? "/" + assetPath(asset) : image.attrs.src } : {}),
      ...(image.attrs.alt !== image.attrs["data-wwb-image-alt"] ? { alt: image.attrs.alt } : {}),
    };
  });
  // Root-relative asset URLs must remain portable when opened from file://.
  for (const rule of rules) if (rule.src?.startsWith("/")) {
    const from = (p.pagePath || "index.html").split("/").slice(0, -1);
    rule.src = "../".repeat(from.length) + rule.src.slice(1);
  }
  return rules.length ? "(" + decorateImages.toString() + ")(" + JSON.stringify(rules).replace(/</g, "\\u003c") + "," + JSON.stringify(p.pagePath || "index.html").replace(/</g, "\\u003c") + ");" : "";
}
