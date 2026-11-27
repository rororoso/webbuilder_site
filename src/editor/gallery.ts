import { find, node, pageList, parentOf, textOf, uid, walk, type Project, type WebNode } from "../shared/model";
import { css, escapeHtml, htmlNode } from "../serialization/render";

export interface GalleryTarget { page: string; id: string; label: string }
export interface GalleryPhoto { key: string; src: string; alt: string; credit: string; item: WebNode }
export interface GalleryAlbum {
  key: string; title: string; date: string; description: string; credit: string; category?: string;
  photos: GalleryPhoto[]; item: WebNode;
}
const hasClass = (n: WebNode, name: string) => (n.attrs.class || "").split(/\s+/).includes(name);
const descendant = (n: WebNode, test: (n: WebNode) => boolean): WebNode | undefined => {
  if (test(n)) return n;
  for (const child of n.children) { const result = descendant(child, test); if (result) return result; }
};
const gridOf = (n: WebNode) => descendant(n, (c) => "data-gallery" in c.attrs || hasClass(c, "album-grid"));
const isAlbum = (n: WebNode) => hasClass(n, "album") && !!gridOf(n) && !!descendant(n, (c) => c.tag === "h2");
const headerOf = (n: WebNode) => descendant(n, (c) => hasClass(c, "album__head") || hasClass(c, "album-head"));
const creditOf = (n: WebNode) => descendant(n, (c) => hasClass(c, "photo-credit")) || headerOf(n)?.children.find((c) => c.tag === "p" && hasClass(c, "muted"));
const descriptionOf = (n: WebNode) => headerOf(n)?.children.find((c) => c.tag === "p" && !hasClass(c, "muted"));
const dateOf = (n: WebNode) => { const header = headerOf(n); return header && descendant(header, (c) => c.tag === "time" || hasClass(c, "eyebrow")); };
const plain = (n: WebNode, value: string) => { if (textOf(n) !== value) { n.text = value; n.children = []; } };
const uncredit = (value: string) => value.replace(/^Fotos?:\s*/i, "").replace(/\s*·\s*\d+\s*Bild(?:er)?\s*$/i, "").trim();
const months = ["JAN", "FEB", "MÄR", "APR", "MAI", "JUN", "JUL", "AUG", "SEP", "OKT", "NOV", "DEZ"];
function readDate(n: WebNode | undefined): string {
  if (!n) return "";
  if (n.attrs.datetime) return n.attrs.datetime;
  const value = textOf(n).trim();
  const match = value.toUpperCase().match(/^(\d{1,2})\.\s*([A-ZÄÖÜ]+)\.?\s+(\d{4})$/);
  const month = match ? months.indexOf(match[2].slice(0, 3)) : -1;
  return match && month >= 0 ? `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}` : value;
}
function dateLabel(value: string, short = false): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value;
  return short ? `${match[3]}.${match[2]}.${match[1]}` : `${Number(match[3])}. ${months[Number(match[2]) - 1]} ${match[1]}`;
}

export function listGalleries(project: Project): GalleryTarget[] {
  const result: GalleryTarget[] = [];
  for (const page of pageList(project)) {
    const seen = new Set<string>();
    walk(page.root, (n) => {
      if (!isAlbum(n)) return;
      const parent = parentOf(page.root, n.id);
      if (parent && !seen.has(parent.id)) {
        seen.add(parent.id); result.push({ page: page.path, id: parent.id, label: page.title + " – Fotogalerie" });
      }
    });
  }
  return result;
}

export function readGallery(root: WebNode, id: string): GalleryAlbum[] {
  return (find(root, id)?.children.filter(isAlbum) || []).map((source) => {
    const item = structuredClone(source), grid = gridOf(item)!;
    const photos = grid.children.filter((n) => !!descendant(n, (c) => c.tag === "img")).map((entry) => {
      const img = descendant(entry, (n) => n.tag === "img")!;
      return { key: entry.id, src: img.attrs.src || "", alt: img.attrs.alt || "", credit: uncredit(entry.attrs["data-credit"] || ""), item: entry };
    });
    return { key: item.id, title: textOf(descendant(item, (n) => n.tag === "h2")!).trim(), date: readDate(dateOf(item)),
      description: descriptionOf(item) ? textOf(descriptionOf(item)!).trim() : "", credit: uncredit(creditOf(item) ? textOf(creditOf(item)!) : ""),
      category: descendant(item, (n) => hasClass(n, "pill--tag")) ? textOf(descendant(item, (n) => hasClass(n, "pill--tag"))!).trim() : undefined, photos, item };
  });
}

export function galleryAt(root: WebNode, selected: string): string | undefined {
  let current = find(root, selected);
  while (current) {
    if (isAlbum(current)) return parentOf(root, current.id)?.id;
    current = parentOf(root, current.id);
  }
}

function cloneWithIds(source: WebNode): WebNode {
  const copy = structuredClone(source), ids = new Map<string, string>();
  walk(copy, (n) => { n.id = uid(); if (n.attrs.id) { const old = n.attrs.id; n.attrs.id = "gallery-" + n.id; ids.set(old, n.attrs.id); } });
  walk(copy, (n) => {
    for (const key of ["aria-labelledby", "aria-describedby", "aria-controls", "for"])
      if (n.attrs[key]) n.attrs[key] = n.attrs[key].split(/\s+/).map((id) => ids.get(id) || id).join(" ");
    if (n.attrs.href?.startsWith("#") && ids.has(n.attrs.href.slice(1))) n.attrs.href = "#" + ids.get(n.attrs.href.slice(1));
    if ("data-gallery" in n.attrs) n.attrs["data-gallery"] = "gallery-" + n.id;
  });
  return copy;
}

export function newAlbum(template: GalleryAlbum): GalleryAlbum {
  const item = cloneWithIds(template.item);
  return { key: item.id, title: "", date: "", description: "", credit: "", category: template.category === undefined ? undefined : "VERANSTALTUNG", photos: [], item };
}

export function newPhoto(album: GalleryAlbum, src: string, alt: string): GalleryPhoto {
  const modern = "data-gallery" in gridOf(album.item)!.attrs;
  const img = node("img", "Galeriefoto", "", {}, [], { src, alt, loading: "lazy", decoding: "async" });
  const item = modern
    ? node("a", "Foto vergrößern", "", {}, [img, node("span", "Vergrößern", "+", {}, [], { class: "tile__zoom", "aria-hidden": "true" })], { class: "tile", href: src })
    : node("button", "Foto vergrößern", "", {}, [img, node("span", "Fotonummer", "FOTO")], { class: "gallery-item", type: "button", "data-photo": "0" });
  return { key: item.id, src, alt, credit: "", item };
}

export function galleryErrors(albums: GalleryAlbum[]): string[] {
  if (!albums.length) return ["Mindestens ein Album muss erhalten bleiben."];
  return albums.flatMap((album, index) => {
    const errors: string[] = [], label = `Album ${index + 1}`;
    if (!album.title.trim()) errors.push(`${label}: Bitte einen Albumtitel eintragen.`);
    if (album.date && (!/^\d{4}-\d{2}-\d{2}$/.test(album.date) || !Number.isFinite(Date.parse(album.date)) || new Date(album.date).toISOString().slice(0, 10) !== album.date))
      errors.push(`${label}: Bitte ein gültiges Eventdatum angeben.`);
    album.photos.forEach((photo, i) => {
      if (!photo.src) errors.push(`${label}, Foto ${i + 1}: Bitte ein Bild wählen.`);
      if (!photo.alt.trim()) errors.push(`${label}, Foto ${i + 1}: Bitte eine Bildbeschreibung eintragen.`);
    });
    return errors;
  });
}

export function writeGallery(root: WebNode, id: string, albums: GalleryAlbum[]): void {
  const errors = galleryErrors(albums);
  if (errors.length) throw new Error(errors.join(" "));
  const container = find(root, id);
  if (!container || !container.children.some(isAlbum)) throw new Error("Die Fotogalerie wurde nicht gefunden. Bitte erneut öffnen.");
  const replacements = albums.map((album) => {
    const item = structuredClone(album.item), grid = gridOf(item)!;
    plain(descendant(item, (n) => n.tag === "h2")!, album.title);
    const date = dateOf(item);
    if (date) { plain(date, dateLabel(album.date)); if (date.tag === "time") { if (album.date) date.attrs.datetime = album.date; else delete date.attrs.datetime; } }
    const category = descendant(item, (n) => hasClass(n, "pill--tag")); if (category) plain(category, album.category || "");
    const description = descriptionOf(item); if (description && textOf(description).trim() !== album.description) { plain(description, album.description); description.styles.base["white-space"] = "pre-line"; }
    const credit = creditOf(item);
    if (credit) plain(credit, `${album.credit ? "Fotos: " + album.credit : ""}${hasClass(credit, "muted") ? (album.credit ? " · " : "") + album.photos.length + (album.photos.length === 1 ? " Bild" : " Bilder") : ""}`);
    grid.children = album.photos.map((photo, i) => {
      const entry = structuredClone(photo.item), img = descendant(entry, (n) => n.tag === "img")!;
      if (img.attrs.src !== photo.src) {
        // A <picture> or srcset must never override a newly selected photo.
        walk(entry, (n) => { n.children = n.children.filter((c) => c.tag !== "source"); delete n.attrs.srcset; delete n.attrs.sizes; delete n.attrs["data-original"]; delete n.attrs["data-fallback"]; });
        delete img.attrs.width; delete img.attrs.height;
      }
      img.attrs.src = photo.src; img.attrs.alt = photo.alt;
      if (entry.tag === "a" && (photo.item.attrs.href === photo.src || descendant(photo.item, (n) => n.tag === "img")?.attrs.src !== photo.src)) entry.attrs.href = photo.src;
      const photoCredit = photo.credit || album.credit;
      if (photoCredit) entry.attrs["data-credit"] = "Foto: " + photoCredit; else delete entry.attrs["data-credit"];
      if ("data-gallery" in grid.attrs) entry.attrs.class = (entry.attrs.class || "tile").replace(/\btile--\d+\b/g, "").trim() + " tile--" + (i % 4 + 1);
      if ("data-photo" in entry.attrs) {
        entry.attrs["data-caption"] = [album.title, dateLabel(album.date, true), photoCredit ? "Foto: " + photoCredit : ""].filter(Boolean).join(" · ");
        const label = entry.children.find((n) => n.tag === "span"); if (label) plain(label, "FOTO " + (i + 1) + " ↗");
      }
      entry.attrs["aria-label"] = photo.alt + " · Foto vergrößern";
      return entry;
    });
    return item;
  });
  const first = container.children.findIndex(isAlbum);
  container.children = container.children.filter((n) => !isAlbum(n));
  container.children.splice(first, 0, ...replacements);
  let index = 0;
  walk(root, (n) => { if ("data-photo" in n.attrs) n.attrs["data-photo"] = String(index++); });
}

export function galleryPreview(project: Project, target: GalleryTarget, albums: GalleryAlbum[], selected: string): string {
  const page = pageList(project).find((p) => p.path === target.page)!;
  const root = structuredClone(page.root);
  // Incomplete drafts still get a safe visual preview; apply performs validation.
  const display = albums.map((a) => ({ ...a, title: a.title || "Neues Album", date: galleryErrors([{ ...a, title: "Album", photos: [] }]).length ? "" : a.date, photos: a.photos.map((p) => ({ ...p, alt: p.alt || "Foto" })) }));
  writeGallery(root, target.id, display);
  const album = find(root, selected) || find(root, target.id)!.children.find(isAlbum)!;
  const p = { ...project, ...page, root };
  const style = css(p).replace(/<\/style/gi, "<\\/style");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"><style>${style}\nbody{padding:18px;margin:0;min-height:100vh}.album{padding:0!important;border:0!important}.reveal{opacity:1!important;transform:none!important}*,*::before,*::after{animation:none!important;transition:none!important}</style></head><body class="${escapeHtml(page.root.attrs.class || "")}">${htmlNode(album, p)}</body></html>`;
}
