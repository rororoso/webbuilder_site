import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { catalog, newProject } from "../components/catalog";
import { find, walk, type WebNode, type Device, type Asset, type Project } from "../shared/model";
import type { ImportResult } from "../serialization/import";
import { useEditor } from "./store";
import { Canvas } from "../canvas/Canvas";
import {
  type CanvasControl,
  type CanvasHandlers,
  type DragPayload,
  type DropMode,
} from "../canvas/bridge";
import { Inspector } from "./Inspector";
import { CodexPanel } from "./CodexPanel";
import { ResourceEditor } from "./ResourceEditor";
import { TimelineEditor } from "./TimelineEditor";
import { GalleryEditor } from "./GalleryEditor";
import { galleryAt, listGalleries, type GalleryTarget } from "./gallery";
import { layerLabel } from "./layer-label";
import { listTimelines, timelineAt, type TimelineTarget } from "./timeline";
import { mediaLibrary } from "./media-library";
import { acceptsMedia, applyMedia, cropImage, type MediaAction } from "./media";
import { ImageDialog, ImageCropDialog, imageSource, type ImageCrop } from "./ImageTools";
import { ensureRuntimeImage, runtimeImageNode, type RuntimeImageRef } from "../serialization/runtime-images";
function Layer({
  node,
  depth = 0,
  drag,
}: {
  node: WebNode;
  depth?: number;
  drag: (p: DragPayload | null) => void;
}) {
  const { selected, select, move, insert, project } = useEditor();
  const [open, setOpen] = useState(true);
  if (node.tag === "#text") return null;
  const label = layerLabel(node);
  const dropMode = (e: {
    shiftKey: boolean;
    altKey: boolean;
    clientY: number;
    currentTarget: HTMLElement;
  }): DropMode => {
    if (node.tag === "body") return "inside";
    if (e.shiftKey) return "before";
    if (e.altKey) return "after";
    const r = e.currentTarget.getBoundingClientRect(),
      fraction = (e.clientY - r.top) / r.height;
    if (fraction < 0.25) return "before";
    if (fraction > 0.75) return "after";
    return [
      "main",
      "header",
      "footer",
      "nav",
      "section",
      "article",
      "aside",
      "div",
      "form",
      "label",
      "ul",
      "ol",
      "li",
      "figure",
    ].includes(node.tag)
      ? "inside"
      : fraction < 0.5
        ? "before"
        : "after";
  };
  return (
    <>
      <div
        className={"layer " + (selected === node.id ? "active" : "")}
        style={{ paddingLeft: 12 + depth * 15 }}
        draggable={node.id !== project.root.id}
        onDragStart={(e) => {
          e.stopPropagation();
          const payload: DragPayload = { type: "node", key: node.id };
          drag(payload);
          e.dataTransfer.setData("application/x-wwb", JSON.stringify(payload));
        }}
        onDragEnd={() => drag(null)}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.classList.add("drop-layer");
          e.currentTarget.dataset.drop = dropMode(e);
        }}
        onDragLeave={(e) => {
          e.currentTarget.classList.remove("drop-layer");
          delete e.currentTarget.dataset.drop;
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.classList.remove("drop-layer");
          delete e.currentTarget.dataset.drop;
          try {
            const data = JSON.parse(
              e.dataTransfer.getData("application/x-wwb"),
            ) as DragPayload;
            const mode = dropMode(e);
            if (data.type === "node") move(data.key, node.id, mode);
            else if (data.type === "component") insert(data.key, node.id, mode);
          } catch {
            /* Fremde Drag-Daten werden nicht übernommen. */
          }
          drag(null);
        }}
      >
        <button
          className="tree-toggle"
          aria-label={open ? "Ebene einklappen" : "Ebene ausklappen"}
          onClick={() => setOpen(!open)}
        >
          {node.children.some((n) => n.tag !== "#text")
            ? open
              ? "⌄"
              : "›"
            : "·"}
        </button>
        <button className="layer-select" title={label} onClick={() => select(node.id)}>
          <span className="tag-symbol">
            {node.tag === "body" ? "▣" : node.tag === "img" ? "▧" : "◇"}
          </span>
          {label}
        </button>
      </div>
      {open &&
        node.children.map((n) => (
          <Layer key={n.id} node={n} depth={depth + 1} drag={drag} />
        ))}
    </>
  );
}
export default function App() {
  const s = useEditor();
  const [tab, setTab] = useState("components"),
    [group, setGroup] = useState("Layout"),
    [query, setQuery] = useState(""),
    [preview, setPreview] = useState(false),
    [fullscreen, setFullscreen] = useState(false),
    [split, setSplit] = useState(false),
    [landscape, setLandscape] = useState(false),
    [syncScroll, setSyncScroll] = useState(false),
    [syncNav, setSyncNav] = useState(false),
    [computed, setComputed] = useState<Record<string, string>>({}),
    [toast, setToast] = useState(""),
    [busy, setBusy] = useState(""),
    [pendingImport, setPendingImport] = useState<ImportResult | null>(null),
    [help, setHelp] = useState(false),
    [resourcesOpen, setResourcesOpen] = useState(false),
    [codexOpen, setCodexOpen] = useState(false),
    [simple, setSimple] = useState(true),
    [guide, setGuide] = useState(true),
    [assetQuery, setAssetQuery] = useState(""),
    [assetTarget, setAssetTarget] = useState<MediaAction>("insert");
  const drag = useRef<DragPayload | null>(null),
    previewArea = useRef<HTMLElement>(null),
    bridges = useRef<(CanvasControl | null)[]>([null, null]),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [replacement, setReplacement] = useState<{
    asset: Asset; target: string; targetName: string; oldSource?: string; revision: number; page?: string; runtime?: RuntimeImageRef;
  } | null>(null);
  const [crop, setCrop] = useState<{
    target: string; project: Project; device: Device; revision: number; page?: string; runtime?: RuntimeImageRef;
  } | null>(null);
  const [runtimeSelection, setRuntimeSelection] = useState<RuntimeImageRef | null>(null);
  const [timeline, setTimeline] = useState<{ target: TimelineTarget; selected: string } | null>(null);
  const timelines = listTimelines(s.project);
  const activeTimeline = timelines.find((t) => t.page === (s.project.pagePath || "index.html"));
  const selectedTimeline = timelineAt(s.project.root, s.selected);
  const [gallery, setGallery] = useState<{ target: GalleryTarget; selected: string } | null>(null);
  const galleries = listGalleries(s.project);
  const activeGallery = galleries.find((g) => g.page === (s.project.pagePath || "index.html"));
  const selectedGallery = galleryAt(s.project.root, s.selected);
  const openGallery = (target: GalleryTarget, selected = s.selected) => {
    setPreview(false); setResourcesOpen(false); setTimeline(null); setGallery({ target, selected });
  };
  const openTimeline = (target: TimelineTarget, selected = s.selected) => {
    setPreview(false); setResourcesOpen(false); setGallery(null); setTimeline({ target, selected });
  };
  const notice = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 7000);
  }, []);
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === previewArea.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const openFullscreen = async () => {
    try { await previewArea.current?.requestFullscreen(); }
    catch { notice("Die Vollbildvorschau konnte nicht geöffnet werden. Bitte erneut versuchen."); }
  };
  const closeFullscreen = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); }
    catch { notice("Vollbild konnte nicht verlassen werden. Drücke Escape."); }
  };
  const [publication, setPublication] = useState<{
    baseUrl: string;
    token: string;
  } | null>(null);
  useEffect(() => {
    if (!s.project.source) {
      setPublication(null);
      return;
    }
    let active = true;
    window.desktop
      .publishPreview(s.project)
      .then((result) => {
        if (active) setPublication(result);
      })
      .catch((error) => {
        if (active)
          notice("Vorschau konnte nicht geladen werden: " + String(error));
      });
    return () => {
      active = false;
    };
  }, [s.revision, !!s.project.source, notice]);
  useEffect(() => {
    window.desktop.dirty(s.dirty);
    document.title =
      (s.dirty ? "● " : "") + s.project.title + " — WinWebBuilder";
  }, [s.dirty, s.project.title]);
  const task = async (label: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(label);
    try {
      await fn();
    } catch (error) {
      notice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy("");
    }
  };
  const save = (as = false) =>
    task("Projekt speichern", async () => {
      const { project, revision, filePath } = useEditor.getState();
      const path = await window.desktop.save(project, as || !filePath);
      if (path) {
        useEditor.getState().saved(path, revision);
        notice("Projekt gespeichert: " + path);
      }
    });
  const open = () =>
    task("Projekt öffnen", async () => {
      const result = await window.desktop.open();
      if (result) {
        s.load(result.project, result.path);
        notice("Projekt geöffnet.");
      }
    });
  const fresh = () =>
    task("Neues Projekt", async () => {
      if (await window.desktop.confirmDiscard()) {
        s.load(newProject());
        setPreview(false);
        notice("Neues Projekt angelegt.");
      }
    });
  const importPage = () =>
    task("HTML importieren", async () => {
      const result = await window.desktop.importHtml();
      if (!result) return;
      if (result.warnings.length) setPendingImport(result);
      else {
        useEditor.getState().load(result.project);
        useEditor.setState({ dirty: true });
        notice("HTML-Website importiert.");
      }
    });
  const exportPage = () =>
    task("Website exportieren", async () => {
      const path = await window.desktop.export(useEditor.getState().project);
      if (path) notice("Website exportiert: " + path);
    });
  const useAssets = (assets: Asset[], action: MediaAction, upload = false, target?: string, runtime?: RuntimeImageRef) => {
    const current = useEditor.getState();
    const runtimeTarget = runtime || (action === "replace" && runtimeSelection?.anchor === current.selected && runtimeSelection.page === (current.project.pagePath || "index.html") ? runtimeSelection : undefined);
    let selected = target || current.selected;
    current.change((p) => {
      if (upload) p.assets.push(...assets);
      if (runtimeTarget) selected = ensureRuntimeImage(p, runtimeTarget).id;
      selected = applyMedia(p, selected, current.device, assets, action);
    });
    current.select(selected);
    setRuntimeSelection(null);
    notice(action === "insert"
      ? `${assets.length === 1 ? "Datei eingefügt." : assets.length + " Dateien eingefügt."} Mit „Rückgängig“ kannst du den Schritt zurücknehmen.`
      : action === "replace" ? "Bild oder Video ersetzt. Größe und Position bleiben erhalten." : "Hintergrundbild gesetzt. Bei Bedarf rechts die Höhe des Bereichs anpassen.");
  };
  const requestReplacement = (assetId: string, target: string, runtime?: RuntimeImageRef) => {
    const current = useEditor.getState();
    const asset = current.project.assets.find((a) => a.id === assetId);
    const node = runtime ? runtimeImageNode(current.project, runtime) : find(current.project.root, target);
    if (!asset || !node || (runtime ? !asset.mime.startsWith("image/") : !acceptsMedia(current.project, target, asset.mime))) return;
    current.select(target);
    setCodexOpen(false);
    setRuntimeSelection(runtime || null);
    setReplacement({ asset, target, targetName: node.name, oldSource: runtime?.preview || imageSource(current.project, target), revision: current.revision, page: current.project.pagePath, runtime });
  };
  const openCrop = (target: string, runtime?: RuntimeImageRef) => {
    const current = useEditor.getState();
    const project = runtime ? structuredClone(current.project) : current.project;
    if (runtime) target = ensureRuntimeImage(project, runtime).id;
    if (find(project.root, target)?.tag !== "img") return;
    if (!runtime) current.select(target);
    setCrop({ target, project, device: current.device, revision: current.revision, page: current.project.pagePath, runtime });
  };
  const applyCrop = (value: ImageCrop) => {
    if (!crop) return;
    const current = useEditor.getState();
    setCrop(null);
    if (current.revision !== crop.revision || current.project.pagePath !== crop.page) {
      notice("Die Seite wurde inzwischen geändert. Bitte den Zuschnitt erneut öffnen.");
      return;
    }
    current.change((p) => {
      if (crop.runtime) ensureRuntimeImage(p, crop.runtime);
      cropImage(p, crop.target, crop.device, value);
    });
    current.select(crop.target);
    setRuntimeSelection(null);
    notice("Bildausschnitt übernommen. Die Originaldatei bleibt erhalten.");
  };
  const addAssets = (libraryOnly = false, action = assetTarget) =>
    task("Fotos laden und Varianten erstellen", async () => {
      const assets = await window.desktop.assets();
      if (assets.length) {
        if (libraryOnly) {
          useEditor.getState().change((p) => { p.assets.push(...assets); });
          notice(assets.length + " Datei(en) in der Sammlung. Zum Einfügen eine Datei anklicken.");
        } else useAssets(assets, action, true);
        setAssetTarget(action);
        setAssetQuery("");
        setTab("assets");
      }
    });
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (replacement || crop || resourcesOpen || timeline || gallery) return;
      const input = (event.target as HTMLElement).closest(
        'input,textarea,select,[contenteditable="true"]',
      );
      const ctrl = event.ctrlKey || event.metaKey;
      if (ctrl && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save(event.shiftKey);
        return;
      }
      if (input) return;
      if (ctrl) {
        const k = event.key.toLowerCase();
        if (["z", "y", "n", "o", "d"].includes(k)) event.preventDefault();
        if (k === "z") {
          if (event.shiftKey) s.redo();
          else s.undo();
        }
        if (k === "y") s.redo();
        if (k === "n") void fresh();
        if (k === "o") void open();
        if (k === "d") s.duplicate();
      }
      if (event.key === "Delete" && !preview) s.remove();
      if (event.key === "Escape" && !document.fullscreenElement) setPreview(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const handlers = (index: number): CanvasHandlers => ({
    page: (path) => useEditor.getState().switchPage(path),
    select: (id) => { setRuntimeSelection(null); s.select(id); },
    crop: openCrop,
    runtimeImage: (image, crop) => { setRuntimeSelection(image); if (crop) openCrop(image.anchor, image); },
    content: () => setResourcesOpen(true),
    timeline: (id) => { if (activeTimeline) openTimeline(activeTimeline, id); },
    gallery: (id) => {
      const target = galleries.find((g) => g.page === (s.project.pagePath || "index.html") && g.id === galleryAt(s.project.root, id));
      if (target) openGallery(target, id);
    },
    text: (id, content) =>
      s.change((p) => {
        const n = find(p.root, id);
        if (n) {
          n.text = content.text;
          n.children = content.children;
        }
      }),
    drop: (data, target, mode, image) => {
      if (data.type === "component") s.insert(data.key, target, mode);
      else if (data.type === "node") s.move(data.key, target, mode);
      else if (data.type === "asset") requestReplacement(data.key, target, image);
    },
    drag: (payload) => {
      drag.current = payload;
    },
    getDrag: () => drag.current,
    computed: (values) => {
      if (index === 0)
        setComputed((old) =>
          JSON.stringify(old) === JSON.stringify(values) ? old : values,
        );
    },
    scroll: (ratio) => {
      if (syncScroll && split) bridges.current[1 - index]?.scrollTo(ratio);
    },
    nav: (id, isOpen) => {
      if (syncNav && split) bridges.current[1 - index]?.setNav(id, isOpen);
    },
    link: (url) => {
      void window.desktop.external(url).catch((error) => notice(String(error)));
    },
    notice,
    shortcut: (key, ctrl, shift) => {
      if (replacement || crop || resourcesOpen || timeline || gallery) return;
      const k = key.toLowerCase();
      if (ctrl && k === "s") void save(shift);
      if (ctrl && k === "o") void open();
      if (ctrl && k === "n") void fresh();
      if (!preview) {
        if (ctrl && k === "z") {
          if (shift) s.redo();
          else s.undo();
        }
        if (ctrl && k === "y") s.redo();
        if (ctrl && k === "d") s.duplicate();
        if (key === "Delete") s.remove();
      }
      if (key === "Escape") setPreview(false);
    },
  });
  let count = 0;
  walk(s.project.root, (n) => {
    if (n.tag !== "#text") count++;
  });
  const widths: Record<Device, number> = {
    base: 1200,
    tablet: 768,
    mobile: landscape ? 667 : 375,
  };
  const pickMedia = (background = false) => {
    setAssetTarget(background ? "background" : "replace");
    setAssetQuery("");
    setTab("assets");
  };
  const selectedRuntime = runtimeSelection?.anchor === s.selected && runtimeSelection?.page === (s.project.pagePath || "index.html") ? runtimeSelection : undefined;
  const selectedNode = selectedRuntime ? runtimeImageNode(s.project, selectedRuntime) : find(s.project.root, s.selected);
  const media = useMemo(() => mediaLibrary(s.project.assets), [s.project.assets]);
  const visibleMedia = useMemo(() => mediaLibrary(s.project.assets, assetQuery), [s.project.assets, assetQuery]);
  const canReplace = !!selectedRuntime || ["image/png", "video/mp4"].some((mime) => acceptsMedia(s.project, s.selected, mime));
  const effectiveAction = assetTarget === "replace" && !canReplace ? "insert" : assetTarget;
  return (
    <div className={"app " + (simple ? "simple-mode " : "") + (preview ? "preview-mode" : "")}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">
            w<span>•</span>
          </span>
          <div>
            WinWebBuilder<small>DEIN WEB. DEIN WERKZEUG.</small>
          </div>
        </div>
        <div className="project-heading">
          <span className="project-icon">▤</span>
          <strong>{s.project.title}</strong>
          {!!s.project.pages?.length && (
            <select
              className="page-select"
              aria-label="Projektseite"
              value={s.project.pagePath}
              onChange={(e) => s.switchPage(e.target.value)}
            >
              {s.project.pages.map((page) => (
                <option key={page.path} value={page.path}>
                  {page.path}
                </option>
              ))}
            </select>
          )}
          <span className={"save-state " + (s.dirty ? "unsaved" : "")}>
            {s.dirty ? "Ungespeichert" : "Gespeichert"}
          </span>
        </div>
        <button
          onClick={() => setHelp(true)}
          className="help-button"
          aria-label="Hilfe"
        >
          ?
        </button>
        <button
          className="primary export-button"
          title="Fertige Website-Dateien erstellen, die du anschließend auf einen Webserver laden kannst"
          disabled={!!busy}
          onClick={() => void exportPage()}
        >
          ↗ Website exportieren
        </button>
      </header>
      <div className="toolbar">
        <div className="tool-actions">
          <button disabled={!!busy} onClick={() => void fresh()} title="Strg+N">
            ＋ Neu
          </button>
          <button disabled={!!busy} onClick={() => void open()} title="Ein gespeichertes WinWebBuilder-Projekt (.wwb) weiterbearbeiten · Strg+O">
            Öffnen
          </button>
          <button disabled={!!busy} onClick={() => void save()} title="Projekt mit allen Bildern zum Weiterarbeiten sichern · Strg+S">
            Speichern
          </button>
          <button disabled={!!busy} onClick={() => void save(true)}>
            Speichern unter
          </button>
          <button disabled={!!busy} onClick={() => void importPage()} title="Eine vorhandene Website laden: die HTML-Startdatei auswählen, zum Beispiel index.html">
            HTML importieren
          </button>
          {s.project.source && <button disabled={!!busy} onClick={() => setResourcesOpen(true)}>Events bearbeiten</button>}
          {activeTimeline && <button disabled={!!busy} onClick={() => openTimeline(activeTimeline)}>Zeitstrahl bearbeiten</button>}
          {!!galleries.length && <button disabled={!!busy} onClick={() => openGallery(activeGallery || galleries[0])}>Fotogalerie bearbeiten</button>}
          <i />
          <button
            aria-label="Rückgängig"
            title="Letzten Schritt rückgängig machen (Strg+Z)"
            disabled={!s.past.length || preview}
            onClick={s.undo}
          >
            ↶ {simple && "Rückgängig"}
          </button>
          <button
            aria-label="Wiederholen"
            title="Rückgängig gemachten Schritt wiederholen (Strg+Y)"
            disabled={!s.future.length || preview}
            onClick={s.redo}
          >
            ↷
          </button>
        </div>
        <div className="viewport-controls">
          {(["base", "tablet", "mobile"] as const).map((d, i) => (
            <button
              key={d}
              className={s.device === d ? "active" : ""}
              onClick={() => s.setDevice(d)}
            >
              {["▰ Desktop", "▯ Tablet", "▯ Mobil"][i]}
            </button>
          ))}
          {s.device === "mobile" && (
            <button
              aria-label="Mobil drehen"
              onClick={() => setLandscape(!landscape)}
            >
              ↻
            </button>
          )}
        </div>
        <div className="view-actions">
          <button aria-pressed={!simple} onClick={() => setSimple(!simple)} title="Technische Einstellungen ein- oder ausblenden">
            {simple ? "Erweiterte Bedienung" : "Einfache Bedienung"}
          </button>
          <button
            aria-pressed={codexOpen}
            className={codexOpen ? "active" : ""}
            onClick={() => setCodexOpen(!codexOpen)}
          >
            ✳ KI-Chat
          </button>
          <button
            aria-pressed={split}
            className={split ? "active" : ""}
            onClick={() => setSplit(!split)}
          >
            ◫ Vergleich
          </button>
          <button
            aria-pressed={preview}
            className={preview ? "active" : ""}
            onClick={() => setPreview(!preview)}
          >
            {preview ? "✎ Bearbeiten" : "▷ Vorschau"}
          </button>
          {preview && <button onClick={() => void openFullscreen()} title="Vorschau bildschirmfüllend öffnen · Escape zum Verlassen">Vollbild öffnen</button>}
        </div>
      </div>
      <div className="workspace">
        {!preview && (
          <aside className="sidebar">
            <div className="sidebar-tabs">
              {[
                ["components", "Bausteine"],
                ["layers", "Ebenen"],
                ["assets", "Medien"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  className={tab === id ? "active" : ""}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === "components" && (
              <>
                <div className="palette-heading">
                  <h2>Mach es zu deiner Seite.</h2>
                  <p>Bausteine ziehen oder zum Einfügen anklicken.</p>
                  <button className="primary wide-button" disabled={!!busy} onClick={() => void addAssets(false, "insert")}>
                    ＋ Bild hinzufügen
                  </button>
                  <input
                    aria-label="Bausteine suchen"
                    placeholder="⌕  Bausteine suchen …"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <div className="category-tabs">
                  {["Layout", "Inhalte", "Formulare", "Vorlagen"].map((g) => (
                    <button
                      key={g}
                      className={group === g ? "active" : ""}
                      onClick={() => {
                        setGroup(g);
                        setQuery("");
                      }}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <div className="component-grid">
                  {catalog
                    .filter((c) =>
                      query
                        ? c.label.toLowerCase().includes(query.toLowerCase())
                        : c.group === group,
                    )
                    .map((c, i) => (
                      <button
                        draggable
                        key={c.key}
                        data-component={c.key}
                        onClick={() => c.key === "img" ? void addAssets(false, "insert") : s.insert(c.key)}
                        onDragStart={(e) => {
                          const payload: DragPayload = {
                            type: "component",
                            key: c.key,
                          };
                          drag.current = payload;
                          e.dataTransfer.setData(
                            "application/x-wwb",
                            JSON.stringify(payload),
                          );
                          e.dataTransfer.effectAllowed = "copy";
                        }}
                        onDragEnd={() => {
                          drag.current = null;
                        }}
                        className="component"
                      >
                        <span
                          className={"component-preview variant-" + (i % 4)}
                        >
                          {c.key.startsWith("grid") ? (
                            <span
                              className="grid-preview"
                              style={{
                                gridTemplateColumns: `repeat(${c.key.slice(-1)}, 1fr)`,
                              }}
                            >
                              {Array.from(
                                { length: Number(c.key.slice(-1)) },
                                (_, k) => (
                                  <i key={k} />
                                ),
                              )}
                            </span>
                          ) : c.key === "p" ? (
                            "≡"
                          ) : /^h\d/.test(c.key) ? (
                            c.key.toUpperCase()
                          ) : c.key === "img" ? (
                            "▧"
                          ) : c.key === "button" ? (
                            "[ Button ]"
                          ) : c.group === "Formulare" ? (
                            "▤"
                          ) : c.key === "flex" ? (
                            "▥"
                          ) : (
                            "▱"
                          )}
                        </span>
                        <strong>{c.label}</strong>
                        <small>＋ Einfügen</small>
                      </button>
                    ))}
                </div>
                <div className="sidebar-tip">
                  <span>✧</span>
                  <p>
                    <strong>Für jeden Bildschirm.</strong>
                    <br />
                    Wechsle zu Mobil, um Styles gezielt für kleine Displays
                    anzupassen.
                  </p>
                </div>
              </>
            )}
            {tab === "layers" && (
              <>
                <div className="palette-heading">
                  <h2>Deine Seitenstruktur</h2>
                  <p>Ziehen: oben davor · Mitte hinein · unten danach.</p>
                </div>
                <div className="layer-tree">
                  <Layer
                    node={s.project.root}
                    drag={(p) => {
                      drag.current = p;
                    }}
                  />
                </div>
              </>
            )}
            {tab === "assets" && (
              <>
                <div className="palette-heading">
                  <h2>Deine Medien</h2>
                  <p>Neue Fotos werden automatisch für schnelle Ladezeiten optimiert. Jedes Bild erscheint hier nur einmal.</p>
                  <p>Ziehe ein Bild auf ein Bild auf deiner Seite, um es nach Bestätigung zu ersetzen.</p>
                  <button
                    className="primary wide-button"
                    disabled={!!busy}
                    onClick={() => void addAssets(false, effectiveAction)}
                  >
                    {effectiveAction === "insert" ? "＋ Vom Computer einfügen" : effectiveAction === "replace" ? "Datei zum Ersetzen wählen" : "Hintergrund vom Computer wählen"}
                  </button>
                  <button className="wide-button" disabled={!!busy} onClick={() => void addAssets(true, effectiveAction)}>Nur in Sammlung laden</button>
                </div>
                <label className="media-action">
                  Was möchtest du tun?
                  <select aria-label="Bildaktion" value={effectiveAction} onChange={(e) => setAssetTarget(e.target.value as MediaAction)}>
                    <option value="insert">Neu einfügen</option>
                    <option value="replace" disabled={!canReplace}>Ausgewähltes Bild / Video ersetzen</option>
                    <option value="background">Als Hintergrund verwenden</option>
                  </select>
                </label>
                <p className="media-target">{effectiveAction === "insert" ? "Einfügen bei: " : "Ausgewählt: "}<strong>{selectedNode?.name || "Seite"}</strong><br />
                  {effectiveAction === "insert" ? "Neue Bilder erscheinen im ausgewählten Bereich oder nach dem ausgewählten Element." : effectiveAction === "replace" ? "Eine Datei wählen. Größe und Position bleiben erhalten." : `Eine Bilddatei wählen. Gilt für ${s.device === "base" ? "alle Geräte ohne eigene Einstellung" : s.device === "mobile" ? "Mobilgeräte" : "Tablets"}.`}
                </p>
                <label className="media-search">In der Sammlung suchen
                  <input aria-label="Medien suchen" placeholder="Dateiname …" value={assetQuery} onChange={(e) => setAssetQuery(e.target.value)} />
                </label>
                <div className="asset-list">
                  {visibleMedia
                    .map(({ asset: a }) => (
                      <button
                        className="asset-card"
                        key={a.id}
                        disabled={!!busy}
                        draggable={!busy}
                        onDragStart={(e) => {
                          const payload: DragPayload = { type: "asset", key: a.id };
                          drag.current = payload;
                          e.dataTransfer.setData("application/x-wwb", JSON.stringify(payload));
                          e.dataTransfer.effectAllowed = "copy";
                        }}
                        onDragEnd={() => { drag.current = null; }}
                        onClick={() => void task("Medium verwenden", async () => useAssets([a], effectiveAction))}
                      >
                        {a.mime.startsWith("image/") ? (
                          <img src={`data:${a.mime};base64,${a.data}`} alt="" draggable={false} />
                        ) : (
                          <span>▷ Video</span>
                        )}
                        <strong>{a.name}</strong>
                        <small>{effectiveAction === "insert" ? "Anklicken: neu einfügen" : effectiveAction === "replace" ? "Anklicken: Auswahl ersetzen" : "Anklicken: als Hintergrund setzen"}</small>
                        <small>Auf ein Bild ziehen: ersetzen …</small>
                      </button>
                    ))}
                  {!visibleMedia.length && (
                    <p className="empty-note">
                      {media.length ? "Keine passende Datei gefunden. Versuche einen anderen Suchbegriff." : "Noch keine Bilder oder Videos. Oben „Vom Computer einfügen“ wählen. Du kannst auch mehrere Dateien gleichzeitig auswählen."}
                    </p>
                  )}
                </div>
              </>
            )}
          </aside>
        )}
        <main className="canvas-workspace" ref={previewArea}>
          {fullscreen && <div className="fullscreen-toolbar">
            <span>Vorschau · Escape zum Verlassen</span>
            <button onClick={() => void closeFullscreen()}>Vollbild verlassen</button>
          </div>}
          <div className="workspace-heading">
            <div>
              <span className="eyebrow">
                {preview ? "VORSCHAU" : "ARBEITSFLÄCHE"}
              </span>
              <h1>
                {split
                  ? "Zwei Ansichten. Eine Website."
                  : preview
                    ? "Deine Website in Aktion."
                    : "Hier nimmt deine Idee Form an."}
              </h1>
            </div>
            <span className="canvas-mode">
              {preview ? "Interaktiv" : "Visueller Editor"}
            </span>
          </div>
          {simple && !preview && (
            <div className="beginner-guide">
              <div className="quick-actions">
                <button disabled={!!busy} onClick={() => void addAssets(false, "insert")}>＋ Bild hinzufügen</button>
                <button onClick={() => setGuide(!guide)} aria-expanded={guide}>{guide ? "Tipps ausblenden" : "Erste Schritte anzeigen"}</button>
              </div>
              {guide && <p><strong>So geht’s:</strong> Klicke auf einen Text oder ein Bild auf deiner Seite. Rechts kannst du es ändern. Texte lassen sich auch per Doppelklick bearbeiten. „Speichern“ sichert dein Projekt zum Weiterarbeiten; „Website exportieren“ erstellt die fertigen Website-Dateien.</p>}
            </div>
          )}
          {!preview && selectedTimeline && activeTimeline && <div className="image-context-tools" role="group" aria-label="Aktionen für den Zeitstrahl"><strong>Zeitstrahl ausgewählt</strong><button className="primary" onClick={() => openTimeline(activeTimeline)}>Ausgewählte Station bearbeiten</button><span>Stationen, Reihenfolge und Texte gemeinsam bearbeiten.</span></div>}
          {!preview && selectedGallery && activeGallery && <div className="image-context-tools" role="group" aria-label="Aktionen für die Fotogalerie"><strong>Fotoalbum ausgewählt</strong><button className="primary" onClick={() => openGallery(activeGallery)}>Ausgewähltes Album bearbeiten</button><span>Eventalben, Fotos und Reihenfolge gemeinsam bearbeiten.</span></div>}
          {!preview && selectedNode?.tag === "img" && (
            <div className="image-context-tools" role="group" aria-label="Aktionen für ausgewähltes Bild">
              <strong>Bild ausgewählt: {selectedNode.name}</strong>
              <button className="primary" onClick={() => openCrop(s.selected, selectedRuntime)}>Bild zuschneiden</button>
              <button onClick={() => { setCodexOpen(false); pickMedia(); }}>Anderes Bild wählen</button>
              <span>Tipp: Ein Doppelklick auf ein Bild öffnet den Zuschnitt.</span>
            </div>
          )}
          {split && (
            <div className="sync-options">
              <label>
                <input
                  type="checkbox"
                  checked={syncScroll}
                  onChange={(e) => setSyncScroll(e.target.checked)}
                />{" "}
                Scrollen synchronisieren
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={syncNav}
                  onChange={(e) => setSyncNav(e.target.checked)}
                />{" "}
                Navigation synchronisieren
              </label>
              <button onClick={() => setLandscape(!landscape)}>
                Mobil {landscape ? "hochkant" : "quer"}
              </button>
            </div>
          )}
          <div className={"canvases " + (split ? "split" : "")}>
            <Canvas
              project={s.project}
              selected={s.selected}
              width={split ? 1200 : widths[s.device]}
              preview={preview}
              fullscreen={fullscreen}
              fluid={fullscreen && !split && s.device === "base"}
              publication={publication}
              handlers={handlers(0)}
              onBridge={(b) => {
                bridges.current[0] = b;
              }}
              label={
                split || s.device === "base"
                  ? "Desktop"
                  : s.device === "tablet"
                    ? "Tablet"
                    : "Mobil"
              }
            />
            {split && (
              <Canvas
                project={s.project}
                selected={s.selected}
                width={landscape ? 667 : 375}
                preview={preview}
                fullscreen={fullscreen}
                publication={publication}
                handlers={handlers(1)}
                onBridge={(b) => {
                  bridges.current[1] = b;
                }}
                label="Mobil"
              />
            )}
          </div>
          <p className="workspace-footnote">
            {preview
              ? "Teste Links, Formulare und Menüs. Mit „Bearbeiten“ kommst du zurück."
              : "Doppelklick zum Textbearbeiten · Ziehen zum Verschieben · Strg+Z zum Rückgängigmachen"}
          </p>
        </main>
        {!preview && !codexOpen && (
          <Inspector computed={computed} onAssets={pickMedia} simple={simple} onCrop={() => openCrop(s.selected, selectedRuntime)} runtimeImage={selectedRuntime} onContent={() => setResourcesOpen(true)} />
        )}
        <CodexPanel visible={codexOpen} onClose={() => setCodexOpen(false)} />
      </div>
      <footer className="statusbar">
        <span>
          <span className="status-dot" />
          {busy || "Lokal. Offline. Bereit."}
        </span>
        <span>
          {count} Elemente · {s.project.assets.length}{" "}
          {s.project.source ? "Ressourcen" : "Medien"}
        </span>
        <span>
          {s.filePath || "Neues Projekt"}
          {s.dirty ? " •" : ""}
        </span>
            <span>WinWebBuilder 1.8.0</span>
      </footer>
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button onClick={() => setToast("")} aria-label="Meldung schließen">
            ×
          </button>
        </div>
      )}
      {pendingImport && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Importbericht"
          >
            <span className="eyebrow">HTML-IMPORT</span>
            <h2>Diese Inhalte brauchen Aufmerksamkeit.</h2>
            <p>
              Die einfache HTML-Struktur wird bearbeitbar übernommen. Folgende
              Inhalte konnten nicht vollständig übernommen werden:
            </p>
            <ul>
              {pendingImport.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            <div className="modal-actions">
              <button onClick={() => setPendingImport(null)}>Abbrechen</button>
              <button
                className="primary"
                onClick={() => {
                  s.load(pendingImport.project);
                  useEditor.setState({ dirty: true });
                  setPendingImport(null);
                  notice(
                    "Website mit den angezeigten Einschränkungen importiert.",
                  );
                }}
              >
                Reduzierten Import übernehmen
              </button>
            </div>
          </section>
        </div>
      )}
      {resourcesOpen && <ResourceEditor onClose={() => setResourcesOpen(false)} onTimeline={openTimeline} onGallery={openGallery} />}
      {gallery && <GalleryEditor target={gallery.target} selectedNode={gallery.selected} onClose={() => setGallery(null)} onApplied={() => {
        if ((useEditor.getState().project.pagePath || "index.html") === gallery.target.page) useEditor.getState().select(gallery.target.id);
        setGallery(null); notice("Fotogalerie übernommen. Mit „Rückgängig“ kannst du alle Änderungen dieses Entwurfs zurücknehmen.");
      }} />}
      {timeline && <TimelineEditor target={timeline.target} selectedNode={timeline.selected} onClose={() => setTimeline(null)} onApplied={() => {
        if ((useEditor.getState().project.pagePath || "index.html") === timeline.target.page) useEditor.getState().select(timeline.target.id);
        setTimeline(null); notice("Zeitstrahl übernommen. Mit „Rückgängig“ kannst du alle Änderungen dieses Entwurfs zurücknehmen.");
      }} />}
      {replacement && <ImageDialog title={replacement.asset.mime.startsWith("image/") ? "Bild ersetzen?" : "Video ersetzen?"} onClose={() => setReplacement(null)}>
        <p>„{replacement.targetName}“ durch „{replacement.asset.name}“ ersetzen? Größe, Position und Beschreibung bleiben erhalten.</p>
        <div className="replacement-preview">
          <div><strong>Bisheriges Bild</strong>{replacement.oldSource ? <img src={replacement.oldSource} alt="Bisheriges Bild" /> : <p>{replacement.targetName}</p>}</div>
          <div><strong>Neues Bild</strong>{replacement.asset.mime.startsWith("image/") ? <img src={`data:${replacement.asset.mime};base64,${replacement.asset.data}`} alt="Neues Bild" /> : <p>{replacement.asset.name}</p>}</div>
        </div>
        <div className="modal-actions">
          <button autoFocus onClick={() => setReplacement(null)}>Abbrechen</button>
          <button className="primary" onClick={() => {
            const current = useEditor.getState();
            setReplacement(null);
            if (current.revision !== replacement.revision || current.project.pagePath !== replacement.page) {
              notice("Die Seite wurde inzwischen geändert. Bitte das Bild erneut auf die gewünschte Stelle ziehen.");
              return;
            }
            void task("Medium ersetzen", async () => useAssets([replacement.asset], "replace", false, replacement.target, replacement.runtime));
          }}>Ja, ersetzen</button>
        </div>
      </ImageDialog>}
      {crop && <ImageCropDialog project={crop.project} target={crop.target} device={crop.device} onClose={() => setCrop(null)} onApply={applyCrop} />}
      {help && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Hilfe"
          >
            <span className="eyebrow">WILLKOMMEN BEI WINWEBBUILDER</span>
            <h2>Von der Idee zur eigenen Website.</h2>
            <ol>
              <li>
                Bausteine anklicken oder an die gewünschte Position ziehen.
              </li>
              <li>
                Element auswählen und Eigenschaften rechts bearbeiten. Texte per
                Doppelklick ändern.
              </li>
              <li>
                „Bild hinzufügen“ öffnet deine Dateien und fügt die Auswahl direkt ein. Zum Austauschen zuerst ein Bild auf der Seite anklicken und rechts „Bild ersetzen“ wählen. In der Sammlung kannst du zwischen Einfügen, Ersetzen und Hintergrund wählen.
              </li>
              <li>
                Die einfache Bedienung zeigt die wichtigsten Einstellungen. Zahlen bei Größe und Abständen werden als Pixel übernommen. „Erweiterte Bedienung“ zeigt alle technischen Optionen. Tablet oder Mobil wählen, um das Aussehen nur dort anzupassen; ↺ setzt den Wert zurück.
              </li>
              <li>
                Im Vergleich Desktop und Mobil gleichzeitig prüfen. Die Vorschau
                aktiviert Menüs und Links.
              </li>
              <li>
                Als .wwb speichern, um später weiterzuarbeiten. Der HTML-Export
                enthält die fertige Website mit lokalen Medien.
              </li>
            </ol>
            <p>
              Strg+S: speichern · Strg+Z/Y: Rückgängig/Wiederholen · Strg+D: duplizieren ·
              Entf: löschen. Formulare benötigen zum Versand einen
              Server-Endpunkt oder ein Mailprogramm. Importierte Skripte laufen
              in der Vorschau. Unter „Events bearbeiten“ lassen sich Event-Daten,
              Skripte und Styles bearbeiten.
            </p>
            <button className="primary" onClick={() => setHelp(false)}>
              Los geht’s
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
