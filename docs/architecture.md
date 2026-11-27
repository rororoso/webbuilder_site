# Architektur ab Version 1.1

React und ein zentraler Zustand-Store verwalten Dokumentbefehle, Auswahl, Gerätekontext sowie Undo/Redo. Das Projektformat erweitert die bisherigen Version-1-Projekte um optionale Seiten, den aktiven Seitenpfad, Original-Kopfmetadaten und Original-CSS. Ältere Projekte können weiterhin geöffnet werden. Beim Seitenwechsel wird der bearbeitete Stand der aktuellen Seite erhalten.

`Project.root`, Titel, Sprache und `source` bilden die aktive Seite ab. `pageList` verbindet diesen Stand mit den übrigen Projektseiten. `syncPage` übernimmt Dokumentänderungen in die Seitenliste. Ressourcen besitzen zusätzlich zum internen Asset-Identifier einen optionalen Originalpfad. Alle Projektdateien und Medien bleiben innerhalb der `.wwb` portabel gespeichert.

Der Import verwendet parse5 für den Elementbaum und PostCSS plus postcss-value-parser für Stylesheet-/Ressourcenverweise. CSS wird nicht mehr auf eine kleine Auswahl von Selektoren und Breakpoints reduziert. Die Originaldateien für CSS und JavaScript bleiben als Ressourcen erhalten; für den Bearbeitungs-Canvas werden CSS-URLs auf eingebettete Ressourcen abgebildet. HTML-Texte, SVG-Attribute und Leerzeichen bleiben im Modell erhalten.

Der Bearbeitungs-Canvas ist ein iframe mit `allow-same-origin allow-forms` und ohne `allow-scripts`. Die vertrauenswürdige Bridge im übergeordneten Editor übernimmt Auswahl, Textänderung und Drag-and-Drop. Fonts und Medien werden aus eingebetteten Daten geladen. Originalskripte erhalten hier keine Ausführungsmöglichkeit.

Die interaktive Vorschau einer importierten Website ist davon getrennt: Electron registriert das standardkonforme lokale Protokoll `wwb-site`. Der Main-Prozess veröffentlicht ausschließlich validierte Projektressourcen in einem begrenzten Speicher-Cache. Es gibt keinen frei adressierbaren Dateisystemserver. Das Vorschau-iframe erlaubt Skripte und Formulare, jedoch keine gemeinsame Herkunft mit dem Editor. Parent-DOM und Node-/Preload-APIs bleiben unzugänglich; dies wird im Koko-Test geprüft. Die CSP blockiert Netzwerkverbindungen, fremde Frames und tatsächlichen Formularversand.

Eine kleine ausschließlich in der Vorschau ergänzte Bridge meldet Seitenwechsel, Scrollpositionen und Menüzustände über `postMessage`. Der Editor prüft Frame-Quelle und Sitzungstoken. Seitenwechsel allein veröffentlichen das Projekt nicht erneut; bereits im iframe erfolgte Navigationen werden nicht durch eine zweite Navigation des Editors zurückgesetzt. Eine Ladeanzeige schützt die Initialisierungsphase. Bei unverkleinerter Darstellung bleibt das iframe ohne CSS-Transformation, damit gescrollte Inhalte korrekt Mausereignisse erhalten.

Canvas und Export verwenden denselben HTML-/CSS-Serializer. Importierte Websites behalten ihre Originalressourcen und Pfade. Eigene Änderungen erhalten zusätzliche CSS-Regeln; bei Bedarf wird ein separates Stylesheet ausgegeben. Der Export enthält die Originalskripte und eventuell benötigte Komponenten-Laufzeit, aber keine Vorschau-Bridge oder Editor-Abhängigkeiten. Projektdateien werden atomar über temporäre Dateien und Umbenennen gespeichert.

Der entpackte Windows-Build liegt unter `dist/win-unpacked`. Der gesamte Ordner gehört zur Anwendung. `build:win` erzeugt ausschließlich diesen Windows-x64-Build. Der explizite Befehl `build:setup` erzeugt zusätzlich den NSIS-Installer `dist/WinWebBuilder-Setup-<Version>.exe` mit deutschem Assistenten und wählbarem Installationsordner. Beide Buildvarianten verwenden dieselbe Anwendung und App-ID.

Technische Grundlagen: [Electron-Protokoll-API](https://www.electronjs.org/docs/latest/api/protocol) und [Electron-Sicherheitshinweise](https://www.electronjs.org/docs/latest/tutorial/security).
