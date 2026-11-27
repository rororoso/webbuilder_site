import { useEffect, useRef, useState } from "react";
import { find, parentOf, safeStyle, safeUrl } from "../shared/model";
import { useEditor } from "./store";
import { canEditText, textParts } from "../shared/text";
import { replaceMediaSource } from "../serialization/resources";
import { cropImage } from "./media";
import type { RuntimeImageRef } from "../serialization/runtime-images";
function StyleField({
  property,
  label,
  computed,
  simple = false,
}: {
  property: string;
  label: string;
  computed: Record<string, string>;
  simple?: boolean;
}) {
  const { project, selected, device, change } = useEditor(),
    n = find(project.root, selected)!;
  const own = n.styles[device][property],
    value = own ?? (device !== "base" ? n.styles.base[property] : "") ?? "";
  const [draft, setDraft] = useState(value),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (document.activeElement !== input.current) setDraft(value);
  }, [value, selected, device]);
  const normalize = (v: string) => simple && /^-?\d+(\.\d+)?$/.test(v.trim()) && /^(width|height|max-width|min-height|font-size|border-radius|gap|padding.*|margin.*)$/.test(property) ? v.trim() + "px" : v;
  const valid = (v: string) =>
    !v ||
    (safeStyle(property, normalize(v)) &&
      CSS.supports(property, normalize(v).replace(/\s*!important\s*$/i, "")));
  const commit = (v: string) =>
    change(
      (p) => {
        const target = find(p.root, selected)!,
          s = target.styles[device];
        if (!v) delete s[property];
        else {
          s[property] =
            device !== "base" &&
            target.styles.base[property]?.endsWith("!important") &&
            !v.endsWith("!important")
              ? v + " !important"
              : v;
          if (property === "border-width" && !s["border-style"])
            s["border-style"] = "solid";
        }
      },
      selected + device + property,
    );
  const color = value || computed[property] || "";
  const rgb = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  const pickerColor = /^#[0-9a-f]{6}$/i.test(color) ? color : rgb
    ? "#" + rgb.slice(1).map((c) => Math.min(255, Number(c)).toString(16).padStart(2, "0")).join("") : "#ffffff";
  return (
    <label
      className={
        "style-field " +
        (["color", "background-color"].includes(property) ? "color-field " : "") +
        (own !== undefined && device !== "base" ? "overridden" : "")
      }
    >
      <span>
        {label}
        {own !== undefined && device !== "base" && (
          <b title="Gerätespezifischer Wert">●</b>
        )}
      </span>
      <div className="field-row">
        {simple && ["color", "background-color"].includes(property) && <input
          type="color"
          className="color-picker"
          aria-label={label + " auswählen"}
          value={pickerColor}
          onChange={(e) => { setDraft(e.target.value); commit(e.target.value); }}
        />}
        <input
          ref={input}
          aria-label={label}
          value={draft}
          placeholder={computed[property] || "auto"}
          aria-invalid={!valid(draft)}
          onChange={(e) => {
            setDraft(e.target.value);
            if (valid(e.target.value)) commit(normalize(e.target.value));
          }}
          onBlur={() => {
            if (!valid(draft)) setDraft(value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        {own !== undefined && (
          <button
            className="reset"
            title={
              device === "base"
                ? "Wert entfernen"
                : "Geräte-Override zurücksetzen"
            }
            aria-label={label + " zurücksetzen"}
            onClick={(e) => {
              e.preventDefault();
              setDraft("");
              commit("");
            }}
          >
            ↺
          </button>
        )}
      </div>
    </label>
  );
}
const groups: [string, [string, string][]][] = [
  [
    "Layout",
    [
      ["display", "Display"],
      ["width", "Breite"],
      ["height", "Höhe"],
      ["max-width", "Max. Breite"],
      ["min-height", "Min. Höhe"],
      ["flex-direction", "Flex-Richtung"],
      ["justify-content", "Ausrichtung horizontal"],
      ["align-items", "Ausrichtung vertikal"],
      ["gap", "Abstand im Layout"],
      ["grid-template-columns", "Grid-Spalten"],
    ],
  ],
  [
    "Typografie",
    [
      ["font-family", "Schriftart"],
      ["font-size", "Schriftgröße"],
      ["font-weight", "Schriftgewicht"],
      ["color", "Textfarbe"],
      ["text-align", "Textausrichtung"],
      ["line-height", "Zeilenhöhe"],
      ["letter-spacing", "Zeichenabstand"],
    ],
  ],
  [
    "Hintergrund & Rahmen",
    [
      ["background-color", "Hintergrundfarbe"],
      ["background-image", "Hintergrundbild"],
      ["background-size", "Hintergrundgröße"],
      ["border-radius", "Eckenradius"],
      ["border-width", "Rahmenbreite"],
      ["border-color", "Rahmenfarbe"],
      ["box-shadow", "Schatten"],
    ],
  ],
];
export function Inspector({
  computed,
  onAssets,
  simple = false,
  onCrop,
  runtimeImage,
  onContent,
}: {
  computed: Record<string, string>;
  onAssets: (background?: boolean) => void;
  simple?: boolean;
  onCrop: () => void;
  runtimeImage?: RuntimeImageRef;
  onContent: () => void;
}) {
  const { project, selected, device, change, remove, duplicate } = useEditor(),
    n = find(project.root, selected);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.scrollTo({ top: 0 }); }, [selected]);
  if (runtimeImage) return <aside className="inspector" ref={panel}>
    <div className="panel-title">Bild bearbeiten</div>
    <section className="media-settings">
      <img className="runtime-image-preview" src={runtimeImage.preview} alt="Ausgewähltes Bild" />
      <button className="primary wide-button" onClick={() => onAssets(false)}>Bild ersetzen</button>
      <h3>Zuschneiden & Bildformat</h3>
      <button className="wide-button crop-open-button" onClick={onCrop}>Zuschnitt mit Vorschau öffnen</button>
      <p className="context-hint">Zuschnitt und Bildaustausch bleiben auch nach dem Speichern erhalten.</p>
      <button className="wide-button" onClick={onContent}>Texte und Veranstaltungsdaten bearbeiten</button>
    </section>
  </aside>;
  if (!n)
    return (
      <aside className="inspector">
        <p>Wähle ein Element aus.</p>
      </aside>
    );
  const field = (property: string, label: string) => (
    <StyleField
      key={selected + device + property}
      property={property}
      label={label}
      computed={computed}
      simple={simple}
    />
  );
  const attr = (key: string, label: string) => (
    <label className="style-field" key={key}>
      <span>{label}</span>
      <input
        aria-label={label}
        value={n.attrs[key] || ""}
        onChange={(e) => {
          const v = e.target.value;
          if (["href", "src", "action", "poster"].includes(key) && !safeUrl(v))
            return;
          change(
            (p) => {
              if (key === "src" && v) {
                replaceMediaSource(p, selected, v);
                return;
              }
              const a = find(p.root, selected)!.attrs;
              if (v) a[key] = v;
              else delete a[key];
            },
            selected + "attr" + key,
          );
        }}
      />
    </label>
  );
  const setLayout = (column: boolean) =>
    change((p) => {
      const target = find(p.root, selected)!;
      const styles = target.styles[device];
      if ((styles.display || target.styles.base.display) === "grid")
        styles["grid-template-columns"] = column
          ? "1fr"
          : "repeat(2, minmax(0, 1fr))";
      else {
        styles.display = "flex";
        styles["flex-direction"] = column ? "column" : "row";
      }
    });
  const choice = (property: string, label: string, options: [string, string][]) => (
    <label className="style-field">
      <span>{label}</span>
      <select aria-label={label} value={n.styles[device][property] || ""} onChange={(e) => {
        const value = e.target.value;
        change((p) => {
          const styles = find(p.root, selected)!.styles[device];
          if (value) styles[property] = value;
          else delete styles[property];
        });
      }}>
        <option value="">Bisherigen Standard verwenden</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );
  return (
    <aside className="inspector" ref={panel}>
      <div className="panel-title">
        Eigenschaften{" "}
        <span className="badge">
          {device === "base"
            ? "Desktop"
            : device === "tablet"
              ? "Tablet"
              : "Mobil"}
        </span>
      </div>
      <div className="selection-card">
        {!simple && <code>&lt;{n.tag}&gt;</code>}
        <input
          aria-label="Elementname"
          value={n.name}
          onChange={(e) =>
            change((p) => {
              find(p.root, selected)!.name = e.target.value;
            }, selected + "name")
          }
        />
        <div className="selection-actions">
          <button onClick={duplicate} disabled={n === project.root || n.kind === "runtime-image"}>
            Duplizieren
          </button>
          <button
            onClick={remove}
            disabled={n === project.root}
            className="danger"
          >
            {n.kind === "runtime-image" ? "Anpassungen entfernen" : "Löschen"}
          </button>
        </div>
      </div>
      <p className="context-hint">
        {device === "base"
          ? "Basiswerte gelten auf allen Geräten."
          : "● Änderungen gelten nur für " +
            (device === "mobile" ? "Mobilgeräte." : "Tablets.")}
      </p>
      {(computed["wwb-generated"] === selected || n.kind === "runtime-image") && <div className="context-hint"><p>Dynamischer Inhalt: Gemeinsame Texte und Termine kannst du über Eingabefelder ändern.</p><button className="wide-button" onClick={onContent}>Inhalte bearbeiten</button></div>}
      {["img", "video", "source"].includes(n.tag) && (
        <section className="media-settings" aria-label="Bild bearbeiten">
          <h3>{n.tag === "img" ? "Bild bearbeiten" : "Bild / Video bearbeiten"}</h3>
          <button className="primary wide-button" onClick={() => onAssets(false)}>{n.tag === "img" ? "Bild ersetzen" : "Medium ersetzen"}</button>
          {n.tag === "img" && <>
            <h3>Zuschneiden & Bildformat</h3>
            <button className="wide-button crop-open-button" onClick={onCrop}>Zuschnitt mit Vorschau öffnen</button>
            <div className="two-buttons">
              <button onClick={() => change((p) => {
                cropImage(p, selected, device, { ratio: "auto", x: 50, y: 50 });
              })}>Ganzes Bild zeigen</button>
              <button onClick={() => change((p) => {
                cropImage(p, selected, device, { ratio: "1 / 1", x: 50, y: 50 });
              })}>Quadratisch zuschneiden</button>
            </div>
            <p className="context-hint">Der Zuschnitt ändert nur die Anzeige. Die Originaldatei bleibt erhalten.</p>
            {attr("alt", "Bildbeschreibung")}
            <p className="context-hint">Beschreibe kurz, was zu sehen ist. Für rein dekorative Bilder darf dieses Feld leer bleiben.</p>
          </>}
        </section>
      )}
      {canEditText(n) && computed["wwb-generated"] !== selected && (
        <details open>
          <summary>Text bearbeiten</summary>
          <p className="context-hint">Auch per Doppelklick direkt auf der Seite bearbeitbar.</p>
          {textParts(n).map((part, index, parts) => (
            <label className="style-field" key={part.id}>
              <span>{parts.length === 1 ? "Text" : `Textabschnitt ${index + 1}`}</span>
              <textarea
                aria-label={parts.length === 1 ? "Text" : `Textabschnitt ${index + 1}`}
                value={part.text}
                rows={2}
                onChange={(e) => {
                  const value = e.target.value;
                  change((p) => {
                    const target = find(p.root, part.id);
                    if (target) target.text = value;
                  }, part.id + "text");
                }}
              />
            </label>
          ))}
        </details>
      )}
      {simple && <>
        <details open>
          <summary>Größe & Aussehen</summary>
          <p className="context-hint">Zahlen wie 24 werden als Pixel übernommen. „100%“ nutzt die volle Breite, „auto“ die automatische Größe. ↺ stellt den bisherigen Standard wieder her.</p>
          <div className="field-grid">
            {field("width", "Breite")}
            {field("height", "Höhe")}
            {field("font-size", "Schriftgröße")}
            {field("color", "Textfarbe")}
            {field("background-color", "Hintergrundfarbe")}
            {field("border-radius", "Runde Ecken")}
          </div>
          {choice("text-align", "Text ausrichten", [["left", "Links"], ["center", "Mittig"], ["right", "Rechts"]])}
          {choice("font-weight", "Schriftstärke", [["400", "Normal"], ["600", "Etwas kräftiger"], ["700", "Fett"]])}
          {n.tag === "a" && attr("href", "Linkadresse")}
          <button className="wide-button" onClick={() => onAssets(true)}>Hintergrundbild wählen</button>
        </details>
        <details>
          <summary>Abstände & Anordnung</summary>
          <p className="context-hint">Innenabstand schafft Platz zum Rand. Außenabstand schafft Platz zwischen Elementen.</p>
          <div className="field-grid">
            {field("padding", "Innenabstand")}
            {field("margin", "Außenabstand")}
            {field("gap", "Abstand zwischen Inhalten")}
          </div>
          <div className="two-buttons">
            <button onClick={() => setLayout(false)}>Nebeneinander</button>
            <button onClick={() => setLayout(true)}>Untereinander</button>
          </div>
        </details>
      </>}
      {!simple && <><details open>
        <summary>
          Abstände <span>Box-Modell</span>
        </summary>
        <div className="box-model">
          <div className="box-label">MARGIN</div>
          <div className="field-grid">
            {field("margin-top", "Margin oben")}
            {field("margin-right", "Margin rechts")}
            {field("margin-bottom", "Margin unten")}
            {field("margin-left", "Margin links")}
          </div>
          <div className="padding-box">
            <div className="box-label">PADDING</div>
            <div className="field-grid">
              {field("padding-top", "Padding oben")}
              {field("padding-right", "Padding rechts")}
              {field("padding-bottom", "Padding unten")}
              {field("padding-left", "Padding links")}
            </div>
          </div>
        </div>
        {field("margin", "Margin gesamt")}
        {field("padding", "Padding gesamt")}
      </details>
      {groups.map(([title, fields]) => (
        <details key={title} open={title === "Typografie"}>
          <summary>{title}</summary>
          {title === "Layout" && (
            <div className="two-buttons">
              <button onClick={() => setLayout(false)}>↔ Nebeneinander</button>
              <button onClick={() => setLayout(true)}>↕ Untereinander</button>
            </div>
          )}
          <div className="field-grid">
            {fields.map(([key, label]) => field(key, label))}
          </div>
          {title === "Hintergrund & Rahmen" && (
            <button className="wide-button" onClick={() => onAssets(true)}>
              Hintergrundbild aus Medien wählen
            </button>
          )}
        </details>
      ))}
      <details>
        <summary>HTML-Attribute</summary>
        <div className="field-grid">
          {attr("id", "HTML-ID")}
          {attr("class", "CSS-Klassen")}
          {n.tag === "a" && attr("href", "Linkziel (href)")}
          {n.tag === "button" && attr("type", "Button-Typ")}
          {["img", "video", "source"].includes(n.tag) && !(n.tag === "source" && parentOf(project.root, n.id)?.tag === "picture") &&
            attr("src", "Medienquelle (src)")}
          {["img", "source"].includes(n.tag) && attr("srcset", "Responsive Bildquellen (srcset)")}
          {["img", "source"].includes(n.tag) && attr("sizes", "Responsive Bildgrößen (sizes)")}
          {n.tag === "video" && attr("poster", "Vorschaubild (poster)")}
          {["input", "textarea", "select"].includes(n.tag) &&
            attr("name", "Formularname")}
          {["input", "textarea"].includes(n.tag) &&
            attr("placeholder", "Platzhalter")}
          {n.tag === "input" && attr("type", "Feldtyp")}
          {n.tag === "form" && attr("action", "Formular-Endpunkt")}
          {n.tag === "form" && attr("method", "Formular-Methode")}
          {attr("aria-label", "Zugänglicher Name")}
        </div>
        {["img", "video", "source"].includes(n.tag) && (
          <button className="wide-button" onClick={() => onAssets(false)}>
            Lokale Medien wählen
          </button>
        )}
      </details>
      </>}
      <details open>
        <summary>Sichtbarkeit</summary>
        {(["base", "tablet", "mobile"] as const).map((d) => (
          <label className="check-row" key={d}>
            <input
              type="checkbox"
              checked={n.hidden[d]}
              onChange={(e) =>
                change((p) => {
                  find(p.root, selected)!.hidden[d] = e.target.checked;
                })
              }
            />
            {d === "base"
              ? "Auf Desktop"
              : d === "tablet"
                ? "Auf Tablet"
                : "Auf Mobilgerät"}{" "}
            ausblenden
          </label>
        ))}
      </details>
      <details>
        <summary>Projekt & Navigation</summary>
        <label className="style-field">
          <span>Seitentitel</span>
          <input
            aria-label="Seitentitel"
            value={project.title}
            onChange={(e) =>
              change((p) => {
                p.title = e.target.value;
              }, "title")
            }
          />
        </label>
        <label className="style-field">
          <span>Sprache</span>
          <input
            defaultValue={project.language}
            key={project.language}
            aria-label="Seitensprache"
            onBlur={(e) => {
              if (/^[a-zA-Z-]{2,20}$/.test(e.target.value))
                change((p) => {
                  p.language = e.target.value;
                });
            }}
          />
        </label>
        <label className="style-field">
          <span>Hamburger-Menü bis (px)</span>
          <input
            type="number"
            min="320"
            max="2000"
            defaultValue={project.navbarBreakpoint}
            key={"breakpoint" + project.navbarBreakpoint}
            aria-label="Navigations-Breakpoint"
            onBlur={(e) => {
              const value = Number(e.target.value);
              if (value >= 320 && value <= 2000)
                change((p) => {
                  p.navbarBreakpoint = Math.round(value);
                });
            }}
          />
        </label>
      </details>
    </aside>
  );
}
