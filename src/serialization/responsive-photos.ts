import { assetPath, relativeSitePath, type Asset, type AssetFile, type Project } from "../shared/model";

interface PhotoRule { src: string; jpeg: string; sources: { mime: string; srcset: string }[] }
export function photoCandidates(asset: Asset): AssetFile[] {
  return [asset, ...(asset.variants || [])].filter((a) => !!a.width && !!a.height);
}
export function photoSrcset(files: AssetFile[], mime: string, url: (a: AssetFile) => string): string {
  const widths = new Map<number, AssetFile>();
  for (const file of files) if (file.mime === mime && file.width && !widths.has(file.width)) widths.set(file.width, file);
  return [...widths.values()].sort((a, b) => a.width! - b.width!).map((a) => `${url(a)} ${a.width}w`).join(", ");
}
/** Enhance images created by imported event scripts or runtime replacements. */
function decoratePhotos(rules: PhotoRule[]) {
  const lookup = new Map(rules.map((rule) => [new URL(rule.src, document.baseURI).href, rule]));
  const done = new WeakMap<HTMLImageElement, string>();
  let scheduled = false;
  const apply = () => {
    scheduled = false;
    for (const image of document.querySelectorAll<HTMLImageElement>("img[src]")) {
      const src = image.getAttribute("src")!;
      if (done.get(image) === src) continue;
      let rule: PhotoRule | undefined;
      try { rule = lookup.get(new URL(src, document.baseURI).href); } catch { continue; }
      if (!rule) {
        if (done.has(image)) {
          done.delete(image); image.removeAttribute("srcset"); image.removeAttribute("sizes");
          image.parentElement?.querySelectorAll(":scope > source[data-wwb-photo]").forEach((source) => source.remove());
        }
        continue;
      }
      done.set(image, src);
      let picture = image.parentElement;
      if (picture?.tagName !== "PICTURE") {
        picture = document.createElement("picture");
        picture.style.display = "contents";
        image.before(picture); picture.append(image);
      }
      picture.querySelectorAll(":scope > source").forEach((source) => source.remove());
      for (const candidate of rule.sources) {
        const source = document.createElement("source");
        source.type = candidate.mime; source.srcset = candidate.srcset; source.dataset.wwbPhoto = "true";
        source.sizes = image.sizes || "100vw"; picture.insertBefore(source, image);
      }
      image.srcset = rule.jpeg;
      if (!image.sizes) image.sizes = "100vw";
    }
  };
  const observer = new MutationObserver(() => { if (!scheduled) { scheduled = true; queueMicrotask(apply); } });
  const start = () => { observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] }); apply(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true }); else start();
}
export function responsivePhotoScript(p: Project): string {
  const rules = p.assets.filter((a) => a.variants?.length).map((asset): PhotoRule => {
    const url = (a: AssetFile) => relativeSitePath(p.pagePath || "index.html", assetPath(a));
    const files = photoCandidates(asset);
    return { src: url(asset), jpeg: photoSrcset(files, "image/jpeg", url),
      sources: ["image/avif", "image/webp"].map((mime) => ({ mime, srcset: photoSrcset(files, mime, url) })).filter((s) => !!s.srcset) };
  });
  return rules.length ? "(" + decoratePhotos.toString() + ")(" + JSON.stringify(rules).replace(/</g, "\\u003c") + ");" : "";
}
