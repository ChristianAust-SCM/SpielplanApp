'use strict';
// Mannschaftsmeldung & Q-TTR – Oberfläche (jsdom, synthetische Daten)
const test = require('node:test');
const assert = require('node:assert/strict');
const { seiteLaden, warten, supabaseMock } = require('./hilfen-dom.js');

const XSS = '<img src=x onerror="window.__xss=1">';
const M1 = '00000000-0000-4000-c000-000000000001', M2 = '00000000-0000-4000-c000-000000000002', M3 = '00000000-0000-4000-c000-000000000003';
const MELD = '00000000-0000-4000-9000-000000000001';
const P = n => '00000000-0000-4000-9100-0000000000' + String(n).padStart(2, '0');

function spieler(n, name, qttr, extra = {}) {
  return { id: P(n), meldung_id: MELD, name, jahrgang: 1990, geschlecht: 'm', qttr, qttr_status: 'vergleichbar', spielberechtigung: 'SBEM',
           in_liste: true, nachwuchs: false, landeskader: false, vorrunde_mannschaft_id: null, vorrunde_sperrvermerk: false, sperrvermerk_clicktt: false, ...extra };
}

async function seite(rolle, { aufstellung, status, extra } = {}) {
  const rpcAufrufe = [];
  const mock = supabaseMock({
    session: { user: { id: '00000000-0000-4000-a000-0000000000b1', email: 'mf@test.invalid' } },
    tabellen: {
      nutzer_rollen: [{ mannschaft_id: M1, rolle }],
      mm_meldung: [{ id: MELD, saison: '2026/27', halbrunde: 'Rückrunde', stichtag: '2026-12-11', importiert_am: '2026-12-14T10:00:00Z' }],
      mm_spieler: [spieler(1, 'Synthetik, Anton', 1700), spieler(2, 'Synthetik, ' + XSS, 1650), spieler(3, 'Synthetik, Carla', 1600),
                   spieler(4, 'Synthetik, Dora', 1400, { qttr_status: 'nicht_vergleichbar' }), spieler(5, 'Synthetik, Emil', null, { qttr_status: 'fehlt' })]
                   .concat(extra ? [6, 7, 8, 9, 10].map(n => spieler(n, 'Synthetik, Nr' + n, 1600 - (n - 5) * 10)) : []),
      mm_aufstellung: aufstellung || [{ spieler_id: P(3), mannschaft_id: M1, position: 1 }, { spieler_id: P(1), mannschaft_id: M2, position: 1 }],
      mm_status: status || []
    },
    rpc: {
      mm_mannschaften: { data: [{ id: M1, name: '1. Mannschaft', nr: 1, min_spieler: 6 }, { id: M2, name: '2. Mannschaft', nr: 2, min_spieler: 6 },
                                { id: M3, name: '3. Mannschaft', nr: 3, min_spieler: 4 }], error: null },
      mm_aufstellung_speichern: (a) => { rpcAufrufe.push(JSON.parse(JSON.stringify(a))); return { data: a.p_spieler.length, error: null }; },
      mm_status_setzen: (a) => { rpcAufrufe.push(JSON.parse(JSON.stringify(a))); return { data: null, error: null }; }
    }
  });
  const s = seiteLaden('meldung.html', { mock });
  await warten(30);
  return { ...s, mock, rpcAufrufe };
}
const klick = async (el, w) => { el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await warten(30); };

test('Meldung: Spielerpool mit Q-TTR und Sonderfällen, Namen nur als Text', async () => {
  const { document, window } = await seite('mf');
  assert.equal(window.__xss, undefined);
  assert.equal(document.querySelectorAll('img').length, 0);
  const pool = document.querySelector('.pool').textContent;
  assert.match(pool, /Synthetik, <img/);
  assert.match(pool, /nicht vergleichbar/);
  assert.match(pool, /ohne Q-TTR/);
  assert.match(pool, /2\.1/, 'in anderer Mannschaft belegter Spieler zeigt seine Position');
});

test('Meldung: MF bearbeitet die eigene Mannschaft, Speichern über Serverfunktion', async () => {
  const { document, window, rpcAufrufe } = await seite('mf');
  assert.match(document.querySelector('.panel-titel + .panel-zusatz, #inhalt').textContent, /1\. Mannschaft/);
  await klick(document.querySelector(`[data-aktion="hinzufuegen"][data-id="${P(2)}"]`), window);
  assert.deepEqual(Array.from(document.querySelectorAll('.auf-zeile .pos')).map(e => e.textContent), ['1.1', '1.2']);
  await klick(document.querySelector(`[data-aktion="hoch"][data-id="${P(2)}"]`), window);
  await klick(document.querySelector('[data-aktion="speichern"]'), window);
  assert.deepEqual(rpcAufrufe[0], { p_meldung_id: MELD, p_mannschaft_id: M1, p_spieler: [P(2), P(3)] });
});

test('Meldung: fremde Mannschaft ist für den MF nur lesbar', async () => {
  const { document, window } = await seite('mf');
  await klick(document.querySelector(`[data-aktion="reiter"][data-mid="${M2}"]`), window);
  assert.equal(document.querySelectorAll('[data-aktion="hinzufuegen"]').length, 0);
  assert.equal(document.querySelectorAll('[data-aktion="speichern"]').length, 0);
  assert.equal(document.querySelectorAll('[data-aktion="angaben"]').length, 0);
  assert.match(document.getElementById('inhalt').textContent, /Nur der Mannschaftsführer dieser Mannschaft/);
});

test('Meldung: MF sieht weder Import noch Gesamtprüfung noch Freigabe', async () => {
  const { document } = await seite('mf');
  assert.equal(document.querySelectorAll('[data-aktion="import"]').length, 0);
  assert.equal(document.querySelectorAll('[data-mid="gesamt"]').length, 0);
  assert.equal(document.querySelectorAll('[data-status="freigegeben"]').length, 0);
});

test('Meldung: Admin startet in der Gesamtprüfung mit Sperrvermerk-Prüfhinweis', async () => {
  // 2.1 (1700) ist 100 Punkte stärker als 1.1 (1600) → Abweichung > 50
  const { document } = await seite('admin');
  assert.ok(document.querySelector('[data-mid="gesamt"].active'));
  assert.ok(document.querySelector('[data-aktion="import"]'));
  const text = document.getElementById('inhalt').textContent;
  assert.match(text, /Sperrvermerk prüfen/);
  assert.match(text, /Bisherige Mannschaft unbekannt/);
  assert.match(text, /Sperrvermerk vorgeschlagen/);
  assert.match(text, /genehmigt nichts/);
});

test('Meldung: freigegebene Mannschaft ist gesperrt, Admin kann zurücknehmen', async () => {
  const { document, window, rpcAufrufe } = await seite('admin', { status: [{ mannschaft_id: M1, status: 'freigegeben', geaendert_am: '2026-12-14T10:00:00Z' }] });
  await klick(document.querySelector(`[data-aktion="reiter"][data-mid="${M1}"]`), window);
  assert.equal(document.querySelectorAll('[data-aktion="speichern"]').length, 0);
  assert.match(document.getElementById('inhalt').textContent, /Intern freigegeben/);
  await klick(document.querySelector('[data-status="in_bearbeitung"]'), window);
  assert.deepEqual(rpcAufrufe[0], { p_meldung_id: MELD, p_mannschaft_id: M1, p_status: 'in_bearbeitung' });
});

test('Meldung: nur benötigte Spalten, kein select(*)', async () => {
  const { mock } = await seite('admin');
  mock.aufrufe.filter(a => a.m === 'select').forEach(a => assert.ok(!/(^|[\s,(])\*/.test(a.args[0]), a.args[0]));
});

// ---- Statusanzeige der Regelprüfung (leer / unvollständig / vollständig) ----
const status = (d) => Array.from(d.querySelectorAll('.befunde .befund')).map(e => e.className.replace('befund ', '') + ': ' + e.textContent.trim());

test('Regelprüfung: leere Aufstellung ist neutral, nicht grün', async () => {
  const { document } = await seite('mf', { aufstellung: [] });
  const s = status(document);
  assert.deepEqual(s, ['bf-offen: Noch keine Aufstellung. Regelprüfung ausstehend.']);
  assert.equal(document.querySelectorAll('.befunde .bf-ok').length, 0);
});

test('Regelprüfung: unvollständige Aufstellung meldet X von Y, nicht grün', async () => {
  const { document } = await seite('mf');                     // 1. Mannschaft: 1 Spieler
  const s = status(document);
  assert.ok(s.some(t => t === 'bf-pruefung: 1. MannschaftAufstellung unvollständig: 1 von 6 Spielern.Sollstärke'), s.join(' | '));
  assert.equal(document.querySelectorAll('.befunde .bf-ok').length, 0);
});

test('Regelprüfung: vollständige Aufstellung ohne Befund ist grün', async () => {
  const sechs = [3, 6, 7, 8, 9, 10];
  const { document } = await seite('mf', { aufstellung: sechs.map((n, i) => ({ spieler_id: P(n), mannschaft_id: M1, position: i + 1 })), extra: true });
  const s = status(document);
  assert.deepEqual(s, ['bf-ok: Keine Auffälligkeiten festgestellt.WO H 2.2–2.4']);
});

test('Gesamtprüfung: keine Konformitätsmeldung, solange Aufstellungen fehlen', async () => {
  const { document } = await seite('admin');                  // 3. Mannschaft leer
  const s = status(document);
  assert.match(s[0], /^bf-offen: Gesamtprüfung ausstehend: noch keine Aufstellung für 3\. Mannschaft\.$/);
  assert.equal(document.querySelectorAll('.befunde .bf-ok').length, 0);
  assert.ok(s.some(t => /Sperrvermerk prüfen/.test(t)), 'erkennbare Verstöße bleiben sichtbar');
});
