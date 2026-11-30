import { expect, it } from "vitest";
import { mediaLibrary } from "../src/editor/media-library";
import type { Asset } from "../src/shared/model";

const file = (path: string, id = path): Asset => ({
  id, path, name: path.split("/").pop()!, data: "image-data",
  mime: "image/" + (/\.jpe?g$/i.test(path) ? "jpeg" : path.split(".").pop()!.toLowerCase()),
});
const family = ["-800.avif", "-800.jpg", "-800.webp", ".avif", ".jpg", ".webp"];

it("shows six responsive variants as one motif, preferring the full-size JPEG regardless of import order", () => {
  const assets = family.map((suffix) => file("img/event-1" + suffix));
  const original = structuredClone(assets);
  for (const input of [assets, [...assets].reverse()]) {
    const groups = mediaLibrary(input);
    expect(groups).toHaveLength(1);
    expect(groups[0].asset.path).toBe("img/event-1.jpg");
    expect(groups[0].variants).toHaveLength(6);
  }
  expect(assets).toEqual(original);
});

it("keeps event photo numbers and folders separate, while grouping each photo's variants", () => {
  const assets = [1, 2, 3, 4].flatMap((n) => family.map((suffix) => file(`img/event-${n}${suffix}`)));
  assets.push(file("other/event-1.jpg"), file("img/event-100.jpg"));
  expect(mediaLibrary(assets).map((g) => g.asset.path)).toEqual([
    "img/event-1.jpg", "img/event-2.jpg", "img/event-3.jpg", "img/event-4.jpg", "other/event-1.jpg", "img/event-100.jpg",
  ]);
});

it("matches hidden variant names and paths without switching the representative or showing duplicates", () => {
  const assets = family.map((suffix) => file("img/event-1" + suffix));
  for (const query of ["  EVENT-1-800.AVIF  ", ".webp", "img/event"]) {
    const groups = mediaLibrary(assets, query);
    expect(groups).toHaveLength(1);
    expect(groups[0].asset.path).toBe("img/event-1.jpg");
  }
  expect(mediaLibrary(assets, "missing")).toEqual([]);
});

it("keeps independent uploads, animated files, vector files and videos accessible", () => {
  const assets = [file("img/event.gif"), file("img/event.svg"), { ...file("img/event.mp4"), mime: "video/mp4" },
    { ...file("img/event.jpg", "upload1"), path: undefined },
    { ...file("img/event.jpg", "upload2"), path: undefined },
    file("img/event.jpg"), file("img/event.webp"),
    { ...file("style.css"), mime: "text/css" }];
  expect(mediaLibrary(assets)).toHaveLength(6);
  expect(mediaLibrary(assets).flatMap((g) => g.variants)).toHaveLength(7);
});

it("groups PNG/WebP logo variants and dimension suffixes only with a matching base", () => {
  const assets = [file("logo/logo-400.webp"), file("logo/logo-400.png"), file("logo/logo.png"),
    file("img/landscape-800x533.webp"), file("img/landscape.jpg"), file("img/standalone-800.jpg")];
  expect(mediaLibrary(assets).map((g) => g.asset.path)).toEqual(["logo/logo.png", "img/landscape.jpg", "img/standalone-800.jpg"]);
});
