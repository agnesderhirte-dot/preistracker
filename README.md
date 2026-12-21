# Preistracker

Beobachtet Kleinanzeigen nach Knaller-Preisen für Raspberry Pi 5 (16 GB, 8 GB, 8-GB-Set mit Kühler + NVMe) und M.2-2230/2242-NVMe-SSDs (512 GB, 1 TB).

- `vorfilter.js`: liest die Kleinanzeigen-Suchen ohne KI, sortiert Zubehör und verdächtige Angebote aus und gibt nur Knaller-Kandidaten aus.
- `.github/workflows/vorfilter.yml`: führt den Vorfilter alle 10 Minuten aus (GitHub lässt geplante Läufe oft ausfallen); neue Kandidaten landen in `kandidaten.txt`. Wechselt der Abruf zwischen OK und BLOCKIERT, steht das in `status.txt` und, wenn das Secret `NTFY_TOPIC` gesetzt ist, kommt eine ntfy-Nachricht.
- Ein neuer Eintrag in `kandidaten.txt` startet einen Claude-Cloud-Task, der die Anzeige auf Scam prüft und echte Knaller per Push-Nachricht meldet.
- `preise.json`: Preisverlauf (30 Tage), geprüfte und gemeldete Angebote.
