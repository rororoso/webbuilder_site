# WinWebBuilder

Lokaler visueller Website-Editor für Windows. Enthält Drag-and-Drop, Ebenenbaum, Inline-Textbearbeitung, CSS-Inspektor, Undo/Redo, responsive Bearbeitung, Split-Vorschau, HTML/CSS-Import und Website-Export.

## Anwendung starten

Aktuelle Version 1.8.0: Mit `dist/WinWebBuilder-Setup-1.8.0.exe` installieren oder `dist/win-unpacked/WinWebBuilder.exe` direkt öffnen. Die App startet bei jedem Programmstart maximiert, auch wenn das Fenster zuvor verkleinert wurde. Beim entpackten Programm muss der gesamte Ordner `win-unpacked` zusammenbleiben; die EXE benötigt die danebenliegenden Laufzeitdateien. Eine Installation von Node.js ist zum Verwenden der Anwendung nicht nötig. Der bisherige EXE-Pfad wird bei neuen Builds direkt aktualisiert.

Der deutschsprachige Setup-Assistent erlaubt die Auswahl des Installationsordners. `npm.cmd run build:setup` baut den Windows-x64-Installer; `npm.cmd run build:win` erzeugt weiterhin nur die entpackte Anwendung.

Textbereiche lassen sich per Doppelklick bearbeiten, auch Plakattexte in DIVs mit Zeilenumbrüchen und formatierten Untertiteln. Im Eigenschaftenbereich unter „Text bearbeiten“ können die einzelnen Textabschnitte unabhängig geändert werden. Escape verwirft eine laufende Bearbeitung.

**Medien:** Importierte Bildvarianten mit gleichem Dateistamm und Ordner erscheinen unter „Medien“ als eine Kachel pro Motiv. Größen wie `-800` und alternative Formate werden zusammengefasst; alle Dateien und bestehenden Browser-Zuordnungen bleiben beim Speichern und Export erhalten. Die Suche findet auch die Namen der ausgeblendeten Varianten. Beim Hochladen eines Fotos (JPG, PNG, WebP oder AVIF) entstehen lokal automatisch sechs Varianten: bis zu 1600 und 800 Pixel Breite, jeweils als JPG, WebP und AVIF. Kleine Fotos werden nicht vergrößert und EXIF-Ausrichtungen werden berücksichtigt. Die Dateien werden gemeinsam gespeichert und exportiert; die Website bindet sie als responsive Bilder ein. SVGs, Videos und animierte Bilder bleiben unverändert. Die Datei auf dem Computer wird nicht verändert.

`npm.cmd run test:photo-upload` prüft den Upload in der gebauten EXE, alle sechs Bilddateien, Speichern/Laden, Undo/Redo und die responsive Formatauswahl im Offline-Browser.

**Fotogalerie:** Bei geöffneter Koko-Website „Fotogalerie bearbeiten“ wählen oder ein Album auf der Fotoseite doppelklicken. Im neuen Editor lassen sich Eventalben anlegen, Titel/Datum/Beschreibung/Fotocredits ändern, mehrere Fotos vom Computer hinzufügen, Bilder aus der Mediensammlung verwenden und Fotos ersetzen. Alben und Bilder können per Ziehen oder Schaltflächen sortiert und mit Bestätigung entfernt werden. Die Website-Vorschau zeigt den Entwurf; erst „Änderungen übernehmen“ aktualisiert das Projekt als einen rückgängig machbaren Schritt. [Bedienung und Prüfungen](docs/gallery-editor.md), automatisierter Test: `npm.cmd run test:gallery`.

Die App startet mit der **einfachen Bedienung**: größere Beschriftungen, eine kurze Einstiegshilfe und die wichtigsten Einstellungen für Text, Bilder, Größe und Abstände. Zahlen wie `24` werden bei Größen und Abständen automatisch als Pixel übernommen. Text- und Hintergrundfarben können über eine Farbauswahl gesetzt werden; Textausrichtung und Schriftstärke haben verständliche Auswahllisten. „Erweiterte Bedienung“ zeigt die vollständigen CSS- und HTML-Einstellungen. Beim Auswählen eines anderen Elements springt der Eigenschaftenbereich nach oben zu dessen Aktionen.

Dieses Repository enthält ausschließlich die WebBuilder-Anwendung. Websites, Beispielprojekte, `.wwb`-Dateien und lokale Website-Testdaten werden nicht veröffentlicht. Eigene Projekte über „Öffnen“ laden oder über „HTML importieren“ die Startdatei der eigenen Website auswählen. Anschließend sind die importierten Seiten unter „Projektseite“ auswählbar.

Die Anwendung und lokal exportierte Websites funktionieren offline. Entwicklungsabhängigkeiten und die Electron-Laufzeit benötigen beim erstmaligen Einrichten eine Internetverbindung. Externe Links können auf ausdrücklichen Klick im Standardbrowser geöffnet werden; externe Medien werden im Editor nicht aus dem Internet nachgeladen.

Google Fonts werden beim HTML-Import heruntergeladen und anschließend im Projekt gespeichert. Dafür ist einmalig Internet erforderlich; das gespeicherte Projekt und sein Export benötigen die Verbindung danach nicht mehr. Auch variable Schriften wie Sofia Sans mit einem Gewichtsbereich von 400 bis 900 werden unterstützt, einschließlich Google-Schriftadressen ohne Dateiendung. Das lokale Schriftformat wird anhand der heruntergeladenen Datei erkannt.

`npm.cmd run test:fonts` prüft den echten Import der vollständigen Kokolores-Website mit zwölf Seiten und der gemeldeten Rubik-Spray-Paint-/Sofia-Sans-Anfrage in der gebauten EXE. Zusätzlich wird die zuvor fehlgeschlagene endungslose Antwortvariante reproduzierbar mit echten Schriftdateien geprüft. Beide Schriften müssen im externen Offline-Browser tatsächlich laden; eine bloße Ersatzschrift genügt dem Test nicht. Der Quellordner lässt sich über `WWB_KOKO_SITE` angeben. Ergebnisse stehen unter `test-results/google-fonts-regression/`.

## Codex-Assistent

In der neu gebauten `dist/win-unpacked/WinWebBuilder.exe` öffnet **✳ KI-Chat** rechts einen verschiebbar breiten Chat im Stil eines Code-Editors. Oben im Panel zwischen **Codex** und **Gemini** wählen. Beide behalten eigene Unterhaltungen, Entwürfe, Modelle und Arbeitsordner innerhalb der App-Sitzung. Während einer Aufgabe oder Anmeldung ist der Anbieterwechsel gesperrt. Der bestehende Installer wird durch einen EXE-Build nicht aktualisiert.

Voraussetzungen sind eine lokal installierte Codex CLI (`npm.cmd install -g @openai/codex`) und für den Kontextgraphen Graft (`npm.cmd install -g @nanonets/graft`). Die App findet npm-Installationen automatisch. Im Panel mit ChatGPT anmelden oder die bestehende Codex-Anmeldung verwenden; ein API-Key ist nicht erforderlich. Modellzugriffe benötigen Internet und unterliegen dem jeweiligen ChatGPT-Kontingent. Der visuelle Editor funktioniert weiterhin offline.

Eine Aufgabe eingeben und mit Enter senden (Shift+Enter für einen Zeilenumbruch). Modell und Denktiefe sind wählbar; „Auto“ übernimmt die Codex-Vorgabe. Aufklappbare Aktivitäten zeigen Graft-Abfragen, Befehle und Dateiänderungen. Zusätzliche Berechtigungen werden im Chat bestätigt oder abgelehnt; Rückfragen lassen sich dort beantworten. Die Stopptaste unterbricht die aktuelle Aufgabe. **＋** startet eine neue Unterhaltung. Schließen und Wiederöffnen des Panels erhält den laufenden Chat innerhalb der App-Sitzung.

Die App vergleicht lokal vorhandene Codex-Engines aus CLI und VS Code und verwendet die neueste ausführbare Version. Der Kontohinweis zeigt deren Version beim Darüberfahren. Vor der ersten Aufgabe wird die Windows-Sandbox mit einer harmlosen Textausgabe geprüft. MCP-Werkzeugfreigaben und zusätzliche Dateizugriffe erscheinen im Chat; eine nicht unterstützte Protokollanfrage oder ein Sandboxfehler wird ausdrücklich als technischer Fehler angezeigt und nicht still als Benutzerablehnung behandelt.

Codex bearbeitet eine separate Arbeitskopie unter dem App-Nutzerprofil. Jede Seite und jedes Element liegen als deklarative Daten vor, die Graft ohne API-Key indexiert. Ein eigenes Graft-MCP wird mit dem Website-Arbeitsordner verbunden; Agent-Anweisungen verlangen Graphabfragen vor Quelldateizugriffen. Binäre Mediendaten werden im Projekt erhalten und nicht in den Agent-Kontext kopiert. Vorgeschlagene Änderungen erst mit **Änderungen übernehmen** in den Editor laden oder mit **Verwerfen** ablehnen. Übernommene Änderungen sind ein einzelner Undo-Schritt. Wurde das Projekt inzwischen manuell geändert, wird die Übernahme zum Schutz dieser Änderungen abgelehnt; dann mit dem aktuellen Stand neu beauftragen.

`npm.cmd run test:codex` prüft die gebaute EXE: Installation/Handshake ohne Modellanfrage, anschließend Chat, Berechtigungen, Rückfragen, Apply/Undo und Konfliktschutz mit simulierten Agent-Ereignissen. Ergebnisse und Screenshots stehen unter `test-results/codex/`.

## Gemini-Assistent

**KI-Chat → Gemini · Antigravity** verwendet direkt die vorhandene Antigravity-Umgebung. Die Anwendung findet `agy.exe` unter `%LOCALAPPDATA%\agy\bin`, im persönlichen `.local/bin` oder über `PATH`. Für einen eigenen Installationspfad kann `WWB_ANTIGRAVITY_PATH` auf die vorhandene `agy.exe` zeigen. Die bestehende Antigravity-Anmeldung und die dazugehörige Konfiguration werden vom offiziellen Agenten verwendet; Zugangsdaten werden nicht in die Anwendung kopiert. Falls noch keine Anmeldung vorliegt, startet **Mit Google anmelden** den offiziellen Anmeldeweg. Die Nutzung erfordert Internet und unterliegt den Kontingenten und Bedingungen des verwendeten Kontos.

Die App startet den vorhandenen Antigravity-Agenten über ACP (`agy acp --sandbox`) und zeigt Antworten, Werkzeugaktivitäten, Arbeitspläne und einmalige Freigaben im selben Chat wie bei Codex. Modelle und verfügbare Denktiefen stammen direkt aus Antigravity. Änderungen werden im separaten Ordner `gemini-website` unter dem App-Nutzerprofil vorbereitet, validiert und über **Änderungen übernehmen** mit Undo und Konfliktschutz geladen. Graft wird bei vorhandener Installation als MCP-Server angebunden und vor Aufgaben vom Host aktualisiert.

Die Anbindung wählt den normalen Freigabemodus und fordert Antigravitys Terminal-Sandbox an. Deren Verfügbarkeit und die zusätzlichen Berechtigungsregeln hängen von der installierten Antigravity-Umgebung ab. Dateizugriffe über den ACP-Dateiproxy werden zusätzlich auf den Website-Kontext begrenzt; nur `site.ts` und `nodes/**/*.ts` sind darüber schreibbar. Globale Anmeldungen, Einstellungen und Freigaberegeln werden nicht überschrieben.

`npm.cmd run test:gemini` prüft die gebaute EXE mit der tatsächlichen Bridge und einem lokalen ACP-Testagenten: Anmeldung, Modelle, Denktiefen, Streaming, Dateiänderungen, Freigaben, Stoppen, getrennte Chats, Übernahme, Undo und Konfliktschutz. Screenshots und Ergebnisse stehen unter `test-results/gemini/`. `npm.cmd run test:antigravity` prüft Installation, Anmeldung und Modelle direkt mit dem vorhandenen Antigravity-Agenten, ohne eine Modellaufgabe zu senden. Mit `npm.cmd run test:antigravity -- --prompt` wird zusätzlich eine kurze echte Modellantwort ohne Dateiänderungen angefordert. Ergebnisse stehen unter `test-results/antigravity/`. Protokollreferenz: [Antigravity ACP](https://antigravity.google/docs/ide/extensions/acp), [ACP v1](https://agentclientprotocol.com/protocol/v1/initialization).

## Website erstellen

1. Einen Baustein links anklicken oder an die gewünschte Position im Canvas ziehen. Orange Linien zeigen die Einfügeposition; ein Rahmen kennzeichnet das Einfügen innerhalb eines Containers.
2. Ein Element anklicken und rechts seine Eigenschaften bearbeiten. Texte per Doppelklick ändern und durch einen Klick außerhalb abschließen. Escape verwirft die laufende Textänderung.
3. Im Ebenenbaum Elemente auswählen und verschieben. Der obere Zeilenrand fügt davor, der untere danach und die Mitte innerhalb eines Containers ein. Umschalt erzwingt „davor“, Alt „danach“.
4. Desktop-, Tablet- oder Mobilansicht wählen. Style-Änderungen in Tablet oder Mobil gelten ausschließlich dort. Der Punkt kennzeichnet Overrides; ↺ entfernt den betreffenden Wert.
5. „Vergleich“ zeigt Desktop und Mobil nebeneinander. „Vorschau“ aktiviert Links, Menüs, Formulare und Medien. Scrollen und Navbar-Interaktionen lassen sich separat synchronisieren.
6. „Speichern“ erstellt eine portable `.wwb`-Projektdatei mit allen Seiten und lokalen Ressourcen. Neue Websites werden als `index.html`, `style.css`, Assets und gegebenenfalls Navbar-Skript exportiert. Importierte Websites behalten ihre Seitennamen, Stylesheets, Skripte, Schriften und Unterordner; eigene Style-Änderungen kommen bei Bedarf als zusätzliches Stylesheet hinzu.

Im Inspektor werden gültige CSS-Werte verwendet, zum Beispiel `24px`, `1.5rem`, `100%`, `auto`, `#087f73` oder `repeat(2, minmax(0, 1fr))`. Gültige Eingaben wirken sofort. Ungültige Style-Eingaben werden markiert und beim Verlassen des Felds zurückgesetzt.

**Bilder hinzufügen:** „Bild hinzufügen“ öffnet die Dateiauswahl und fügt die gewählten Bilder oder Videos direkt in den ausgewählten Bereich beziehungsweise nach dem ausgewählten Element ein. Mehrere Dateien werden in ihrer Auswahlreihenfolge eingefügt; Laden und Platzieren sind gemeinsam ein Rückgängig-Schritt. Ein vorhandenes Bild wird dabei nicht ersetzt. Neue Bilder passen sich der verfügbaren Breite an. Unter dem Baustein „Bild“ ist dieselbe Dateiauswahl erreichbar.

**Bilder ersetzen:** Erst das Bild auf der Seite auswählen, dann rechts „Bild ersetzen“ anklicken. Im Tab „Medien“ kann eine neue Datei vom Computer oder eine vorhandene aus der Sammlung gewählt werden. Die Aktion ist ausdrücklich zwischen „Neu einfügen“, „Ausgewähltes Bild / Video ersetzen“ und „Als Hintergrund verwenden“ umschaltbar; das Ziel wird angezeigt. Ersetzen erhält Größe, Position und Bildbeschreibung, entfernt aber veraltete responsive Bildvarianten. Für Ersetzen oder Hintergrund bitte genau eine passende Datei auswählen. Hintergrundbilder gelten im aktiven Gerätebereich.

**Direkt auf ein Bild ziehen:** Eine Datei aus der Medienleiste auf das gewünschte Bild auf der Seite ziehen. Das Ziel wird beim Darüberfahren umrahmt. Nach dem Loslassen zeigt „Bild ersetzen?“ das bisherige und das neue Bild; erst „Ja, ersetzen“ tauscht es aus. „Abbrechen“ oder Escape behält das bisherige Bild. Das Ziel muss vorher nicht ausgewählt sein; die Aktion gilt unabhängig von der Einstellung der Medienleiste. Rückgängig/Wiederholen umfasst den Austausch als einen Schritt. Videos lassen sich entsprechend auf vorhandene Videos ziehen; auf Texten oder unpassenden Elementen wird nichts ersetzt.

Die Sammlung bietet eine Dateinamensuche und „Nur in Sammlung laden“, wenn Dateien zunächst ohne Änderung der Seite gespeichert werden sollen. Die Vorschau zeigt das ganze Bild. Rechts sind Bildbeschreibung sowie „Ganzes Bild zeigen“ und „Quadratisch zuschneiden“ direkt erreichbar. Zuschnitt verändert nur die Anzeige, die Originaldatei bleibt erhalten. Unterstützt sind PNG, JPEG, GIF, WebP, AVIF, inaktive SVGs und MP4/WebM/Ogg; einzelne Mediendateien dürfen höchstens 100 MB groß sein.

**Zuschnitt finden:** Ein Bild auf der Seite anklicken. Die eingeblendete Bild-Werkzeugleiste bietet „Bild zuschneiden“, rechts steht „Zuschneiden & Bildformat“ mit „Zuschnitt mit Vorschau öffnen“. Alternativ öffnet ein Doppelklick auf das Bild denselben Dialog. Dort sind ganzes Bild, Quadrat, Querformat (4:3 und 16:9) und Hochformat (3:4) wählbar. Zwei Regler verschieben den Ausschnitt horizontal und vertikal. Die Vorschau verändert die Seite erst nach „Zuschnitt übernehmen“; Abbrechen/Escape verwirft die Auswahl. Der Zuschnitt gilt für den aktiven Gerätebereich, erhält Bilddatei, Breite und Beschreibung und lässt sich rückgängig machen. Die Werkzeugleiste verschiebt die Seite beim Anklicken nicht und bleibt auch bei geöffnetem KI-Chat erreichbar.

Auch dynamisch aufgebaute Veranstaltungsbilder lassen sich direkt auswählen, per Doppelklick zuschneiden und mit Bestätigung aus der Medienleiste ersetzen. Anpassungen bleiben bei Seitenwechsel, Speichern/Laden und im exportierten HTML erhalten. „Anpassungen entfernen“ setzt individuelle Änderungen an einem solchen Bild zurück; die zugrunde liegende Veranstaltung bleibt erhalten.

**Inhalte ohne Code bearbeiten:** „Website-Dateien“ öffnet standardmäßig ein Formular. Im vollständigen Kokolores-Projekt werden Veranstaltungen, regelmäßiger Thekenabend und Standardadresse mit verständlichen Bezeichnungen dargestellt. Datum, Titel, Kategorie, Beschreibung und Ort sind direkt bearbeitbar. Bilder haben eine Vorschau und eine Auswahl aus den Projektbildern; „Bild vom Computer wählen“ lädt eine neue Datei in den Entwurf. Erst „Änderungen übernehmen“ überträgt Daten und neue Bilder gemeinsam ins Projekt; Verwerfen lässt den bisherigen Stand bestehen. Gemeinsame Veranstaltungsdaten aktualisieren die zugehörigen Seiten. Ein Doppelklick auf einen dynamischen Textbereich öffnet ebenfalls die Inhaltsansicht.

**Veranstaltungen hinzufügen und löschen:** Unter „Website-Dateien“ im Bereich „Veranstaltungen und Termine“ auf „＋ Veranstaltung hinzufügen“ klicken. Der neue Eintrag erhält leere Inhaltsfelder; der Veranstaltungsort wird als Vorschlag übernommen. Titel und Datum sind Pflichtfelder. „Veranstaltung löschen“ am jeweiligen Eintrag fragt mit „Behalten“ oder „Ja, Veranstaltung löschen“ nach. Hinzufügen und Löschen ändern zunächst nur den Entwurf; erst „Änderungen übernehmen“ aktualisiert die Website. „Entwurf verwerfen und schließen“ lässt den bisherigen Stand bestehen. Übernommene Änderungen lassen sich mit Rückgängig/Wiederholen zurücknehmen. Auch nach dem Löschen aller Veranstaltungen bleibt die Möglichkeit erhalten, die erste wieder anzulegen. Veranstaltungsbilder werden beim Löschen eines Eintrags nicht aus der Mediensammlung entfernt.

Die einfache Ansicht erkennt JSON und fest gespeicherte Daten in JavaScript-Dateien, ohne Website-Code auszuführen. Nicht als Daten erkennbare Dateien werden erklärt; Rohtext ist ausschließlich unter „Expertenansicht (Code)“ erreichbar. Vorhandene Skriptlogik und nicht bearbeitete Daten bleiben erhalten. `npm.cmd run test:content` prüft die Formularbearbeitung und dynamische Bilder mit einer isolierten Kopie des vollständigen Projekts, einschließlich Undo/Redo, Seitenwechsel, Speichern/Laden und extern geöffnetem Offline-Export. Ergebnisse stehen unter `test-results/dynamic-content/`. `npm.cmd run test:events` prüft zusätzlich Hinzufügen, Pflichtfelder, Löschen mit Bestätigung, Verwerfen, leere Listen sowie dauerhaft korrekte Events nach Speichern/Laden und im Export; Ergebnisse stehen unter `test-results/event-data/`.

`npm.cmd run test:media` prüft diese Abläufe offline mit der gebauten EXE einschließlich echtem Ziehen zwischen Medienleiste und Seite, Ersetzungsbestätigung, Abbrechen/Escape, Zuschnittvorschau, Doppelklick, Undo/Redo sowie einfachen Größen-, Farb- und Texteinstellungen, Wechsel der Bedienmodi und portablem Speichern. Ergebnisse und Screenshots stehen unter `test-results/media-usability/`.

### Responsive-Verhalten

| Bereich | Breite | Regel |
| --- | --- | --- |
| Desktop | Canvas 1200 CSS-Pixel, bei Platzmangel maßstäblich verkleinert | Basis-Styles |
| Tablet | Canvas 768 CSS-Pixel | Overrides von 768 bis einschließlich 1023 Pixel |
| Mobil | Canvas 375 oder quer 667 CSS-Pixel | Overrides bis einschließlich 767 Pixel |

Inhalte und HTML-Attribute gelten auf allen Geräten. Sichtbarkeit wird für jeden Gerätebereich getrennt eingestellt. Der Hamburger-Breakpoint der mitgelieferten Navbar ist unter „Projekt & Navigation“ unabhängig davon konfigurierbar, standardmäßig bis 767 Pixel. Importierte Websites behalten zusätzlich alle ursprünglichen Breakpoints und die Steuerung ihrer eigenen Navigation.

### Tastatur

| Kürzel | Aktion |
| --- | --- |
| Strg+N / Strg+O | Neu / Öffnen |
| Strg+S / Strg+Umschalt+S | Speichern / Speichern unter |
| Strg+Z / Strg+Y | Rückgängig / Wiederholen |
| Strg+Umschalt+Z | Wiederholen |
| Strg+D | Gewähltes Element duplizieren |
| Entf | Gewähltes Element löschen |
| Escape | Textbearbeitung verwerfen beziehungsweise Vorschau verlassen |

Während der Texteingabe bleiben die üblichen Textbearbeitungskürzel erhalten.

## Import und Export

„HTML importieren“ übernimmt die gewählte HTML-Datei und die weiteren HTML-Seiten ihres Ordners einschließlich Unterordnern als gemeinsames Projekt. Original-CSS bleibt erhalten: Variablen, komplexe Selektoren, Pseudoklassen, Animationen, `@font-face` und beliebige Media Queries werden durch die Browser-Engine ausgewertet. Lokale TTF-/OTF-/WOFF-Schriften, Bilder, Skripte und mitgelieferte Lizenzdateien werden im Projekt gespeichert.

SVGs, `b`, `details`, `summary`, Dialoge und `data-*`-Attribute bleiben erhalten. Im Bearbeitungsmodus werden importierte Skripte nicht ausgeführt. Die interaktive Vorschau führt die Originalskripte isoliert aus und unterstützt damit auch eigene Menüs, Karussells und Lightboxen. Bei tatsächlich fehlenden Ressourcen oder nicht unterstützten Einbettungen erscheint ein Importbericht. Details stehen in [docs/import.md](docs/import.md).

Der Export ist eine eigenständige Website ohne Editor-Bridge, React, Electron oder Tailwind-Laufzeit. Bei neu gebauten Seiten werden referenzierte Medien kopiert. Bei importierten Websites werden sämtliche importierten Ressourcen erhalten, da Skripte und Styles weitere Dateien dynamisch referenzieren können. Vor dem Überschreiben eines nicht leeren Zielordners wird nachgefragt. Unbeteiligte Dateien bleiben erhalten. Doppelte oder ungültige HTML-IDs sowie fehlende referenzierte Medien werden als Fehler gemeldet.

Formulare lassen sich gestalten und in der Vorschau ausfüllen. Die Vorschau prüft Eingaben ohne tatsächlichen Versand. Ein Versand der exportierten Website benötigt einen eigenen Server-Endpunkt im Attribut `action`. Hosting und serverseitige Anwendungen wie PHP-/CMS-Backends sind nicht Bestandteil des lokalen HTML-Imports.

## Entwicklung und Build

Voraussetzungen: Windows x64 und Node.js 24 oder eine für die festgeschriebenen Werkzeuge kompatible aktuelle LTS-Version. In PowerShell mit eingeschränkter Skriptausführung `npm.cmd` verwenden.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build:win
```

Unit-Tests erzeugen ihre benötigten Testdateien selbst oder verwenden eingebettete synthetische Testdaten. Websitebezogene E2E-Tests und Benchmarks sind optional und benötigen zusätzlich lokal bereitgestellte Website-Projekte beziehungsweise Testdateien unter `examples/` und `fixtures/`. Diese Ordner sind bewusst nicht im Repository enthalten.

`npm run dev` startet den Entwicklungsmodus. Die Abnahme erfolgt über die gebaute EXE. Startskripte entfernen eine gegebenenfalls geerbte `ELECTRON_RUN_AS_NODE`-Variable ausschließlich für den gestarteten Electron-Prozess.

Das Anwendungssymbol liegt in `resources/icon.ico` und `public/icon.png`. Es kann mit `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/generate-icon.ps1` aus dem mitgelieferten Zeichencode regeneriert werden.

Die End-to-End-Prüfung startet die EXE mit isoliertem Nutzerprofil und deaktiviertem Netzwerk. Native Dateidialoge erhalten automatisierte Antworten auf lokale Testpfade; Projekt-, Import-, Speicher- und Exportoperationen laufen durch die tatsächliche Anwendung. Für die unabhängige Prüfung der exportierten Websites benötigt `npm run test:e2e` lokal installiertes Google Chrome. Die Anwendung selbst benötigt keinen zusätzlichen Browser. Ergebnisse und Screenshots liegen unter `test-results/e2e/`. Der Benchmark erzeugt `fixtures/benchmark.wwb` mit 500 Elementen und 20 Bildern sowie `test-results/benchmark/results.json` mit Messdaten.

`npm run test:koko` prüft die konkrete Koko-Website einschließlich Skriptfunktionen und 15 Ganzseiten-Bildvergleichen. Ein abweichender Quellordner lässt sich über `WWB_KOKO_SITE` angeben. `WWB_EXECUTABLE_PATH` überschreibt bei Tests den Standardpfad der EXE.

Dokumentation: [Architektur](docs/architecture.md), [Import und Export](docs/import.md), [Galerie-Editor](docs/gallery-editor.md), [lokale Modelle](docs/local-model-workflow.md). Lokale Prüfberichte, Screenshots und Website-Testprojekte werden nicht veröffentlicht.
