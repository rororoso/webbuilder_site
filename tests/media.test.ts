import { beforeEach, expect, it } from "vitest";
import { acceptsMedia, applyMedia, cropImage } from "../src/editor/media";
import { useEditor } from "../src/editor/store";
import { assetPath, find, node, validateProject, type Asset, type Project } from "../src/shared/model";
import { exportFiles } from "../src/serialization/render";

const photo: Asset = { id: "photo", name: "Urlaub.png", mime: "image/png", data: "aW1hZ2U=" };
const second: Asset = { ...photo, id: "second", name: "Zweites Bild.png" };
const video: Asset = { ...photo, id: "video", name: "Film.mp4", mime: "video/mp4" };
const project = (): Project => ({ version: 1, title: "Test", language: "de", navbarBreakpoint: 767, assets: [], root: node("body", "Seite", "", {}, [node("section", "Bereich")]) });
beforeEach(() => useEditor.getState().load(project()));

it("inserts multiple uploads as one undo step, preserving order and portable assets", () => {
  const s = useEditor.getState();
  const original = structuredClone(s.project);
  const section = s.project.root.children[0];
  let selected = "";
  s.change((p) => {
    p.assets.push(photo, second);
    selected = applyMedia(p, section.id, "base", [photo, second], "insert");
  });
  s.select(selected);
  const added = useEditor.getState().project;
  expect(added.root.children[0].children.map((n) => n.attrs.src)).toEqual(["asset:photo", "asset:second"]);
  expect(find(added.root, selected)?.name).toBe(second.name);
  expect(find(added.root, selected)?.attrs.alt).toBe("");
  expect(() => validateProject(added)).not.toThrow();
  expect(exportFiles(added)["index.html"]).toContain(assetPath(photo));
  expect(useEditor.getState().past).toHaveLength(1);
  s.undo();
  expect(useEditor.getState().project).toEqual(original);
  s.redo();
  expect(useEditor.getState().project).toEqual(added);
});

it("explicit insertion after an image never replaces it or inserts into picture", () => {
  const p = project();
  const old = node("img", "Alt", "", {}, [], { src: "old.jpg", alt: "Beschreibung" });
  p.root.children[0].children.push(node("picture", "Bildvarianten", "", {}, [node("source", "Variante"), old]));
  p.assets.push(photo);
  applyMedia(p, old.id, "base", [photo], "insert");
  expect(old.attrs.src).toBe("old.jpg");
  expect(p.root.children[0].children.map((n) => n.tag)).toEqual(["picture", "img"]);
  expect(() => validateProject(p)).not.toThrow();
});

it("replaces responsive pictures without changing layout or description", () => {
  const p = project();
  const old = node("img", "Alt", "", { width: "320px", height: "200px" }, [], { src: "old.jpg", srcset: "old.jpg 2x", sizes: "100vw", alt: "Berglandschaft" });
  const picture = node("picture", "Bildvarianten", "", {}, [node("source", "Variante", "", {}, [], { srcset: "old.webp" }), old]);
  p.root.children[0].children.push(picture);
  p.assets.push(photo);
  applyMedia(p, old.id, "base", [photo], "replace");
  expect(picture.children).toEqual([old]);
  expect(old.attrs).toEqual({ src: "asset:photo", alt: "Berglandschaft" });
  expect(old.styles.base).toEqual({ width: "320px", height: "200px" });
});

it("rejects incompatible or multiple replacement uploads without changing the store", () => {
  const s = useEditor.getState();
  const original = structuredClone(s.project);
  const id = s.project.root.children[0].id;
  for (const files of [[photo], [photo, second]]) {
    expect(() => s.change((p) => {
      p.assets.push(...files);
      applyMedia(p, id, "base", files, "replace");
    })).toThrow();
  }
  expect(useEditor.getState().project).toEqual(original);
  expect(useEditor.getState().past).toHaveLength(0);
  expect(useEditor.getState().dirty).toBe(false);
});

it("applies backgrounds only to the chosen device and refuses video backgrounds", () => {
  const p = project();
  const target = p.root.children[0];
  target.styles.base["background-image"] = "url(old.png)";
  applyMedia(p, target.id, "mobile", [photo], "background");
  expect(target.styles.base["background-image"]).toBe("url(old.png)");
  expect(target.styles.mobile["background-image"]).toBe('url("asset:photo")');
  expect(target.styles.mobile["background-size"]).toBe("cover");
  expect(() => applyMedia(p, target.id, "mobile", [video], "background")).toThrow("Bilddatei");
});

it("distinguishes picture sources from video sources", () => {
  const p = project();
  const imageSource = node("source", "Bild");
  const videoSource = node("source", "Film");
  p.root.children.push(node("picture", "Bild", "", {}, [imageSource]), node("video", "Video", "", {}, [videoSource]));
  expect(acceptsMedia(p, imageSource.id, photo.mime)).toBe(true);
  expect(acceptsMedia(p, imageSource.id, video.mime)).toBe(false);
  expect(acceptsMedia(p, videoSource.id, photo.mime)).toBe(false);
  expect(acceptsMedia(p, videoSource.id, video.mime)).toBe(true);
});

it("crops only the chosen device, preserving the file, description, width and important overrides", () => {
  const p = project();
  const image = node("img", "Foto", "", { width: "350px", height: "200px !important", "min-height": "150px" }, [], { src: "asset:photo", alt: "Berge" });
  p.root.children.push(image);
  p.assets.push(photo);
  const base = { ...image.styles.base };
  cropImage(p, image.id, "mobile", { ratio: "16 / 9", x: 20, y: 70 });
  expect(image.styles.base).toEqual(base);
  expect(image.styles.mobile).toMatchObject({ height: "auto !important", "aspect-ratio": "16 / 9", "object-fit": "cover", "object-position": "20% 70%", "min-height": "0" });
  expect(image.attrs).toEqual({ src: "asset:photo", alt: "Berge" });
  expect(p.assets).toEqual([photo]);
  cropImage(p, image.id, "mobile", { ratio: "auto", x: 50, y: 50 });
  expect(image.styles.mobile["aspect-ratio"]).toBe("auto");
  expect(image.styles.mobile["object-fit"]).toBe("contain");
  expect(() => validateProject(p)).not.toThrow();
});

it("rejects cropping non-image nodes without changing them", () => {
  const p = project();
  const original = structuredClone(p);
  expect(() => cropImage(p, p.root.id, "base", { ratio: "1 / 1", x: 50, y: 50 })).toThrow("Bild");
  expect(p).toEqual(original);
});
