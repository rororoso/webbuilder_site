import { expect, it } from "vitest";
import { contentSections, writeContentSection } from "../src/serialization/content-data";
import { ensureRuntimeImage, runtimeImageId, runtimeImageScript, type RuntimeImageRef } from "../src/serialization/runtime-images";
import { node, validateProject, type Project } from "../src/shared/model";
import { exportFiles, htmlNode } from "../src/serialization/render";
import { replaceMediaSource } from "../src/serialization/resources";

it("reads JavaScript event literals without executing functions or computed properties", () => {
  const script = `window.EVENTS = [{ date: '2026-12-11', title: "Konzert", image: 'img/event.jpg', enabled: true, price: -12, }, ];\nwindow.ADDRESS = 'Bahnhof';\nwindow.DO_NOT_EXECUTE = (() => { throw new Error('executed') })();\nconst computed = { value: window.secret };`;
  const sections = contentSections(script);
  expect(sections.map((s) => s.name)).toEqual(["EVENTS", "ADDRESS"]);
  expect(sections[0].value).toEqual([{ date: "2026-12-11", title: "Konzert", image: "img/event.jpg", enabled: true, price: -12 }]);
  const edited = writeContentSection(script, sections[0], [{ title: 'Neu " und </script> äöü', date: "2026-12-12" }]);
  expect(edited).toContain("window.ADDRESS = 'Bahnhof';");
  expect(edited).toContain("window.DO_NOT_EXECUTE = (() =>");
  expect(edited).not.toContain("</script>");
  expect(contentSections(edited)[0].value).toEqual([{ title: 'Neu " und </script> äöü', date: "2026-12-12" }]);
});

it("keeps unsupported code intact and edits JSON including booleans, nulls and arrays", () => {
  expect(contentSections("window.x = {get title() { throw 1 }}")).toEqual([]);
  expect(contentSections("window.x = {...secret}")).toEqual([]);
  expect(contentSections("window.x = {[foo()]: 1}")).toEqual([]);
  expect(contentSections("window.x = {__proto__: {polluted:true}}")).toEqual([]);
  expect(contentSections("broken JavaScript {{{")).toEqual([]);
  const json = '{"title":"Hallo","enabled":true,"optional":null,"values":[1,2]}';
  const section = contentSections(json, true)[0];
  expect(JSON.parse(writeContentSection(json, section, { title: "Geändert", enabled: false, optional: null, values: [1, 2] }))).toEqual({ title: "Geändert", enabled: false, optional: null, values: [1, 2] });
});

it("persists runtime image adjustments without materializing a second image in exported HTML", () => {
  const anchor = node("section", "Eventdaten");
  const p: Project = { version: 1, title: "Test", language: "de", navbarBreakpoint: 767, pagePath: "index.html", root: node("body", "Seite", "", {}, [anchor]), assets: [{ id: "pic", name: "event.jpg", path: "img/event.jpg", mime: "image/jpeg", data: "YQ==" }], source: { head: '<script src="events.js" defer></script>', css: "", htmlAttrs: {} } };
  const ref: RuntimeImageRef = { anchor: anchor.id, source: "img/event.jpg", occurrence: 0, alt: "Event", preview: "data:image/jpeg;base64,YQ==", page: "index.html" };
  const image = ensureRuntimeImage(p, ref);
  expect(image.id).toBe(runtimeImageId(ref));
  expect(ensureRuntimeImage(p, ref)).toBe(image);
  image.styles.mobile["aspect-ratio"] = "1 / 1";
  expect(() => validateProject(p)).not.toThrow();
  expect(htmlNode(p.root, p)).not.toContain("<img");
  const exported = exportFiles(p);
  expect(exported["index.html"]).toContain("data-wwb-image-anchor");
  expect(exported["index.html"]).toContain("MutationObserver");
  expect(exported["custom.css"]).toContain(`.ww-${image.id}.ww-${image.id}`);
  expect(exported["custom.css"]).toContain("aspect-ratio: 1 / 1");
  expect(runtimeImageScript(p)).not.toContain('"src":');
  replaceMediaSource(p, image.id, "asset:pic");
  expect(runtimeImageScript(p)).toContain('"src":"img/event.jpg"');
});

it("keeps image identities distinct for repeated sources and rejects stale anchors", () => {
  const ref: RuntimeImageRef = { anchor: "anchor", source: "img/a.jpg", occurrence: 0, alt: "", preview: "", page: "index.html" };
  expect(runtimeImageId(ref)).not.toBe(runtimeImageId({ ...ref, occurrence: 1 }));
  expect(runtimeImageId(ref)).not.toBe(runtimeImageId({ ...ref, page: "events.html" }));
  const p: Project = { version: 1, title: "Test", language: "de", navbarBreakpoint: 767, assets: [], root: node("body", "Seite") };
  expect(() => ensureRuntimeImage(p, ref)).toThrow("erneut auswählen");
});
