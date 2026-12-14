# Mannschaftsmeldung & Q-TTR (Rückrunde 2026/27)

Premium-Modul für die interne Vorbereitung der Mannschaftsmeldung. Die App
**prüft und dokumentiert**. Sie genehmigt nichts: Sperrvermerke erteilt die
zuständige Stelle, und die Meldung wird weiterhin **manuell in click-TT** eingetragen.
Spielplan, Abfragen, Termine und Rückmeldungen bleiben unverändert.

## Ablauf

1. **Import (Admin):** click-TT-„Q-TTR-Liste“ als PDF auswählen. Die Datei wird
   nur im Browser gelesen (pdf.js 3.11.174, SRI-geprüft).
   - Die Vorschau zeigt Zählkacheln (mit SBEM / ohne SBEM / nicht vergleichbar `*` / ohne Wert / SBNM-Sonderfall)
     und die Sonderfälle namentlich.
   - Danach läuft ein **Server-Probelauf** (`mm_import`, `p_speichern=false`).
   - Erst nach Bestätigung wird gespeichert. Übernommen werden nur Spieler mit SBEM.
   - Ein erneuter Import aktualisiert die Liste. Nicht mehr gelistete Spieler werden
     gelöscht, wenn sie nicht aufgestellt sind; aufgestellte bleiben erhalten und werden als „nicht mehr gelistet“ markiert.
2. **Aufstellen (MF/Admin):** Spieler aus dem gemeinsamen Pool (Suche, Q-TTR,
   „nur frei“) übernehmen, entweder mit **+** oder per Drag-and-drop.
   - Umsortieren mit ▲▼ oder Drag-and-drop.
   - Positionen werden fortlaufend vergeben (1.1 … 3.4).
   - Ein Spieler kann nur in einer Mannschaft stehen; das erzwingt der Server.
3. **Regelprüfung** (laufend, `js/meldung.js`, TTBW-WO Stand 01.07.2026, H 2.2–2.4):
   - Innerhalb einer Mannschaft gilt eine Toleranz von 35 Punkten,
     mannschaftsübergreifend von 50 Punkten (gegen alle oberen Mannschaften).
     Die Reihenfolge wird vollständig geprüft.
   - Nachwuchs erhält +35, Landeskader +70.
   - Spieler mit zusätzlicher Nachwuchs-Spielberechtigung (SBNM) werden beim Import nur als **Sonderfall** gekennzeichnet. Die Nachwuchs-Toleranz gilt erst, wenn der Admin sie in den Angaben bestätigt; bis dahin meldet die Prüfung einen Hinweis.
   - Ohne vergleichbaren Q-TTR-Wert (`*` oder kein Wert) gibt es einen Hinweis;
     die Einstufung legt die zuständige Stelle fest.
   - Ein Spieler mehr als 50 Punkte über einem Spieler einer oberen Mannschaft
     bekommt den Prüfhinweis **„Sperrvermerk vorgeschlagen“**.
     - Rückrunde (H 2.4): zulässig ist das nur zum Verbleib in der **bisherigen** Mannschaft.
     - Ohne Angabe der bisherigen Mannschaft wird der Vermerk **nie** als zulässig bewertet („Angabe fehlt“).
     - Alle Spieler darüber in derselben Mannschaft erhalten den Hinweis „Folge“.
   - Vorhandene Sperrvermerke: „Vorrunde“ (Angabe des Admins) und
     **„click-TT bestätigt“** werden getrennt vom App-Vorschlag geführt.
4. **Status je Mannschaft:** in Bearbeitung → eingereicht (MF) → **intern
   freigegeben (nur Admin)**.
   - Eine freigegebene Aufstellung ist gesperrt, bis der Admin die Freigabe zurücknimmt.
   - Jede Änderung setzt den Status auf „in Bearbeitung“ zurück.
5. **Export:** PDF und Excel mit Position, Q-TTR, Sperrvermerk-Art und allen Hinweisen.

## Rechte (serverseitig erzwungen)

| Aktion | anon | MF | Admin |
|---|---|---|---|
| Pool, Aufstellungen, Status lesen | – | alle Mannschaften | alle |
| Eigene Aufstellung speichern, einreichen | – | nur eigene | alle |
| Import, Angaben (Vorrunde, SV, Nachwuchs, Landeskader) | – | – | ✓ |
| Intern freigeben / Freigabe zurücknehmen | – | – | ✓ |

Spieler haben keinen Zugang und kein Login.

## Technik

| Datei | Zweck |
|---|---|
| `supabase/migrations/20261214000100_mannschaftsmeldung.sql` | Migration 10: Tabellen `mm_meldung`, `mm_spieler`, `mm_aufstellung`, `mm_status`; RLS nur lesend; RPCs `mm_mannschaften`, `mm_import`, `mm_spieler_angaben`, `mm_aufstellung_speichern`, `mm_status_setzen` |
| `supabase/rollback/R10_mannschaftsmeldung_entfernen.sql` | Rückfall: entfernt ausschließlich die `mm_*`-Objekte |
| `supabase/tests/95_mannschaftsmeldung.sql` | 37 pgTAP-Tests (Positiv/Negativ je Rolle) |
| `js/meldung.js` | PDF-Auswertung, Importvorschau, Regelprüfung (reine Funktionen, Unit-Tests) |
| `js/meldung-daten.js` | einzige Datenzugriffsschicht des Moduls |
| `meldung.html`, `meldung-app.js` | Oberfläche (Premium-Design des Leitstands) |
| `tests/unit-meldung.test.js`, `tests/dom-meldung.test.js` | Unit- und DOM-Tests |
| `tests/visuell/meldung.spec.js` | Browserlauf mit synthetischer PDF: `scripts/staging.sh meldung` |

- Migration 10 ist additiv; bestehende Tabellen, Policies und `sr_*` bleiben unberührt.
  `db-test.sh` Stufe 5 prüft das, ebenso Idempotenz und R10.
- Supabase-spezifisch sind nur `auth.uid()` (über die vorhandenen `private.*`-Helfer)
  und die Rolle `authenticated`. Alles Übrige ist Standard-PostgreSQL.
- Der PDF-Parser ist an das Spaltenbild der click-TT-Liste gebunden
  (Kopf „Q-TTR“ / „Name, Vorname“ / „Spielberechtigung“, Datumszeile).
  Weicht das Layout ab, bricht die Vorschau mit einer Meldung ab; es wird nichts gespeichert.
- Echte Vereinsdaten liegen nur lokal in `Exchange/` (gitignored). Alle Tests
  verwenden synthetische Daten.

## Produktivsetzung (nur mit Freigabe)

1. Verifiziertes Backup.
2. Migration 10 auf Produktion anwenden.
3. `meldung.html`, `meldung-app.js` und `js/meldung*.js` ausliefern (Merge nach `main`).
4. Der Admin importiert die Q-TTR-Liste über die Oberfläche.

Rückfall: Frontend per `git revert`, Datenbank per `R10`. R10 löscht dabei die
Meldungsdaten, vorher also exportieren.
