import { expect, it } from "vitest";
import { importHtml } from "../src/serialization/import";
import { exportFiles } from "../src/serialization/render";
import { find, pageList, validateProject, walk } from "../src/shared/model";
import { useEditor } from "../src/editor/store";
import { listTimelines, newStation, readTimeline, timelineAt, timelineErrors, timelinePreview, writeTimeline } from "../src/editor/timeline";

const fixture = `<html lang="de"><head><title>Verein</title></head><body><p id="outside">Unverändert</p><div data-timeline><div data-track><ol class="track__stops" role="tablist">${["Anfang 90er", "1993", "Heute"].map((year, i) => `<li><button class="stop" id="tab-${i}" aria-controls="panel-${i}" aria-selected="${i === 0}"><span class="stop__dot"></span><span class="stop__year">${year}</span></button></li>`).join("")}</ol><span class="track__train"></span></div><div class="tl-panels"><p data-tl-next-label></p>${["Anfang 90er", "1993", "Heute"].map((year, i) => `<article class="tl-panel" id="panel-${i}" aria-labelledby="tab-${i}"><p class="tl-panel__kicker">HALT 0${i + 1} / 3</p><h3><span>${year}</span> Titel ${i}</h3><p>Text mit <strong>Formatierung</strong> ${i}.</p></article>`).join("")}</div></div></body></html>`;
const io = { text: async () => "", asset: async () => { throw new Error("unexpected asset"); } };
const imported = async () => (await importHtml(fixture, io, "verein.html")).project;

it("recognizes timeline stations and their selected descendants without executing website scripts", async () => {
  const project = await imported();
  const target = listTimelines(project)[0];
  expect(target.label).toBe("Vereinsgeschichte – Zeitstrahl");
  const stations = readTimeline(project.root, target.id);
  expect(stations.map((s) => s.year)).toEqual(["Anfang 90er", "1993", "Heute"]);
  expect(stations[1].title).toBe("Titel 1");
  expect(stations[1].description).toBe("Text mit Formatierung 1.");
  expect(timelineAt(project.root, stations[1].panel.children[1].id)).toBe(target.id);
  expect(timelineAt(project.root, project.root.id)).toBeUndefined();
});

it("adds and reorders stations with unique IDs and consistent HTML references and counters", async () => {
  const project = await imported(), target = listTimelines(project)[0];
  const before = readTimeline(project.root, target.id);
  const added = { ...newStation(before[0]), year: "2027", title: '<Neues> & "Mehr"', description: "Erste Zeile\nZweite Zeile" };
  const edited = [{ ...before[1], year: "Frühjahr 1993", title: "Gegründet" }, added, before[0], before[2]];
  writeTimeline(project.root, target.id, edited);
  expect(() => validateProject(project)).not.toThrow();
  const ids: string[] = [];
  walk(project.root, (n) => { if (n.attrs.id) ids.push(n.attrs.id); });
  expect(new Set(ids).size).toBe(ids.length);
  const stations = readTimeline(project.root, target.id);
  expect(stations.map((s) => s.year)).toEqual(["Frühjahr 1993", "2027", "Anfang 90er", "Heute"]);
  const html = exportFiles(project)["verein.html"];
  expect(html).toContain("HALT 02 / 4");
  expect(html).toContain("&lt;Neues&gt; &amp; &quot;Mehr&quot;");
  expect(html).toContain("Text mit <strong>Formatierung</strong> 0.");
  expect(html).toContain('id="outside">Unverändert</p>');
  for (const station of stations) {
    const tab = station.item.children.find((n) => n.tag === "button")!;
    expect(tab.attrs["aria-controls"]).toBe(station.panel.attrs.id);
    expect(station.panel.attrs["aria-labelledby"]).toBe(tab.attrs.id);
  }
  const roundtrip = (await importHtml(html, io, "verein.html")).project;
  expect(readTimeline(roundtrip.root, listTimelines(roundtrip)[0].id).map((s) => s.description)).toEqual(edited.map((s) => s.description));
});

it("updates an inactive page as one undoable change and preserves other page content", async () => {
  const project = await imported(), target = listTimelines(project)[0];
  const home = (await importHtml('<html><body><h1>Startseite</h1></body></html>', io)).project;
  home.pages = [pageList(home)[0], pageList(project)[0]];
  useEditor.getState().load(home);
  const original = JSON.stringify(home.root);
  const rows = readTimeline(project.root, target.id);
  const saved = JSON.stringify(useEditor.getState().project);
  useEditor.getState().change((p) => writeTimeline(pageList(p).find((page) => page.path === "verein.html")!.root, target.id, [rows[2]]));
  expect(JSON.stringify(useEditor.getState().project.root)).toBe(original);
  expect(exportFiles(useEditor.getState().project)["verein.html"]).toContain("HALT 01 / 1");
  expect(listTimelines(useEditor.getState().project)).toHaveLength(1);
  useEditor.getState().undo();
  expect(JSON.stringify(useEditor.getState().project)).toBe(saved);
  useEditor.getState().redo();
  const page = pageList(useEditor.getState().project).find((p) => p.path === "verein.html")!;
  expect(readTimeline(page.root, target.id)).toHaveLength(1);
});

it("validates empty stations, rejects removing the last station and safely previews unsaved content", async () => {
  const project = await imported(), target = listTimelines(project)[0];
  const rows = readTimeline(project.root, target.id);
  const baseline = JSON.stringify(project);
  expect(timelineErrors([newStation(rows[0])])[0]).toContain("Jahr oder Zeitraum, Überschrift, Beschreibung");
  expect(() => writeTimeline(project.root, target.id, [])).toThrow("Mindestens eine Station");
  rows[1].title = "</h3><script>alert(1)</script>";
  const preview = timelinePreview(project, target, rows, rows[1].key);
  expect(preview).toContain("default-src 'none'");
  expect(preview).toContain("&lt;script&gt;");
  expect(preview).toContain('aria-selected="true"');
  expect(JSON.stringify(project)).toBe(baseline);
  expect(find(project.root, target.id)).toBeDefined();
});
