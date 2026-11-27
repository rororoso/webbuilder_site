import { createComponent } from "../components/catalog";
import { find, parentOf, place, type Asset, type Device, type Project } from "../shared/model";
import { replaceMediaSource } from "../serialization/resources";

export type MediaAction = "insert" | "replace" | "background";

export function cropImage(project: Project, selected: string, device: Device, crop: { ratio: string; x: number; y: number }): void {
  const image = find(project.root, selected);
  if (image?.tag !== "img") throw new Error("Bitte ein Bild auf der Seite auswählen.");
  const styles = image.styles[device];
  const values = {
    height: "auto", "min-height": "0", "max-height": "none",
    "aspect-ratio": crop.ratio, "object-fit": crop.ratio === "auto" ? "contain" : "cover",
    "object-position": `${crop.x}% ${crop.y}%`,
  };
  for (const [property, value] of Object.entries(values)) {
    const previous = styles[property] ?? image.styles.base[property] ?? "";
    styles[property] = value + (previous.endsWith("!important") ? " !important" : "");
  }
}

export function acceptsMedia(project: Project, selected: string, mime: string): boolean {
  const target = find(project.root, selected);
  if (!target) return false;
  if (target.tag === "source")
    return mime.startsWith(parentOf(project.root, selected)?.tag === "picture" ? "image/" : "video/");
  return (target.tag === "img" && mime.startsWith("image/")) ||
    (target.tag === "video" && mime.startsWith("video/"));
}

/** Apply to a store change recipe so upload and placement form one undo step. */
export function applyMedia(project: Project, selected: string, device: Device, assets: Asset[], action: MediaAction): string {
  const target = find(project.root, selected);
  if (!target) throw new Error("Bitte zuerst ein Element auf der Seite auswählen.");
  if (!assets.length) return selected;
  if (assets.some((a) => !/^(image|video)\//.test(a.mime)))
    throw new Error("Bitte eine Bild- oder Videodatei wählen.");
  if (action !== "insert" && assets.length !== 1)
    throw new Error("Bitte genau eine Datei auswählen. Für mehrere Dateien „Neu einfügen“ verwenden.");
  if (action === "replace" && !acceptsMedia(project, selected, assets[0].mime))
    throw new Error("Bitte ein passendes Bild oder Video auf der Seite auswählen oder „Neu einfügen“ verwenden.");
  if (action === "background" && !assets[0].mime.startsWith("image/"))
    throw new Error("Für einen Hintergrund bitte eine Bilddatei wählen.");
  if (action === "background") {
    Object.assign(target.styles[device], {
      "background-image": `url("asset:${assets[0].id}")`,
      "background-size": "cover",
      "background-position": "center",
      "background-repeat": "no-repeat",
    });
    return selected;
  }
  if (action === "replace") {
    replaceMediaSource(project, selected, "asset:" + assets[0].id);
    return selected;
  }
  let anchor = target;
  for (const asset of assets) {
    const media = createComponent(asset.mime.startsWith("image/") ? "img" : "video");
    media.name = asset.name;
    media.attrs.src = "asset:" + asset.id;
    if (media.tag === "img") media.attrs.alt = "";
    else delete media.attrs.poster;
    media.styles.base["max-width"] = "100%";
    let placed = false;
    if (["body", "main", "div", "section", "header", "footer", "form", "nav", "article", "aside", "figure", "li", "td"].includes(anchor.tag))
      placed = place(project.root, media, anchor.id, "inside");
    while (!placed) {
      placed = place(project.root, media, anchor.id, "after");
      if (placed) break;
      const parent = parentOf(project.root, anchor.id);
      if (!parent) throw new Error("Hier kann kein Bild eingefügt werden. Bitte einen anderen Bereich auswählen.");
      anchor = parent;
    }
    anchor = media;
  }
  return anchor.id;
}
