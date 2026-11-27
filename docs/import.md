# Website-Import ab Version 1.1

Beim Auswählen einer `index.html` wird der lokale Ordner dieser Datei als Website-Ordner verwendet. Weitere HTML-Dateien und Unterordner werden mit eingelesen. Die ausgewählte Datei wird zur aktiven Seite; die übrigen Seiten sind oben unter „Projektseite“ auswählbar. Interne Links funktionieren in der Vorschau und nach dem Export.

## Erhaltene Inhalte

- HTML-Struktur einschließlich Text, Leerzeichen, SVGs, Hervorhebungen, `details`/`summary`, Dialogen und `data-*`-Attributen.
- Lokale Stylesheets in ihrer ursprünglichen Form: komplexe Selektoren, Pseudoklassen/-elemente, CSS-Variablen, `calc()`, `clamp()`, Animationen, eigene Breakpoints und `prefers-reduced-motion`.
- Inline-Styles und vorhandene CSS-Prioritäten; die Browser-Engine übernimmt die Auswertung.
- Lokale Bilder, Videos, TTF-/OTF-/WOFF-/WOFF2-Schriften und andere unterstützte Ressourcen.
- Lokale Skriptdateien, Kopf-Metadaten, Favicons, Preload-Verweise und mitgelieferte Schriftlizenzen.
- Seiten- und Ressourcenpfade einschließlich Unterordnern.

Die Originaldateien werden beim Import ausschließlich gelesen. Die `.wwb`-Datei enthält eine portable Kopie aller Seiten und Ressourcen. Der Export schreibt die HTML-Seiten unter ihren bisherigen Namen und kopiert Originalressourcen unverändert. Visuelle Style-Änderungen werden bei importierten Websites in einem zusätzlichen, kollisionsfrei benannten Stylesheet gespeichert.

## Bearbeiten und Vorschau

Im Bearbeitungsmodus werden Skripte nicht ausgeführt, damit sich Elemente zuverlässig auswählen und verändern lassen. Unter „Vorschau“ laufen die Originalskripte in einem getrennten iframe mit eigener Herkunft und ohne Node-/Editor-API. Dadurch funktionieren beispielsweise das Koko-Menü, das Team-Karussell und die Event-/Foto-Dialoge. Die Vorschau wartet vor der Bedienfreigabe auf die Seiteninitialisierung.

Formulare werden in der Vorschau nicht tatsächlich abgesendet. Externe Ressourcen werden nicht automatisch heruntergeladen. Externe Websites und serverseitige Programme werden nicht in das Projekt hineinkopiert.

Vorhandene Breakpoints bleiben bestehen. Neue Tablet-/Mobil-Änderungen des Inspektors verwenden zusätzlich die dokumentierten Editor-Gerätebereiche. IDs und Klassen, die von Originalskripten verwendet werden, sollten beim Bearbeiten erhalten bleiben, wenn die zugehörige Funktion weiterarbeiten soll.

## Verbleibende Grenzen

- Der Import ist für lokale statische HTML-/CSS-/JavaScript-Websites vorgesehen; ein PHP-/CMS-Backend oder ein Build-System wird nicht ausgeführt.
- Eingebettete fremde Frames/Objekte und nicht unterstützte Elemente erscheinen im Bericht. Aktive Inline-Eventattribute im Elementbaum werden gefiltert; Originalskriptdateien bleiben erhalten.
- Fehlende Ressourcen werden mit Pfad und Fehlergrund gemeldet. Ein Schriftformat wird nicht mehr pauschal als fehlende Mediendatei behandelt.
- Ressourcen müssen im gewählten Website-Ordner liegen. Symbolische Verknüpfungen und Pfade außerhalb des Ordners werden abgelehnt.
- Versteckte Verzeichnisse sowie `node_modules`, `dist` und `build` werden nicht eingesammelt. Ein Ordner darf höchstens 2000 Dateien enthalten; einzelne Ressourcen sind auf 100 MB und geladene Projektdateien auf 300 MB begrenzt.
- Beim direkten Bearbeiten eines gemischt formatierten Textabschnitts werden unterstützte Inline-Kinder gegebenenfalls durch einfachen Text ersetzt. Einzelne Hervorhebungen lassen sich separat im Ebenenbaum auswählen.

Bei einem Importbericht ersetzt erst die bestätigte Übernahme das aktuelle Projekt. Abbrechen erhält den bisherigen Stand. Die konkrete Koko-Website wurde mit Version 1.1 ohne Importwarnungen geprüft; siehe [Prüfbericht](koko-import-verification.md).
