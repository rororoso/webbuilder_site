import { expect, it } from "vitest";
import { importHtml } from "../src/serialization/import";
import { exportFiles, htmlNode } from "../src/serialization/render";
import { encodeResource, decodeResource, refreshResourceStyles, replaceMediaSource } from "../src/serialization/resources";
import { node, validateProject, type Asset } from "../src/shared/model";

const asset = (path: string, mime = "image/avif", text = "image"): Asset => ({ id: path.replace(/\W/g, "_"), name: path.split("/").at(-1)!, path, mime, data: encodeResource(text) });

it("keeps editor runtime markers out of the exported website", async () => {
  const p = (await importHtml('<div data-next-event></div><script src="events.js" defer></script>', { text: async () => "", asset: async (p) => asset(p) })).project;
  expect(exportFiles(p, true)["index.html"]).toContain("data-node-id=");
  const exported = exportFiles(p)["index.html"];
  expect(exported).not.toContain("data-node-id=");
  expect(exported).not.toContain("wwb-snapshot");
  expect(exported).toContain('<div data-next-event=""></div>');
  expect(exported).toContain('<script src="events.js" defer></script>');
});

it("imports responsive picture candidates relative to nested pages, including AVIF and data URLs", async () => {
  const result = await importHtml('<picture><source type="image/avif" srcset="../img/a.avif 800w, ../img/b.avif 1600w"><img src="../img/a.avif" srcset="data:image/png;base64,YQ== 1x, ../img/b.avif 2x"></picture><canvas width="600" height="240">Spiel</canvas>', { text: async () => "", asset: async (p) => asset(p) }, "pages/gallery.html");
  expect(result.warnings).toEqual([]);
  expect(() => validateProject(result.project)).not.toThrow();
  const source = result.project.root.children[0].children[0];
  expect(source.attrs.srcset).toBe("asset:img_a_avif 800w, asset:img_b_avif 1600w");
  expect(htmlNode(result.project.root, result.project, true)).toContain("data:image/avif;base64,");
  const exported = exportFiles(result.project)["pages/gallery.html"];
  expect(exported).toContain('../img/a.avif 800w, ../img/b.avif 1600w');
  expect(exported).toContain('data:image/png;base64,YQ== 1x, ../img/b.avif 2x');
  expect(exported).toContain('<canvas width="600" height="240">Spiel</canvas>');
});

it("reports missing srcset candidates and preserves their path", async () => {
  const result = await importHtml('<img srcset="missing.avif 2x">', { text: async () => "", asset: async () => { throw new Error("missing"); } });
  expect(result.warnings.join(" ")).toContain("missing.avif");
  expect(result.project.root.children[0].attrs.srcset).toBe("missing.avif 2x");
});

it("refreshes shared CSS on every page without losing edited nodes or overrides", async () => {
  const resources = [asset("css/main.css", "text/css", "p{color:red;background:url(../img/a.avif)}"), asset("img/a.avif")];
  const io = { text: async () => decodeResource(resources[0].data), asset: async (p: string) => resources.find((a) => a.path === p)! };
  const first = (await importHtml('<link rel="stylesheet" href="css/main.css"><p>Bearbeitet äöü 🎉</p>', io)).project;
  const second = (await importHtml('<link rel="stylesheet" href="../css/main.css"><p>Zweite Seite</p>', io, "pages/team.html")).project;
  first.assets = resources;
  first.pages = [{ path: "index.html", title: first.title, language: "de", root: first.root, source: first.source }, { path: "pages/team.html", title: second.title, language: "de", root: second.root, source: second.source }];
  const id = first.root.children[0].id;
  first.root.children[0].styles.mobile.color = "green";
  resources[0].data = encodeResource("p{color:blue;background:url(../img/a.avif)}");
  await refreshResourceStyles(first);
  expect(first.source?.css).toContain("color:blue");
  expect(first.pages[1].source?.css).toContain("color:blue");
  expect(first.pages[1].source?.css).toContain("asset:img_a_avif");
  expect(first.root.children[0].id).toBe(id);
  expect(first.root.children[0].styles.mobile.color).toBe("green");
  expect(first.root.children[0].children[0].text).toBe("Bearbeitet äöü 🎉");
  expect(decodeResource(encodeResource("äöü 🎉"))).toBe("äöü 🎉");
});

it("replaces picture and img candidates together so the old photo cannot win", async () => {
  const p = (await importHtml('<picture><source type="image/avif" srcset="old.avif"><img src="old.jpg" srcset="old.jpg 2x"></picture>', { text: async () => "", asset: async (p) => asset(p) })).project;
  const img = p.root.children[0].children[1];
  replaceMediaSource(p, img.id, "asset:new");
  expect(p.root.children[0].children).toEqual([img]);
  expect(img.attrs.src).toBe("asset:new");
  expect(img.attrs.srcset).toBeUndefined();
  const source = node("source", "Source", "", {}, [], { type: "image/avif", srcset: "old.avif" });
  p.root.children[0].children.push(source);
  p.assets.push({ ...asset("new.webp", "image/webp"), id: "new" });
  replaceMediaSource(p, source.id, "asset:new");
  expect(source.attrs.srcset).toBe("asset:new");
  expect(source.attrs.type).toBe("image/webp");
  const videoSource = node("source", "Video", "", {}, [], { src: "old.mp4" });
  p.root.children.push(node("video", "Video", "", {}, [videoSource]));
  replaceMediaSource(p, videoSource.id, "new.mp4");
  expect(videoSource.attrs.src).toBe("new.mp4");
  expect(videoSource.attrs.srcset).toBeUndefined();
});
