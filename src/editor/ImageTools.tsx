import { useEffect, useRef, useState, type ReactNode } from "react";
import { find, type Device, type Project } from "../shared/model";

export function imageSource(project: Project, id: string): string | undefined {
  const source = find(project.root, id)?.attrs.src || "";
  const asset = project.assets.find((a) => source === "asset:" + a.id);
  if (asset?.mime.startsWith("image/")) return `data:${asset.mime};base64,${asset.data}`;
  return source.startsWith("data:image/") ? source : undefined;
}

export function ImageDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={dialog} className="modal image-dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <h2>{title}</h2>
    {children}
  </dialog>;
}

export type ImageCrop = { ratio: string; x: number; y: number };

export function ImageCropDialog({ project, target, device, onClose, onApply }: {
  project: Project; target: string; device: Device; onClose: () => void; onApply: (crop: ImageCrop) => void;
}) {
  const image = find(project.root, target)!;
  const style = { ...image.styles.base, ...image.styles[device] };
  const position = (style["object-position"] || "50% 50%").match(/^(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%/);
  const currentRatio = (style["aspect-ratio"] || "auto").replace(/\s*!important$/, "");
  const [ratio, setRatio] = useState(currentRatio);
  const [x, setX] = useState(position ? Number(position[1]) : 50);
  const [y, setY] = useState(position ? Number(position[2]) : 50);
  const source = imageSource(project, target);
  const formats: [string, string][] = [["auto", "Ganzes Bild (ohne Zuschnitt)"], ["1 / 1", "Quadrat (1:1)"], ["4 / 3", "Querformat (4:3)"], ["16 / 9", "Breites Querformat (16:9)"], ["3 / 4", "Hochformat (3:4)"]];
  return <ImageDialog title="Bild zuschneiden" onClose={onClose}>
    <p>Wähle ein Format und verschiebe den sichtbaren Ausschnitt. Die Originaldatei bleibt erhalten.</p>
    <div className="crop-preview" style={{ aspectRatio: ratio }}>
      {source ? <img src={source} alt="Vorschau des Bildausschnitts" style={{ objectFit: ratio === "auto" ? "contain" : "cover", objectPosition: `${x}% ${y}%`, ...(ratio === "auto" ? { height: "auto", maxHeight: "300px" } : {}) }} /> : <p>Für dieses Bild ist keine lokale Vorschau verfügbar. Der Zuschnitt wird auf der Seite angezeigt.</p>}
    </div>
    <label className="style-field"><span>Bildformat</span>
      <select aria-label="Bildformat" value={ratio} onChange={(e) => setRatio(e.target.value)}>
        {!formats.some(([value]) => value === currentRatio) && <option value={currentRatio}>Bisheriges Format ({currentRatio})</option>}
        {formats.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
    <div className="crop-sliders">
      <label>Ausschnitt links / rechts
        <input aria-label="Ausschnitt links / rechts" type="range" min="0" max="100" value={x} disabled={ratio === "auto"} onChange={(e) => setX(Number(e.target.value))} />
      </label>
      <label>Ausschnitt oben / unten
        <input aria-label="Ausschnitt oben / unten" type="range" min="0" max="100" value={y} disabled={ratio === "auto"} onChange={(e) => setY(Number(e.target.value))} />
      </label>
    </div>
    <p>Gilt für {device === "base" ? "alle Geräte ohne eigene Einstellung" : device === "mobile" ? "Mobilgeräte" : "Tablets"}. Rückgängig ist jederzeit möglich.</p>
    <div className="modal-actions">
      <button autoFocus onClick={onClose}>Abbrechen</button>
      <button className="primary" onClick={() => onApply({ ratio, x, y })}>Zuschnitt übernehmen</button>
    </div>
  </ImageDialog>;
}
