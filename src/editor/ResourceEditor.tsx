import { useEffect, useMemo, useRef, useState } from "react";
import { assetPath, type Asset } from "../shared/model";
import { decodeResource, encodeResource, refreshResourceStyles } from "../serialization/resources";
import { contentLabel, contentSections, eventErrors, isEventCollection, isImageField, newEvent, writeContentSection, type ContentValue } from "../serialization/content-data";
import { useEditor } from "./store";
import { listTimelines, type TimelineTarget } from "./timeline";
import { listGalleries, type GalleryTarget } from "./gallery";

function DataFields({ value, name, assets, disabled, onChange, onUpload }: {
  value: ContentValue; name: string; assets: Asset[]; disabled: boolean;
  onChange: (value: ContentValue) => void; onUpload: (setImage: (path: string) => void) => void;
}) {
  const [deleting, setDeleting] = useState<number | null>(null);
  const [focusNew, setFocusNew] = useState<number | null>(null);
  const [eventList] = useState(() => isEventCollection(name, value));
  const eventTemplate = useRef(Array.isArray(value) ? value : []);
  const records = useRef<HTMLDivElement>(null);
  const length = Array.isArray(value) ? value.length : 0;
  useEffect(() => {
    if (focusNew === null) return;
    const card = records.current?.querySelectorAll<HTMLElement>(":scope > fieldset")[focusNew];
    card?.querySelector<HTMLInputElement>('input[aria-label="Titel"]')?.focus();
    card?.scrollIntoView({ block: "nearest" });
    setFocusNew(null);
  }, [focusNew, length]);
  const events = isEventCollection(name, value) || (eventList && Array.isArray(value));
  if (Array.isArray(value)) return <div className="content-records" ref={records}>
    {events && <div className="event-list-toolbar">
      <div><strong>{value.length} {value.length === 1 ? "Veranstaltung" : "Veranstaltungen"}</strong><p>Neue Veranstaltungen brauchen einen Titel und ein Datum. Änderungen werden erst mit „Änderungen übernehmen“ gespeichert.</p></div>
      <button className="primary" disabled={disabled} onClick={() => { setDeleting(null); setFocusNew(value.length); onChange([...value, newEvent(value.length ? value : eventTemplate.current)]); }}>＋ Veranstaltung hinzufügen</button>
    </div>}
    {value.map((item, index) => {
    const title = item && typeof item === "object" && !Array.isArray(item) && typeof (item.title || item.name) === "string" ? String(item.title || item.name) : events ? "Neue Veranstaltung" : `${contentLabel(name)} ${index + 1}`;
    return <fieldset className="content-record" key={index}><legend>{title}</legend>
      {events && <div className="event-record-actions">
        {deleting === index ? <div className="event-delete-confirm" role="group" aria-label="Veranstaltung löschen bestätigen">
          <p>„{title}“ aus dem Entwurf entfernen?</p>
          <button disabled={disabled} onClick={() => setDeleting(null)}>Behalten</button>
          <button className="danger" disabled={disabled} onClick={() => { setDeleting(null); onChange(value.filter((_old, i) => i !== index)); }}>Ja, Veranstaltung löschen</button>
        </div> : <button className="danger" disabled={disabled} onClick={() => setDeleting(index)}>Veranstaltung löschen</button>}
      </div>}
      <DataFields value={item} name={name} assets={assets} disabled={disabled} onUpload={onUpload} onChange={(next) => onChange(value.map((old, i) => i === index ? next : old))} />
    </fieldset>;
  })}{!value.length && <p>{events ? "Noch keine Veranstaltungen. Mit „Veranstaltung hinzufügen“ legst du die erste an." : "Noch keine Einträge vorhanden."}</p>}</div>;
  if (value !== null && typeof value === "object") return <div className="content-field-grid">{Object.entries(value).map(([key, item]) => <DataFields key={key} value={item} name={key} assets={assets} disabled={disabled} onUpload={onUpload} onChange={(next) => onChange({ ...value, [key]: next })} />)}</div>;
  const label = contentLabel(name);
  if (typeof value === "boolean") return <label className="content-field check-row"><input type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
  if (value === null) return <p>{label}: nicht festgelegt</p>;
  if (typeof value === "string" && isImageField(name)) {
    const images = assets.filter((a) => a.mime.startsWith("image/"));
    const asset = images.find((a) => value === assetPath(a) || value === "asset:" + a.id || value.replace(/^\.\//, "") === a.path);
    return <div className="content-field content-image">
      <label>{label}<select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">Kein Bild</option>
        {value && !asset && <option value={value}>Bisheriges Bild</option>}
        {images.map((a) => <option key={a.id} value={assetPath(a)}>{a.name}</option>)}
      </select></label>
      {asset && <img src={`data:${asset.mime};base64,${asset.data}`} alt={label + " – Vorschau"} />}
      {!asset && value && <p>Für dieses Bild ist keine lokale Vorschau vorhanden.</p>}
      <button disabled={disabled} onClick={() => onUpload((path) => onChange(path))}>Bild vom Computer wählen</button>
    </div>;
  }
  return <label className={"content-field " + (/^(text|description)$/i.test(name) ? "content-wide" : "")}>
    {label}
    {typeof value === "number" ? <input aria-label={label} type="number" step="any" value={value} disabled={disabled} onChange={(e) => { if (e.target.value !== "" && Number.isFinite(e.target.valueAsNumber)) onChange(e.target.valueAsNumber); }} />
      : /^(text|description)$/i.test(name) || String(value).includes("\n") ? <textarea aria-label={label} rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      : <input aria-label={label} type={/^(date)$/i.test(name) && (!value || /^\d{4}-\d{2}-\d{2}$/.test(value)) ? "date" : /^(time|end)$/i.test(name) && (!value || /^\d{2}:\d{2}$/.test(value)) ? "time" : "text"} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />}
  </label>;
}

export function ResourceEditor({ onClose, onTimeline, onGallery }: { onClose: () => void; onTimeline?: (target: TimelineTarget) => void; onGallery?: (target: GalleryTarget) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { project } = useEditor();
  const files = useMemo(() => project.assets.filter((a) => /^(text\/|application\/json$)/.test(a.mime)), [project.assets]);
  const readable = useMemo(() => files.filter((a) => contentSections(decodeResource(a.data), a.mime === "application/json").length), [files]);
  const [selected, setSelected] = useState(readable[0]?.id || files[0]?.id || "head");
  const read = (id: string) => id === "head" ? project.source?.head || "" : decodeResource(files.find((a) => a.id === id)?.data || "");
  const [text, setText] = useState(() => read(selected));
  const [savedText, setSavedText] = useState(text);
  const [expert, setExpert] = useState(false);
  const [addedAssets, setAddedAssets] = useState<Asset[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = files.find((a) => a.id === selected);
  const sections = useMemo(() => contentSections(text, file?.mime === "application/json"), [text, file?.mime]);
  const dirty = text !== savedText;
  const available = expert ? files : readable;
  const timelines = useMemo(() => listTimelines(project), [project]);
  const galleries = useMemo(() => listGalleries(project), [project]);
  const baseRevision = useRef(useEditor.getState().revision);
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => el.close(); }, []);
  const upload = async (setImage: (path: string) => void) => {
    setBusy(true); setError("");
    try {
      const picked = await window.desktop.assets();
      if (!picked.length) return;
      if (picked.length !== 1 || !picked[0].mime.startsWith("image/")) throw new Error("Bitte genau eine Bilddatei auswählen.");
      setAddedAssets((old) => [...old, picked[0]]);
      setImage(assetPath(picked[0]));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true); setError("");
    try {
      const state = useEditor.getState();
      if (state.revision !== baseRevision.current) throw new Error("Das Projekt hat sich geändert. Bitte den Entwurf schließen und erneut öffnen.");
      if (!expert && !sections.length) throw new Error("Die Inhalte konnten nicht gelesen werden. Bitte die Eingaben prüfen.");
      if (!expert) {
        const errors = sections.flatMap((section) => eventErrors(section.value, section.name));
        if (errors.length) throw new Error(errors.join(" "));
      }
      const next = structuredClone(state.project);
      if (selected === "head") { if (next.source) next.source.head = text; }
      else next.assets.find((a) => a.id === selected)!.data = encodeResource(text);
      next.assets.push(...addedAssets);
      await refreshResourceStyles(next);
      if (useEditor.getState().revision !== baseRevision.current) throw new Error("Das Projekt hat sich geändert. Bitte erneut öffnen.");
      state.change((p) => Object.assign(p, next));
      baseRevision.current = useEditor.getState().revision;
      setSavedText(text); setAddedAssets([]);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <dialog ref={dialog} className="modal content-editor" aria-label="Events bearbeiten" onCancel={(e) => { if (busy) e.preventDefault(); else onClose(); }}>
    <h2>Website-Inhalte bearbeiten</h2>
    <p>Ändere Texte, Termine und Bilder über die Eingabefelder. Gemeinsame Inhalte werden auf allen zugehörigen Seiten aktualisiert. Erst „Änderungen übernehmen“ speichert den Entwurf im Projekt.</p>
    <div className="content-editor-tools">
      <label>{expert ? "Datei" : "Inhaltsbereich"}
        <select aria-label="Website-Datei" disabled={busy || dirty} value={selected} onChange={(e) => {
          const timeline = timelines.find((t) => e.target.value === "timeline:" + t.page + ":" + t.id);
          if (timeline && onTimeline) { onTimeline(timeline); return; }
          const gallery = galleries.find((g) => e.target.value === "gallery:" + g.page + ":" + g.id);
          if (gallery && onGallery) { onGallery(gallery); return; }
          const id = e.target.value; setSelected(id); setText(read(id)); setSavedText(read(id)); setAddedAssets([]); setError("");
        }}>
          {!expert && onTimeline && timelines.map((t) => <option key={t.page + t.id} value={"timeline:" + t.page + ":" + t.id}>{t.label}</option>)}
          {!expert && onGallery && galleries.map((g) => <option key={g.page + g.id} value={"gallery:" + g.page + ":" + g.id}>{g.label}</option>)}
          {available.map((a) => <option key={a.id} value={a.id}>{expert ? assetPath(a) : /events/i.test(a.name) ? "Veranstaltungen und Termine" : a.name.replace(/\.[^.]+$/, "")}</option>)}
          {!expert && !available.some((a) => a.id === selected) && <option value={selected}>Keine Eingabefelder für diesen Bereich</option>}
          {expert && project.source && <option value="head">{project.pagePath} – Seiteneinstellungen (HTML)</option>}
        </select>
      </label>
      <button disabled={busy} aria-pressed={expert} onClick={() => setExpert(!expert)}>{expert ? "Einfache Ansicht" : "Expertenansicht (Code)"}</button>
    </div>
    {expert ? <textarea aria-label="Dateiinhalt" spellCheck={false} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} className="content-code" />
      : <div className="content-form">{sections.map((section) => <section className="content-section" key={section.name}>
        <h3>{contentLabel(section.name)}</h3>
        <DataFields key={selected + section.name} value={section.value} name={section.name} assets={[...project.assets, ...addedAssets]} disabled={busy} onUpload={(setImage) => void upload(setImage)} onChange={(value) => setText(writeContentSection(text, section, value))} />
      </section>)}{!sections.length && <p>Diese Datei steuert das Aussehen oder Verhalten der Website. Texte und Bilder auf der Seite direkt auswählen; vorhandene Datensammlungen findest du unter „Inhaltsbereich“. Für technische Änderungen gibt es die ausdrücklich wählbare Expertenansicht.</p>}</div>}
    {error && <p role="alert">{error}</p>}
    <div className="modal-actions">
      <button disabled={busy} onClick={onClose}>{dirty ? "Entwurf verwerfen und schließen" : "Schließen"}</button>
      {dirty && <button disabled={busy} onClick={() => { setText(savedText); setAddedAssets([]); }}>Zurücksetzen</button>}
      <button className="primary" disabled={busy || !dirty} onClick={() => void apply()}>{busy ? "Wird übernommen …" : "Änderungen übernehmen"}</button>
    </div>
  </dialog>;
}
