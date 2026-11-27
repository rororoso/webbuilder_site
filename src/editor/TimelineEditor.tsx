import { useEffect, useMemo, useRef, useState } from "react";
import { pageList } from "../shared/model";
import { useEditor } from "./store";
import { newStation, readTimeline, timelineErrors, timelinePreview, writeTimeline, type TimelineStation, type TimelineTarget } from "./timeline";

export function TimelineEditor({ target, selectedNode, onClose, onApplied }: {
  target: TimelineTarget; selectedNode: string; onClose: () => void; onApplied: () => void;
}) {
  const [baseline] = useState(() => {
    const state = useEditor.getState();
    const page = pageList(state.project).find((p) => p.path === target.page)!;
    return { project: state.project, revision: state.revision, stations: readTimeline(page.root, target.id) };
  });
  const [stations, setStations] = useState(baseline.stations);
  const [selected, setSelected] = useState(() => baseline.stations.find((s) => {
    const contains = (n: TimelineStation["item"]): boolean => n.id === selectedNode || n.children.some(contains);
    return contains(s.item) || contains(s.panel);
  })?.key || baseline.stations[0].key);
  const [past, setPast] = useState<TimelineStation[][]>([]);
  const [future, setFuture] = useState<TimelineStation[][]>([]);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [discard, setDiscard] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const yearInput = useRef<HTMLInputElement>(null);
  const dragging = useRef<string | null>(null);
  const index = stations.findIndex((s) => s.key === selected);
  const station = stations[index];
  const values = (rows: TimelineStation[]) => JSON.stringify(rows.map(({ key, year, title, description }) => ({ key, year, title, description })));
  const dirty = values(stations) !== values(baseline.stations);
  const preview = useMemo(() => timelinePreview(baseline.project, target, stations, selected), [baseline.project, target, stations, selected]);
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => el.close(); }, []);
  useEffect(() => { if (detail.current) detail.current.scrollTop = 0; }, [selected]);
  const change = (next: TimelineStation[]) => {
    setPast((old) => [...old.slice(-99), stations]); setFuture([]); setStations(next); setError(""); setDiscard(false);
  };
  const restore = (rows: TimelineStation[]) => {
    setStations(rows); if (!rows.some((s) => s.key === selected)) setSelected(rows[0].key); setError(""); setDiscard(false);
  };
  const undo = () => { if (past.length) { setFuture((old) => [stations, ...old]); restore(past[past.length - 1]); setPast(past.slice(0, -1)); setAnnouncement("Letzte Änderung rückgängig gemacht."); } };
  const redo = () => { if (future.length) { setPast((old) => [...old, stations]); restore(future[0]); setFuture(future.slice(1)); setAnnouncement("Änderung wiederholt."); } };
  const move = (key: string, destination: number) => {
    const from = stations.findIndex((s) => s.key === key);
    if (from === destination || from < 0 || destination < 0 || destination >= stations.length) return;
    const next = [...stations]; const [entry] = next.splice(from, 1); next.splice(destination, 0, entry);
    change(next); setSelected(key); setAnnouncement(`Station an Position ${destination + 1} verschoben.`);
  };
  const close = () => { if (dirty) setDiscard(true); else onClose(); };
  const apply = () => {
    const errors = timelineErrors(stations);
    if (errors.length) { setError(errors.join(" ")); return; }
    const state = useEditor.getState();
    if (state.revision !== baseline.revision) { setError("Das Projekt hat sich geändert. Bitte den Entwurf schließen und erneut öffnen."); return; }
    try {
      state.change((p) => {
        const page = pageList(p).find((page) => page.path === target.page);
        if (!page) throw new Error("Die Vereinsseite wurde nicht gefunden.");
        writeTimeline(page.root, target.id, stations);
      });
      onApplied();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return <dialog ref={dialog} className="modal timeline-editor" aria-label="Zeitstrahl bearbeiten" onCancel={(e) => { e.preventDefault(); close(); }}>
    <div className="timeline-dialog-heading"><div><span className="eyebrow">VEREINSGESCHICHTE</span><h2>Zeitstrahl bearbeiten</h2></div><span className="timeline-draft-state">{dirty ? "Entwurf geändert" : "Keine Änderungen"}</span></div>
    <p className="timeline-intro">Wähle eine Station und ändere ihre Inhalte. Die Vorschau zeigt deinen Entwurf; erst „Änderungen übernehmen“ aktualisiert das Projekt.</p>
    <div className="timeline-editor-body">
      <aside className="timeline-stations" aria-label="Stationen verwalten">
        <div className="timeline-list-heading"><h3>Stationen <span>{stations.length}</span></h3><button className="primary" onClick={() => {
          const entry = newStation(station); const next = [...stations]; next.splice(index + 1, 0, entry); change(next); setSelected(entry.key);
          setAnnouncement("Neue Station eingefügt. Bitte Jahr, Überschrift und Beschreibung eintragen.");
          requestAnimationFrame(() => yearInput.current?.focus());
        }}>＋ Station hinzufügen</button></div>
        <ol className="timeline-station-list" aria-label="Stationen">
          {stations.map((entry, i) => <li key={entry.key} draggable onDragStart={(e) => { dragging.current = entry.key; e.dataTransfer.setData("text/plain", entry.key); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { dragging.current = null; }} onDragOver={(e) => { if (dragging.current) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } }} onDrop={(e) => { e.preventDefault(); if (dragging.current) move(dragging.current, i); dragging.current = null; }}>
            <button className={entry.key === selected ? "selected" : ""} aria-current={entry.key === selected ? "step" : undefined} onClick={() => { setSelected(entry.key); setDiscard(false); }}>
              <span className="timeline-grip" aria-hidden="true">⠿</span><span><strong>{entry.year || "Neuer Zeitraum"}</strong><span>{entry.title || "Neue Station"}</span></span>
            </button>
          </li>)}
        </ol>
        <p className="timeline-list-hint">Zum Sortieren ziehen oder die Schaltflächen im Formular nutzen.</p>
      </aside>
      <div className="timeline-detail" ref={detail}>
        <div className="timeline-station-heading"><h3>Station {index + 1} von {stations.length}</h3><div className="timeline-reorder"><button disabled={index === 0} onClick={() => move(selected, index - 1)}>Nach oben</button><button disabled={index === stations.length - 1} onClick={() => move(selected, index + 1)}>Nach unten</button></div></div>
        <div className="timeline-fields">
          <label>Jahr oder Zeitraum<input aria-label="Jahr oder Zeitraum" ref={yearInput} value={station.year} placeholder="z. B. 1993, Anfang 90er oder Heute" onChange={(e) => change(stations.map((s) => s.key === selected ? { ...s, year: e.target.value } : s))} /></label>
          <label>Überschrift<input aria-label="Überschrift" value={station.title} placeholder="Was ist passiert?" onChange={(e) => change(stations.map((s) => s.key === selected ? { ...s, title: e.target.value } : s))} /></label>
          <label>Beschreibung<textarea aria-label="Beschreibung" rows={4} value={station.description} placeholder="Erzähle die Geschichte dieser Station …" onChange={(e) => change(stations.map((s) => s.key === selected ? { ...s, description: e.target.value } : s))} /></label>
        </div>
        <div className="timeline-station-actions"><button disabled={stations.length === 1} onClick={() => {
          change(stations.filter((s) => s.key !== selected)); setSelected(stations[index + 1]?.key || stations[index - 1].key);
          setAnnouncement(`Station „${station.year || "Neuer Zeitraum"}“ entfernt. Mit „Änderung rückgängig“ wiederherstellen.`);
        }}>Station entfernen</button><span>Mindestens eine Station bleibt erhalten.</span></div>
        <section className="timeline-preview-section" aria-label="Zeitstrahl-Vorschau"><div><h3>Vorschau</h3><span>Zug pausiert · Noch nicht übernommen</span></div>
          <iframe title="Vorschau der ausgewählten Station" sandbox="allow-same-origin" srcDoc={preview} onLoad={(e) => {
            const doc = e.currentTarget.contentDocument;
            const tab = doc?.querySelector<HTMLElement>('.stop[aria-selected="true"]');
            const train = doc?.querySelector<HTMLElement>(".track__train");
            const track = doc?.querySelector<HTMLElement>("[data-track]");
            const list = doc?.querySelector<HTMLElement>(".track__stops");
            if (tab && track && list) {
              const x = list.offsetLeft + tab.parentElement!.offsetLeft + tab.parentElement!.offsetWidth / 2;
              train?.style.setProperty("--x", x + "px");
              track.scrollLeft = Math.max(0, x - track.clientWidth / 2);
            }
          }} />
        </section>
      </div>
    </div>
    <div className="timeline-feedback" aria-live="polite">{announcement}</div>
    {error && <p className="timeline-error" role="alert">{error}</p>}
    {discard && <div className="timeline-discard" role="alert"><strong>Den Entwurf verwerfen?</strong><span>Die Änderungen wurden noch nicht übernommen.</span><button onClick={() => setDiscard(false)}>Weiterbearbeiten</button><button onClick={onClose}>Entwurf verwerfen</button></div>}
    <div className="modal-actions"><div className="timeline-history"><button disabled={!past.length} onClick={undo}>Änderung rückgängig</button><button disabled={!future.length} onClick={redo}>Wiederholen</button></div><button onClick={close}>Abbrechen</button><button className="primary" disabled={!dirty} onClick={apply}>Änderungen übernehmen</button></div>
  </dialog>;
}
