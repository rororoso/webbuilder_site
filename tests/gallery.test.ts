import { expect, it } from "vitest";
import { importHtml } from "../src/serialization/import";
import { exportFiles } from "../src/serialization/render";
import { find, pageList, validateProject, walk } from "../src/shared/model";
import { useEditor } from "../src/editor/store";
import { galleryAt, galleryErrors, galleryPreview, listGalleries, newAlbum, newPhoto, readGallery, writeGallery } from "../src/editor/gallery";

const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jSOsAAAAASUVORK5CYII=";
const fixture = `<html lang="de"><head><title>Fotos</title></head><body><main><h1 id="outside">Erinnerungen</h1>${["Rocknacht", "Sommerfest"].map((title, i) => `<section class="album" id="album-${i}" aria-labelledby="heading-${i}"><div class="container"><header class="album__head reveal"><div class="album__meta"><span class="pill--tag">KONZERT</span><time datetime="2026-10-24">24. OKT 2026</time></div><h2 id="heading-${i}">${title}</h2><p>Live mit <strong>Formatierung</strong>.</p><p class="muted">Fotos: Alex · 1 Bild</p></header><div class="bento" data-gallery="album-${i}"><a class="tile tile--1" href="${image}" data-original="https://example.com/original.jpg" data-credit="Foto: Alex"><picture><source type="image/webp" srcset="${image}"><img src="${image}" srcset="${image}" alt="Foto ${i}" width="800" height="533" data-fallback="https://example.com/old.jpg"></picture><span class="tile__zoom">+</span></a></div></div></section>`).join("")}<p id="after">Unverändert danach</p></main></body></html>`;
const io = { text: async () => "", asset: async () => { throw new Error("unexpected asset"); } };
const imported = async () => (await importHtml(fixture, io, "fotos.html")).project;

it("recognizes event photo albums and selected descendants without executing website scripts", async () => {
  const project = await imported(), target = listGalleries(project)[0];
  expect(listGalleries(project)).toHaveLength(1);
  const albums = readGallery(project.root, target.id);
  expect(albums).toHaveLength(2);
  expect(albums[0]).toMatchObject({ title: "Rocknacht", date: "2026-10-24", description: "Live mit Formatierung.", credit: "Alex", category: "KONZERT" });
  expect(galleryAt(project.root, albums[1].photos[0].key)).toBe(target.id);
  expect(galleryAt(project.root, project.root.id)).toBeUndefined();
});

it("adds and reorders albums/photos with unique IDs, intact references and escaped text", async () => {
  const project = await imported(), target = listGalleries(project)[0];
  const albums = readGallery(project.root, target.id), added = newAlbum(albums[0]);
  added.title = '<Sommer> & "Musik"'; added.date = "2028-02-29"; added.description = "Zeile 1\nZeile 2"; added.credit = "Neu";
  added.photos = [newPhoto(added, image, "Bühne"), newPhoto(added, image, "Publikum")];
  writeGallery(project.root, target.id, [albums[1], added, albums[0]]);
  expect(() => validateProject(project)).not.toThrow();
  const ids: string[] = [], nodeIds: string[] = [];
  walk(project.root, (n) => { nodeIds.push(n.id); if (n.attrs.id) ids.push(n.attrs.id); });
  expect(new Set(ids).size).toBe(ids.length); expect(new Set(nodeIds).size).toBe(nodeIds.length);
  const rows = readGallery(project.root, target.id);
  expect(rows.map((a) => a.title)).toEqual(["Sommerfest", added.title, "Rocknacht"]);
  expect(rows[1].photos.map((p) => p.alt)).toEqual(["Bühne", "Publikum"]);
  for (const row of rows) expect(ids).toContain(row.item.attrs["aria-labelledby"]);
  const html = exportFiles(project)["fotos.html"];
  expect(html).toContain("&lt;Sommer&gt; &amp; &quot;Musik&quot;");
  expect(html).toContain("Live mit <strong>Formatierung</strong>.");
  expect(html).toContain('id="outside">Erinnerungen</h1>');
  expect(html).toContain('id="after">Unverändert danach</p>');
  expect(html).toContain("Fotos: Neu · 2 Bilder");
  expect(html).toContain('datetime="2028-02-29"');
  const roundtrip = (await importHtml(html, io, "fotos.html")).project;
  expect(readGallery(roundtrip.root, listGalleries(roundtrip)[0].id).map((a) => a.title)).toEqual(rows.map((a) => a.title));
});

it("removes stale picture variants, fallbacks and lightbox URLs when replacing a photo", async () => {
  const project = await imported(), target = listGalleries(project)[0];
  project.assets.push({ id: "newphoto", name: "fresh.png", mime: "image/png", data: image.split(",")[1] });
  const albums = readGallery(project.root, target.id);
  albums[0].photos[0].src = "asset:newphoto";
  writeGallery(project.root, target.id, albums);
  const photo = readGallery(project.root, target.id)[0].photos[0];
  const entry = find(project.root, photo.key)!;
  expect(entry.attrs.href).toBe("asset:newphoto"); expect(entry.attrs).not.toHaveProperty("data-original");
  walk(entry, (n) => { expect(n.tag).not.toBe("source"); expect(n.attrs).not.toHaveProperty("srcset"); expect(n.attrs).not.toHaveProperty("data-fallback"); });
  expect(exportFiles(project)["fotos.html"]).toContain('href="assets/newphoto-fresh.png"');
  expect(exportFiles(project)["fotos.html"]).toContain('src="assets/newphoto-fresh.png"');
});

it("supports removing every photo and adding the first one again without inheriting another album's content", async () => {
  const project = await imported(), target = listGalleries(project)[0];
  const albums = readGallery(project.root, target.id);
  albums[0].photos = [];
  writeGallery(project.root, target.id, [albums[0]]);
  const empty = readGallery(project.root, target.id)[0];
  expect(empty.photos).toEqual([]); expect(listGalleries(project)).toHaveLength(1);
  const fresh = newAlbum(empty);
  expect(fresh).toMatchObject({ title: "", date: "", credit: "", description: "", photos: [] });
  expect(newPhoto(empty, image, "Neues Foto").item.tag).toBe("a");
  empty.photos.push(newPhoto(empty, image, "Neues Foto"));
  writeGallery(project.root, target.id, [empty]);
  expect(readGallery(project.root, target.id)[0].photos).toHaveLength(1);
});

it("applies an inactive gallery page and staged assets as one undo step", async () => {
  const project = await imported(), target = listGalleries(project)[0];
  const home = (await importHtml("<html><body><h1>Startseite</h1></body></html>", io)).project;
  home.pages = [pageList(home)[0], pageList(project)[0]];
  useEditor.getState().load(home);
  const initial = JSON.stringify(useEditor.getState().project), root = JSON.stringify(home.root);
  const albums = readGallery(project.root, target.id); albums[0].title = "Neu";
  useEditor.getState().change((p) => { writeGallery(pageList(p).find((page) => page.path === target.page)!.root, target.id, albums); p.assets.push({ id: "added", name: "test.png", mime: "image/png", data: "AA==" }); });
  expect(JSON.stringify(useEditor.getState().project.root)).toBe(root);
  useEditor.getState().undo(); expect(JSON.stringify(useEditor.getState().project)).toBe(initial);
  useEditor.getState().redo(); expect(exportFiles(useEditor.getState().project)["fotos.html"]).toContain(">Neu</h2>");
  expect(useEditor.getState().project.assets.some((a) => a.id === "added")).toBe(true);
});

it("validates album metadata and image descriptions while previewing unfinished drafts without changing the project", async () => {
  const project = await imported(), target = listGalleries(project)[0], albums = readGallery(project.root, target.id);
  const saved = JSON.stringify(project);
  expect(galleryErrors([{ ...albums[0], title: " ", date: "2026-02-30" }])).toHaveLength(2);
  expect(galleryErrors([{ ...albums[0], date: "2028-02-29" }])).toEqual([]);
  expect(galleryErrors([{ ...albums[0], photos: [{ ...albums[0].photos[0], alt: "" }] }])[0]).toContain("Bildbeschreibung");
  expect(() => writeGallery(project.root, target.id, [])).toThrow("Mindestens ein Album");
  albums[0].description = '</p><script>alert("x")</script>';
  const preview = galleryPreview(project, target, albums, albums[0].key);
  expect(preview).toContain("default-src 'none'"); expect(preview).toContain("&lt;script&gt;");
  expect(preview).toContain('datetime="2026-10-24"');
  expect(JSON.stringify(project)).toBe(saved);
});

it("supports the older gallery markup with globally renumbered lightbox photos and captions", async () => {
  const html = `<html><body><main><section class="album" aria-labelledby="old"><div class="wrap"><div class="album-head"><div><p class="eyebrow">24. OKTOBER 2026</p><h2 id="old">Alt</h2></div><p>Erinnerungen</p></div><div class="album-grid"><button class="gallery-item" data-photo="0"><img src="${image}" alt="Bühne"><span>FOTO 1</span></button></div><p class="photo-credit">Fotos: Alex</p></div></section></main></body></html>`;
  const project = (await importHtml(html, io)).project, target = listGalleries(project)[0];
  const albums = readGallery(project.root, target.id); expect(albums[0].date).toBe("2026-10-24");
  const added = { ...newAlbum(albums[0]), title: "Neues Event", date: "2027-06-12" };
  added.photos = [newPhoto(added, image, "Tanzfläche")];
  writeGallery(project.root, target.id, [added, ...albums]);
  const numbers: string[] = []; walk(project.root, (n) => { if ("data-photo" in n.attrs) numbers.push(n.attrs["data-photo"]); });
  expect(numbers).toEqual(["0", "1"]);
  expect(exportFiles(project)["index.html"]).toContain("Neues Event · 12.06.2027");
});
