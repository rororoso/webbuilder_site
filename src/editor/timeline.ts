import { find, node, pageList, parentOf, textOf, uid, walk, type Project, type WebNode } from "../shared/model";
import { css, escapeHtml, htmlNode } from "../serialization/render";

export interface TimelineTarget { page: string; id: string; label: string }
export interface TimelineStation { key: string; year: string; title: string; description: string; item: WebNode; panel: WebNode }
const hasClass = (n: WebNode, name: string) => (n.attrs.class || "").split(/\s+/).includes(name);
const descendant = (n: WebNode, test: (n: WebNode) => boolean) => {
  let result: WebNode | undefined;
  walk(n, (child) => { if (!result && test(child)) result = child; });
  return result;
};
const plain = (n: WebNode, value: string) => { n.text = value; n.children = []; };
const descriptionNodes = (panel: WebNode) => panel.children.filter((n) => n.tag === "p" && !hasClass(n, "tl-panel__kicker"));

export function listTimelines(project: Project): TimelineTarget[] {
  const result: TimelineTarget[] = [];
  for (const page of pageList(project)) walk(page.root, (n) => {
    if ("data-timeline" in n.attrs && readTimeline(page.root, n.id).length) {
      result.push({ page: page.path, id: n.id, label: /verein/i.test(page.path) ? "Vereinsgeschichte – Zeitstrahl" : page.title + " – Zeitstrahl" });
    }
  });
  return result;
}

export function readTimeline(root: WebNode, id: string): TimelineStation[] {
  const timeline = find(root, id);
  const list = timeline && descendant(timeline, (n) => hasClass(n, "track__stops"));
  if (!timeline || !list) return [];
  const stations: TimelineStation[] = [];
  for (const item of list.children.filter((n) => n.tag === "li")) {
    const tab = descendant(item, (n) => hasClass(n, "stop"));
    const panel = tab && descendant(timeline, (n) => !!tab.attrs["aria-controls"] && n.attrs.id === tab.attrs["aria-controls"] && hasClass(n, "tl-panel"));
    const heading = panel && descendant(panel, (n) => n.tag === "h3");
    const year = heading && descendant(heading, (n) => n.tag === "span");
    if (!tab || !panel || !heading || !year || !descendant(item, (n) => hasClass(n, "stop__year"))) return [];
    stations.push({ key: item.id, year: textOf(year).trim(), title: textOf(heading).replace(textOf(year), "").trim(),
      description: descriptionNodes(panel).map(textOf).join("\n\n"), item: structuredClone(item), panel: structuredClone(panel) });
  }
  return stations;
}

export function timelineAt(root: WebNode, selected: string): string | undefined {
  let current = find(root, selected);
  while (current) {
    if ("data-timeline" in current.attrs) return current.id;
    current = parentOf(root, current.id);
  }
}

export function newStation(template: TimelineStation): TimelineStation {
  const copy = structuredClone(template);
  const renew = (root: WebNode) => walk(root, (n) => { n.id = uid(); if (n.attrs.id) n.attrs.id = "tl-" + n.id; });
  renew(copy.item); renew(copy.panel);
  copy.key = copy.item.id;
  copy.year = ""; copy.title = ""; copy.description = "";
  return copy;
}

export function timelineErrors(stations: TimelineStation[]): string[] {
  if (!stations.length) return ["Mindestens eine Station muss erhalten bleiben."];
  return stations.flatMap((s, i) => {
    const missing = [!s.year.trim() && "Jahr oder Zeitraum", !s.title.trim() && "Überschrift", !s.description.trim() && "Beschreibung"].filter(Boolean);
    return missing.length ? [`Station ${i + 1}: Bitte ${missing.join(", ")} ausfüllen.`] : [];
  });
}

/** Update the original HTML nodes, retaining the website's CSS and script hooks. */
export function writeTimeline(root: WebNode, id: string, stations: TimelineStation[], activeKey = stations[0]?.key): void {
  if (!stations.length) throw new Error("Mindestens eine Station muss erhalten bleiben.");
  const timeline = find(root, id);
  const list = timeline && descendant(timeline, (n) => hasClass(n, "track__stops"));
  const panels = timeline && descendant(timeline, (n) => hasClass(n, "tl-panels"));
  if (!timeline || !list || !panels) throw new Error("Der Zeitstrahl wurde nicht gefunden. Bitte erneut öffnen.");
  const items: WebNode[] = [], articles: WebNode[] = [];
  stations.forEach((station, index) => {
    const item = structuredClone(station.item), panel = structuredClone(station.panel);
    const tab = descendant(item, (n) => hasClass(n, "stop"))!;
    const yearLabel = descendant(item, (n) => hasClass(n, "stop__year"))!;
    const heading = descendant(panel, (n) => n.tag === "h3")!;
    const year = descendant(heading, (n) => n.tag === "span")!;
    const kicker = descendant(panel, (n) => hasClass(n, "tl-panel__kicker"));
    const selected = station.key === activeKey;
    tab.attrs.id ||= "tl-tab-" + tab.id;
    panel.attrs.id ||= "tl-panel-" + panel.id;
    tab.attrs["aria-controls"] = panel.attrs.id;
    tab.attrs["aria-selected"] = String(selected); tab.attrs.tabindex = selected ? "0" : "-1";
    tab.attrs.class = (tab.attrs.class || "").split(/\s+/).filter((c) => !["is-past", "is-arrived"].includes(c)).join(" ");
    panel.attrs["aria-labelledby"] = tab.attrs.id;
    // Runtime scripts choose the initial panel on load, including after export.
    delete panel.attrs.hidden;
    if (textOf(yearLabel) !== station.year) plain(yearLabel, station.year);
    if (textOf(year).trim() !== station.year || textOf(heading).replace(textOf(year), "").trim() !== station.title) {
      plain(year, station.year);
      heading.text = ""; heading.children = [year, node("#text", "Überschrift", " " + station.title)];
    }
    if (kicker) { plain(kicker, `HALT ${String(index + 1).padStart(2, "0")} / ${stations.length}`); delete kicker.attrs["data-text"]; delete kicker.attrs["aria-label"]; }
    const descriptions = descriptionNodes(panel);
    if (descriptions.map(textOf).join("\n\n") !== station.description) {
      const paragraph = descriptions[0] || node("p", "Beschreibung");
      plain(paragraph, station.description);
      if (station.description.includes("\n")) paragraph.styles.base["white-space"] = "pre-line";
      const old = new Set(descriptions.map((n) => n.id));
      const position = panel.children.findIndex((n) => old.has(n.id));
      panel.children = panel.children.filter((n) => !old.has(n.id));
      panel.children.splice(position < 0 ? panel.children.length : position, 0, paragraph);
    }
    items.push(item); articles.push(panel);
  });
  list.children = items;
  const oldPanels = panels.children.filter((n) => hasClass(n, "tl-panel"));
  const start = panels.children.findIndex((n) => hasClass(n, "tl-panel"));
  panels.children = panels.children.filter((n) => !oldPanels.includes(n));
  panels.children.splice(start < 0 ? panels.children.length : start, 0, ...articles);
}

export function timelinePreview(project: Project, target: TimelineTarget, stations: TimelineStation[], selected: string): string {
  const page = pageList(project).find((p) => p.path === target.page)!;
  const root = structuredClone(page.root);
  writeTimeline(root, target.id, stations, selected);
  const timeline = find(root, target.id)!;
  const panel = stations.find((s) => s.key === selected)?.panel.id;
  walk(timeline, (n) => {
    if (hasClass(n, "tl-panel") && n.id !== panel) n.attrs.hidden = "";
  });
  // No scripts run in this isolated preview; the draft cannot start autoplay.
  const p = { ...project, ...page, root };
  const style = css(p).replace(/<\/style/gi, "<\\/style");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"><style>${style}\nbody{margin:0;padding:24px;min-height:100vh}.tl-panel p{white-space:pre-line}.tl-panel[hidden]{display:none!important}.track__stops{padding:0!important}.track{overflow-x:auto!important}*,*::before,*::after{animation:none!important;transition:none!important}</style></head><body class="${escapeHtml(page.root.attrs.class || "")}" data-page="${escapeHtml(page.root.attrs["data-page"] || "")}">${htmlNode(timeline, p)}</body></html>`;
}
