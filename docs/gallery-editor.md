# Fotogalerie bearbeiten – Version 1.6.0

Die Koko-Fotogalerie wird wie der Zeitstrahl in einem eigenen Entwurfsdialog
bearbeitet. Unterstützt sind die aktuelle Fotoseite mit Eventalben und
`data-gallery` sowie die frühere Galerie auf `einblicke.html`.

1. Das Website-Projekt öffnen und oben **Fotogalerie bearbeiten** wählen.
   Alternativ auf der Fotoseite ein Album doppelklicken oder unter
   **Events bearbeiten → Inhaltsbereich** die Fotogalerie wählen.
2. Links ein Album auswählen oder **Album hinzufügen** anklicken.
3. Albumtitel, optionales Eventdatum, Beschreibung und Fotocredit eintragen.
   Bei der aktuellen Koko-Seite ist zusätzlich die Kategorie bearbeitbar.
4. Mit **Fotos vom Computer hinzufügen** mehrere Bilder gemeinsam auswählen.
   Vorhandene Medien lassen sich über **Bild aus Mediensammlung** hinzufügen.
5. Pro Foto die Bildbeschreibung und bei Bedarf einen abweichenden Fotocredit
   angeben. Ein Bild kann aus der Mediensammlung oder vom Computer ersetzt
   werden. Lightbox und Vorschaubilder werden gemeinsam aktualisiert.
6. Alben und Fotos per Ziehen oder mit den Sortierschaltflächen verschieben.
   Entfernen verlangt eine Bestätigung. Mindestens ein Album bleibt erhalten;
   alle Fotos eines Albums können entfernt und später neu hinzugefügt werden.
7. Die **Website-Vorschau des Albums** zeigt den aktuellen Entwurf ohne laufende
   Website-Skripte. **Änderung rückgängig** und **Wiederholen** gelten zunächst
   nur im Dialog. **Abbrechen** fragt bei Änderungen, ob der Entwurf verworfen
   werden soll; dabei bleiben auch neue Bilddateien außerhalb des Projekts.
8. **Änderungen übernehmen** aktualisiert das Projekt mit einem Undo-Schritt.
   Anschließend wie gewohnt **Speichern** oder **Website exportieren** nutzen.

Neue Alben übernehmen das Website-Layout, aber keine alten Eventdaten oder Fotos.
Neue Bilddateien werden im Projekt eingebettet. Das Originalverzeichnis der
Website wird nicht verändert. Die Lightbox der Website bleibt beim Export
erhalten und verwendet bei ersetzten Bildern die neue Datei.

Automatisierte Prüfungen: `npm.cmd test`, `npm.cmd run typecheck`,
`npm.cmd run lint` und nach `npm.cmd run build:win` der gezielte Ablauf
`npm.cmd run test:gallery`. Screenshots und Protokoll stehen unter
`test-results/gallery/`.
