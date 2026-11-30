import { afterAll, beforeAll, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { preparePhotoUpload } from "../electron/photo-upload";
import { exportProject, readProject, saveProject } from "../electron/files";
import { assetFiles, assetPath, node, validateProject, type Asset, type Project } from "../src/shared/model";
import { mediaLibrary } from "../src/editor/media-library";
import { htmlNode, exportFiles } from "../src/serialization/render";
import { photoCandidates, photoSrcset, responsivePhotoScript } from "../src/serialization/responsive-photos";

let dir: string, photo: Asset;
beforeAll(async () => {
  dir = await fs.mkdtemp(path.resolve("test-results/photo-upload-"));
  await sharp({ create: { width: 2000, height: 1200, channels: 3, background: "#ad5566" } }).jpeg().toFile(path.join(dir, "Eventfoto.jpg"));
  photo = await preparePhotoUpload(path.join(dir, "Eventfoto.jpg"));
});
afterAll(async () => { if (dir) await fs.rm(dir, { recursive: true, force: true }); });
const project = (): Project => ({ version: 1, title: "Fotos", language: "de", navbarBreakpoint: 767,
  assets: [photo], root: node("body", "Seite", "", {}, [node("img", "Foto", "", {}, [], { src: "asset:" + photo.id, alt: "Konzert" })]) });

it("encodes six real images at the two correct widths without changing the uploaded file", async () => {
  const files = assetFiles([photo]);
  expect(files).toHaveLength(6);
  expect(new Set(files.map((a) => a.id)).size).toBe(6);
  expect(new Set(files.map(assetPath)).size).toBe(6);
  for (const file of files) {
    const data = Buffer.from(file.data, "base64");
    const meta = await sharp(data).metadata();
    expect(meta.width).toBe(file.width);
    expect(meta.height).toBe(file.height);
    expect([800, 1600]).toContain(meta.width);
    expect(meta.height).toBe(meta.width! * 0.6);
    expect(meta.format).toBe(file.mime === "image/avif" ? "heif" : file.mime.split("/")[1]);
    await expect(sharp(data).raw().toBuffer()).resolves.toBeInstanceOf(Buffer);
  }
  expect((await sharp(await fs.readFile(path.join(dir, "Eventfoto.jpg"))).metadata()).width).toBe(2000);
  expect(mediaLibrary([photo])).toHaveLength(1);
  expect(mediaLibrary([photo], "-800.webp")).toHaveLength(1);
});

it("keeps small photos small, with truthful width descriptors and no duplicate candidates", async () => {
  const input = path.join(dir, "klein.png");
  await sharp({ create: { width: 320, height: 200, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toFile(input);
  const result = await preparePhotoUpload(input);
  expect(assetFiles([result])).toHaveLength(6);
  expect(assetFiles([result]).every((a) => a.width === 320 && a.height === 200)).toBe(true);
  expect(photoSrcset(photoCandidates(result), "image/jpeg", assetPath)).toMatch(/ 320w$/);
  expect(photoSrcset(photoCandidates(result), "image/jpeg", assetPath)).not.toContain(",");
  const webp = result.variants!.find((a) => a.mime === "image/webp")!;
  expect((await sharp(Buffer.from(webp.data, "base64")).metadata()).hasAlpha).toBe(true);
});

it("auto-orients phone JPEGs before resizing and removes the old orientation flag", async () => {
  const input = path.join(dir, "handy.jpg");
  await sharp({ create: { width: 1800, height: 1000, channels: 3, background: "#55aa77" } }).jpeg().withMetadata({ orientation: 6 }).toFile(input);
  const result = await preparePhotoUpload(input);
  expect(result.width).toBe(1000);
  expect(result.height).toBe(1800);
  expect(result.variants!.find((a) => a.path?.endsWith("-800.jpg"))).toMatchObject({ width: 800, height: 1440 });
  expect((await sharp(Buffer.from(result.data, "base64")).metadata()).orientation).toBeUndefined();
});

it("retains all six files across save, reopen and export of a newly created project", async () => {
  const p = project();
  const saved = path.join(dir, "foto.wwb");
  await saveProject(saved, p);
  const loaded = await readProject(saved);
  expect(loaded).toEqual(p);
  const output = path.join(dir, "export");
  await exportProject(output, loaded);
  const html = await fs.readFile(path.join(output, "index.html"), "utf8");
  for (const file of assetFiles([photo])) {
    expect(html).toContain(assetPath(file));
    expect(await fs.readFile(path.join(output, assetPath(file)))).toEqual(Buffer.from(file.data, "base64"));
  }
  expect(html).toContain('type="image/avif"');
  expect(html).toContain('type="image/webp"');
  expect(html).toContain("800w"); expect(html).toContain("1600w");
  expect((html.match(/<picture/g) || [])).toHaveLength(1);
});

it("uses portable paths on nested pages and does not nest a picture inside an existing picture", () => {
  const p = project();
  p.pagePath = "events/fotos.html";
  p.source = { head: "<title>Fotos</title>", css: "", htmlAttrs: {} };
  p.root.children = [node("picture", "Bild", "", {}, p.root.children)];
  const html = exportFiles(p)[p.pagePath];
  expect((html.match(/<picture/g) || [])).toHaveLength(1);
  expect(html).toContain("../" + assetPath(photo));
  expect(responsivePhotoScript(p)).toContain("../" + assetPath(photo));
  expect(htmlNode(p.root, p)).toContain("data:image/avif;base64,");
});

it("keeps separate same-name uploads distinct and rejects colliding variant paths", async () => {
  const other = await preparePhotoUpload(path.join(dir, "Eventfoto.jpg"));
  expect(mediaLibrary([photo, other])).toHaveLength(2);
  const p = project();
  p.assets = [structuredClone(photo)];
  p.assets[0].variants![0].path = p.assets[0].path;
  expect(() => validateProject(p)).toThrow("Doppelter Ressourcenpfad");
});

it("leaves vectors, videos and animations unchanged and reports corrupt photos", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
  await fs.writeFile(path.join(dir, "logo.svg"), svg);
  expect(await preparePhotoUpload(path.join(dir, "logo.svg"))).toMatchObject({ mime: "image/svg+xml", data: Buffer.from(svg).toString("base64") });
  await fs.writeFile(path.join(dir, "film.mp4"), "video");
  expect((await preparePhotoUpload(path.join(dir, "film.mp4"))).variants).toBeUndefined();
  const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "red" } }).png().toBuffer();
  // An APNG animation control chunk must be recognised even if the decoder only sees frame one.
  const control = Buffer.alloc(20); control.writeUInt32BE(8); control.write("acTL", 4); control.writeUInt32BE(2, 8);
  const apng = Buffer.concat([png.subarray(0, 33), control, png.subarray(33)]);
  await fs.writeFile(path.join(dir, "animated.png"), apng);
  const preserved = await preparePhotoUpload(path.join(dir, "animated.png"));
  expect(preserved.variants).toBeUndefined();
  expect(Buffer.from(preserved.data, "base64")).toEqual(apng);
  const animated = path.join(dir, "animation.webp");
  const frames = Buffer.alloc(10 * 20 * 3);
  for (let pixel = 0; pixel < 200; pixel++) frames[pixel * 3 + (pixel < 100 ? 0 : 2)] = 255;
  await sharp(frames, { raw: { width: 10, height: 20, channels: 3, pageHeight: 10 } }).webp({ loop: 0, delay: [100, 100] }).toFile(animated);
  expect((await sharp(await fs.readFile(animated)).metadata()).pages).toBe(2);
  const animation = await preparePhotoUpload(animated);
  expect(animation.variants).toBeUndefined();
  expect(Buffer.from(animation.data, "base64")).toEqual(await fs.readFile(animated));
  await fs.writeFile(path.join(dir, "kaputt.jpg"), "not an image");
  await expect(preparePhotoUpload(path.join(dir, "kaputt.jpg"))).rejects.toThrow("konnte nicht verarbeitet werden");
});
