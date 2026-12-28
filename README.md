# Preistracker

Beobachtet Kleinanzeigen nach Knaller-Preisen für Raspberry Pi 5 (16 GB, 8 GB, 8-GB-Set mit Kühler + NVMe) und M.2-2230/2242-NVMe-SSDs (512 GB, 1 TB).

- `vorfilter.js`: liest die Kleinanzeigen-Suchen ohne KI, sortiert Zubehör und verdächtige Angebote aus und gibt nur Knaller-Kandidaten aus.
- `.github/workflows/vorfilter.yml`: führt den Vorfilter alle 10 Minuten aus (GitHub lässt geplante Läufe oft ausfallen); neue Kandidaten landen in `kandidaten.txt`. Wechselt der Abruf zwischen OK und BLOCKIERT, steht das in `status.txt` und, wenn das Secret `NTFY_TOPIC` gesetzt ist, kommt eine ntfy-Nachricht.
- Ein neuer Eintrag in `kandidaten.txt` startet einen Claude-Cloud-Task, der die Anzeige auf Scam prüft und echte Knaller per Push-Nachricht meldet.
- `preise.json`: Preisverlauf (30 Tage), geprüfte und gemeldete Angebote.

## Bambu-Lab-Filament (`bambu/`)

Prüft einmal am Tag PLA, PETG und ABS im Bambu-Lab-EU-Shop. Gewertet wird der Preis je Rolle beim Kauf von 3 Rollen in 3 verschiedenen Farben; Mengenrabatte ab 4 Rollen lösen deshalb keine Meldung aus.

- `bambu/einstellungen.json`: Rollenzahl, Preisgrenzen (sehr gut bis 10,99 €, gut bis 14,99 €) und Sorten.
- `bambu/api/preise.js`: Vercel-Funktion in Frankfurt, die den Shop liest (GitHub-Server landen im US-Shop).
- `.github/workflows/bambu.yml`: täglicher Lauf morgens, mittags ein Ersatztermin. Schreibt `bambu/daten.json` und schickt neue oder billigere Angebote per ntfy.
- `bambu/api/melden.js`: verschickt die ntfy-Nachricht. Der Kanal steht in der Vercel-Variable `NTFY_TOPIC`; senden darf nur der GitHub-Job dieses Repos.
- `bambu/index.html`: Übersicht auf Vercel.
- Tests: `node --test bambu/test/test.mjs`
