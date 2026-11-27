import { useEffect, useMemo, useRef, useState } from "react";
import { pageList, type Asset } from "../shared/model";
import { useEditor } from "./store";
import { galleryErrors, galleryPreview, newAlbum, newPhoto, readGallery, writeGallery, type GalleryAlbum, type GalleryPhoto, type GalleryTarget } from "./gallery";

const values = (albums: GalleryAlbum[]) => JSON.stringify(albums.map(({ key, title, date, description, credit, category, photos }) => ({ key, title, date, description, credit, category, photos: photos.map(({ key, src, alt, credit }) => ({ key, src, alt, credit })) })));
const photoName = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || "Eventfoto";

export function GalleryEditor({ target, selectedNode, onClose, onApplied }: {
  target: GalleryTarget; selectedNode: string; onClose: () => void; onApplied: () => void;
}) {
  const [baseline] = useState(() => {
    const state = useEditor.getState();
    const page = pageList(state.project).find((p) => p.path === target.page)!;
    return { project: state.project, revision: state.revision, albums: readGallery(page.root, target.id) };
  });
  const [albums, setAlbums] = useState(baseline.albums);
  const [selected, setSelected] = useState(() => baseline.albums.find((a) => {
    const contains = (n: GalleryAlbum["item"]): boolean => n.id === selectedNode || n.children.some(contains);
    return contains(a.item);
  })?.key || baseline.albums[0].key);
  const [addedAssets, setAddedAssets] = useState<Asset[]>([]);
  const [past, setPast] = useState<GalleryAlbum[][]>([]);
  const [future, setFuture] = useState<GalleryAlbum[][]>([]);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [busy, setBusy] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [deleting, setDeleting] = useState<{ kind: "album" | "photo"; key: string } | null>(null);
  const [library, setLibrary] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const dragging = useRef<{ kind: "album" | "photo"; key: string } | null>(null);
  const index = albums.findIndex((a) => a.key === selected), album = albums[index];
  const dirty = values(albums) !== values(baseline.albums);
  const assets = useMemo(() => [...baseline.project.assets, ...addedAssets], [baseline.project.assets, addedAssets]);
  const images = assets.filter((a) => a.mime.startsWith("image/"));
  const preview = useMemo(() => galleryPreview({ ...baseline.project, assets }, target, albums, selected), [baseline.project, assets, target, albums, selected]);
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => el.close(); }, []);
  useEffect(() => { if (detail.current) detail.current.scrollTop = 0; }, [selected]);
  const change = (next: GalleryAlbum[]) => {
    setPast((old) => [...old.slice(-49), albums]); setFuture([]); setAlbums(next); setError(""); setDiscard(false); setDeleting(null);
  };
  const restore = (next: GalleryAlbum[]) => {
    setAlbums(next); if (!next.some((a) => a.key === selected)) setSelected(next[0].key);
    setError(""); setDiscard(false); setDeleting(null);
  };
  const undo = () => { if (past.length) { setFuture((old) => [albums, ...old]); restore(past[past.length - 1]); setPast(past.slice(0, -1)); setAnnouncement("Letzte Galerieänderung rückgängig gemacht."); } };
  const redo = () => { if (future.length) { setPast((old) => [...old, albums]); restore(future[0]); setFuture(future.slice(1)); setAnnouncement("Galerieänderung wiederholt."); } };
  const editAlbum = (patch: Partial<GalleryAlbum>) => change(albums.map((a) => a.key !== selected ? a : {
    ...a, ...patch,
    ...(patch.credit !== undefined ? { photos: a.photos.map((p) => p.credit === a.credit ? { ...p, credit: patch.credit! } : p) } : {}),
  }));
  const editPhoto = (key: string, patch: Partial<GalleryPhoto>) => editAlbum({ photos: album.photos.map((p) => p.key === key ? { ...p, ...patch } : p) });
  const move = (kind: "album" | "photo", key: string, to: number) => {
    if (busy) return;
    if (kind === "album") {
      const from = albums.findIndex((a) => a.key === key);
      if (from < 0 || to < 0 || to >= albums.length || from === to) return;
      const next = [...albums]; const [entry] = next.splice(from, 1); next.splice(to, 0, entry); change(next); setSelected(key);
    } else {
      const from = album.photos.findIndex((p) => p.key === key);
      if (from < 0 || to < 0 || to >= album.photos.length || from === to) return;
      const photos = [...album.photos]; const [entry] = photos.splice(from, 1); photos.splice(to, 0, entry); editAlbum({ photos });
    }
    setAnnouncement(`${kind === "album" ? "Album" : "Foto"} an Position ${to + 1} verschoben.`);
  };
  const upload = async (replace?: string) => {
    setBusy(true); setError("");
    try {
      const picked = await window.desktop.assets();
      if (!picked.length) return;
      if (picked.some((a) => !a.mime.startsWith("image/"))) throw new Error("Bitte nur Bilddateien auswählen. Es wurde nichts hinzugefügt.");
      if (replace && picked.length !== 1) throw new Error("Zum Ersetzen bitte genau ein Foto auswählen.");
      setAddedAssets((old) => [...old, ...picked]);
      if (replace) editPhoto(replace, { src: "asset:" + picked[0].id });
      else editAlbum({ photos: [...album.photos, ...picked.map((a) => newPhoto(album, "asset:" + a.id, photoName(a.name)))] });
      setAnnouncement(replace ? "Foto im Entwurf ersetzt." : `${picked.length} Foto(s) zum Entwurf hinzugefügt.`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const close = () => { if (busy) return; if (dirty) setDiscard(true); else onClose(); };
  const apply = () => {
    setError("");
    try {
      const errors = galleryErrors(albums); if (errors.length) throw new Error(errors.join(" "));
      const state = useEditor.getState();
      if (state.revision !== baseline.revision) throw new Error("Das Projekt hat sich geändert. Bitte den Entwurf schließen und erneut öffnen.");
      state.change((p) => {
        const page = pageList(p).find((page) => page.path === target.page);
        if (!page) throw new Error("Die Galerie-Seite wurde nicht gefunden.");
        writeGallery(page.root, target.id, albums);
        const used = new Set(albums.flatMap((a) => a.photos.map((photo) => photo.src)));
        p.assets.push(...addedAssets.filter((a) => used.has("asset:" + a.id) && !p.assets.some((existing) => existing.id === a.id)));
      });
      onApplied();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const source = (src: string) => {
    const asset = images.find((a) => src === "asset:" + a.id || src === a.path);
    return asset ? `data:${asset.mime};base64,${asset.data}` : src.startsWith("data:image/") ? src : undefined;
  };
  return <dialog ref={dialog} className="modal gallery-editor" aria-label="Fotogalerie bearbeiten" onCancel={(e) => { e.preventDefault(); close(); }} onKeyDown={(e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.stopPropagation();
    if (e.key.toLowerCase() === "s") e.preventDefault();
    if (!(e.target as HTMLElement).closest("input,textarea,select") && !busy) {
      if (e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if (e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    }
  }}>
    <div className="gallery-dialog-heading"><div><span className="eyebrow">EVENTFOTOS & ERINNERUNGEN</span><h2>Fotogalerie bearbeiten</h2></div><span className="timeline-draft-state">{dirty ? "Entwurf geändert" : "Keine Änderungen"}</span></div>
    <p className="gallery-intro">Verwalte Eventalben und Fotos. Erst „Änderungen übernehmen“ aktualisiert deine Website; der gesamte Entwurf lässt sich danach mit einem Schritt rückgängig machen.</p>
    <fieldset disabled={busy} className="gallery-lock">
      <div className="gallery-editor-body">
        <aside className="gallery-albums" aria-label="Alben verwalten">
          <div className="gallery-list-heading"><h3>Alben <span>{albums.length}</span></h3><button className="primary" onClick={() => {
            const entry = newAlbum(album), next = [...albums]; next.splice(index + 1, 0, entry); change(next); setSelected(entry.key); setLibrary("");
            setAnnouncement("Neues Album eingefügt. Bitte Titel und Fotos hinzufügen."); requestAnimationFrame(() => titleInput.current?.focus());
          }}>＋ Album hinzufügen</button></div>
          <ol className="gallery-album-list" aria-label="Fotoalben">{albums.map((a, i) => <li key={a.key} draggable={!busy} onDragStart={(e) => { dragging.current = { kind: "album", key: a.key }; e.dataTransfer.setData("text/plain", a.key); }} onDragEnd={() => { dragging.current = null; }} onDragOver={(e) => { if (dragging.current?.kind === "album") e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (dragging.current?.kind === "album") move("album", dragging.current.key, i); dragging.current = null; }}>
            <button className={a.key === selected ? "selected" : ""} aria-current={a.key === selected ? "step" : undefined} onClick={() => { setSelected(a.key); setDeleting(null); setLibrary(""); }}>
              {a.photos[0] && source(a.photos[0].src) ? <img src={source(a.photos[0].src)} alt="" draggable={false} /> : <span className="gallery-album-placeholder" aria-hidden="true">▧</span>}
              <span><strong>{a.title || "Neues Album"}</strong><small>{a.date || "Ohne Datum"} · {a.photos.length} Fotos</small></span>
            </button>
          </li>)}</ol>
          <p className="gallery-hint">Alben und Fotos zum Sortieren ziehen oder die Pfeiltasten-Schaltflächen nutzen.</p>
        </aside>
        <div className="gallery-detail" ref={detail}>
          <div className="gallery-section-heading"><h3>Album {index + 1} von {albums.length}</h3><div className="gallery-reorder"><button disabled={index === 0} onClick={() => move("album", selected, index - 1)}>Album nach oben</button><button disabled={index === albums.length - 1} onClick={() => move("album", selected, index + 1)}>Album nach unten</button></div></div>
          <div className="gallery-metadata">
            <label>Albumtitel<input ref={titleInput} aria-label="Albumtitel" value={album.title} placeholder="z. B. Sommerfest 2027" onChange={(e) => editAlbum({ title: e.target.value })} /></label>
            <label>Eventdatum (optional)<input aria-label="Eventdatum" type={!album.date || /^\d{4}-\d{2}-\d{2}$/.test(album.date) ? "date" : "text"} value={album.date} onChange={(e) => editAlbum({ date: e.target.value })} /></label>
            <label>Fotocredit<input aria-label="Fotocredit" placeholder="Name der Fotografin / des Fotografen" value={album.credit} onChange={(e) => editAlbum({ credit: e.target.value })} /></label>
            {album.category !== undefined && <label>Kategorie<input aria-label="Kategorie" value={album.category} onChange={(e) => editAlbum({ category: e.target.value })} /></label>}
            <label className="gallery-description">Beschreibung<textarea aria-label="Albumbeschreibung" rows={2} value={album.description} onChange={(e) => editAlbum({ description: e.target.value })} /></label>
          </div>
          <div className="gallery-album-actions"><button className="danger" disabled={albums.length === 1} onClick={() => setDeleting({ kind: "album", key: selected })}>Album entfernen</button><span>Mindestens ein Album bleibt erhalten; Fotos können vollständig entfernt werden.</span></div>
          {deleting?.kind === "album" && <div className="gallery-delete-confirm" role="alert"><span>Album „{album.title || "Neues Album"}“ mit allen Fotos aus dem Entwurf entfernen?</span><button onClick={() => setDeleting(null)}>Behalten</button><button className="danger" onClick={() => { change(albums.filter((a) => a.key !== selected)); setSelected(albums[index + 1]?.key || albums[index - 1].key); }}>Ja, Album entfernen</button></div>}
          <section aria-label="Fotos verwalten" className="gallery-photo-section">
            <div className="gallery-section-heading"><h3>Fotos <span>{album.photos.length}</span></h3><button className="primary" onClick={() => void upload()}>＋ Fotos vom Computer hinzufügen</button></div>
            <div className="gallery-library"><label>Aus der Mediensammlung<select aria-label="Bild aus Mediensammlung" value={library} onChange={(e) => setLibrary(e.target.value)}><option value="">Bild wählen …</option>{images.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><button disabled={!library} onClick={() => {
              const asset = images.find((a) => a.id === library); if (asset) { editAlbum({ photos: [...album.photos, newPhoto(album, "asset:" + asset.id, photoName(asset.name))] }); setLibrary(""); }
            }}>Foto hinzufügen</button></div>
            {!album.photos.length && <div className="gallery-empty"><strong>Noch keine Fotos in diesem Album</strong><p>Wähle mehrere Eventfotos vom Computer oder füge Bilder aus der Mediensammlung hinzu.</p></div>}
            <div className="gallery-photo-list">{album.photos.map((photo, i) => <article className="gallery-photo-card" aria-label={`Foto ${i + 1}`} key={photo.key} draggable={!busy} onDragStart={(e) => {
              if ((e.target as HTMLElement).closest("input,textarea,select,button")) { e.preventDefault(); return; }
              dragging.current = { kind: "photo", key: photo.key }; e.dataTransfer.setData("text/plain", photo.key);
            }} onDragEnd={() => { dragging.current = null; }} onDragOver={(e) => { if (dragging.current?.kind === "photo") e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (dragging.current?.kind === "photo") move("photo", dragging.current.key, i); dragging.current = null; }}>
              <div className="gallery-photo-image">{source(photo.src) ? <img src={source(photo.src)} alt={photo.alt} draggable={false} /> : <span>Keine lokale Vorschau</span>}<span className="gallery-photo-number">{i + 1}</span></div>
              <div className="gallery-photo-fields"><label>Bildbeschreibung<input aria-label="Bildbeschreibung" value={photo.alt} onChange={(e) => editPhoto(photo.key, { alt: e.target.value })} /></label>
                <label>Abweichender Fotocredit<input aria-label="Fotocredit des Fotos" placeholder={album.credit || "Credit des Albums"} value={photo.credit} onChange={(e) => editPhoto(photo.key, { credit: e.target.value })} /></label>
                <label>Bild ersetzen<select aria-label="Bild ersetzen" value={photo.src} onChange={(e) => editPhoto(photo.key, { src: e.target.value })}>{!images.some((a) => photo.src === "asset:" + a.id) && <option value={photo.src}>Bisheriges Bild</option>}{images.map((a) => <option key={a.id} value={"asset:" + a.id}>{a.name}</option>)}</select></label>
                <button onClick={() => void upload(photo.key)}>Anderes Foto vom Computer</button>
                <div className="gallery-photo-actions"><button aria-label={`Foto ${i + 1} nach vorne`} disabled={i === 0} onClick={() => move("photo", photo.key, i - 1)}>←</button><button aria-label={`Foto ${i + 1} nach hinten`} disabled={i === album.photos.length - 1} onClick={() => move("photo", photo.key, i + 1)}>→</button><button className="danger" onClick={() => setDeleting({ kind: "photo", key: photo.key })}>Foto entfernen</button></div>
                {deleting?.kind === "photo" && deleting.key === photo.key && <div className="gallery-delete-confirm" role="alert"><span>Dieses Foto aus dem Album entfernen?</span><button onClick={() => setDeleting(null)}>Behalten</button><button className="danger" onClick={() => { editAlbum({ photos: album.photos.filter((p) => p.key !== photo.key) }); setAnnouncement("Foto aus dem Entwurf entfernt."); }}>Ja, Foto entfernen</button></div>}
              </div>
            </article>)}</div>
          </section>
          <details className="gallery-preview"><summary>Website-Vorschau des Albums</summary><iframe title="Vorschau des Fotoalbums" sandbox="allow-same-origin" srcDoc={preview} /></details>
        </div>
      </div>
    </fieldset>
    <div className="gallery-feedback" aria-live="polite">{busy ? "Bilder werden geladen …" : announcement}</div>
    {error && <p className="gallery-error" role="alert">{error}</p>}
    {discard && <div className="gallery-delete-confirm" role="alert"><strong>Den Galerie-Entwurf verwerfen?</strong><span>Die Änderungen wurden noch nicht übernommen.</span><button onClick={() => setDiscard(false)}>Weiterbearbeiten</button><button onClick={onClose}>Entwurf verwerfen</button></div>}
    <div className="modal-actions"><div className="timeline-history"><button disabled={busy || !past.length} onClick={undo}>Änderung rückgängig</button><button disabled={busy || !future.length} onClick={redo}>Wiederholen</button></div><button disabled={busy} onClick={close}>Abbrechen</button><button className="primary" disabled={busy || !dirty} onClick={apply}>Änderungen übernehmen</button></div>
  </dialog>;
}
