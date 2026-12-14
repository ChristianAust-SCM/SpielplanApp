'use strict';
// Mannschaftsmeldung & Q-TTR: PDF-Auswertung und Regelprüfung (WO H 2.2–2.4)
// Ausschließlich synthetische Daten.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/meldung.js');

// Synthetische Seite im Layout der click-TT-„Q-TTR-Liste“
function seite(zeilen) {
  const it = (str, x, y) => ({ str, x, y });
  const items = [
    it('Tischtennis Baden-Württemberg e.V.', 43, 739), it('Testverein (1234567)', 43, 718), it('Q-TTR-Liste', 43, 699),
    it('Q-TTR', 43, 677), it('Q-TTR', 388, 677), it('Q-TTR', 448, 677), it('Q-TTR', 507, 677),
    it('Name, Vorname', 102, 671), it('Spielberechtigung', 264, 671),
    it('11.12.26', 43, 666), it('11.08.26', 388, 666), it('11.05.26', 448, 666), it('11.02.26', 507, 666)
  ];
  zeilen.forEach(([q, name, sb, alt], i) => {
    const y = 654 - i * 11.5;
    items.push(it(q, 43, y), it(name, 102, y), it(sb, 264, y), it(alt || q, 388, y), it(alt || q, 448, y), it(alt || q, 507, y));
  });
  items.push(it('Für den Mannschaftsspielbetrieb gilt:', 43, 201), it('Seite 1 von 1', 300, 73));
  return items;
}

test('PDF: Spalten, Stichtag und Sonderfälle werden erkannt', () => {
  const l = M.liesQttrListe([seite([
    ['1800', 'Synthetik, Alfa (1990/m)', 'SBEM', '1790'],
    ['1700*', 'Synthetik, Bravo (1980/w)', 'SBEM, SBSM'],
    ['-', 'Synthetik, Charlie (1999/m)', 'SBEM'],
    ['1500', 'Synthetik, Delta (1970/m)', '-'],
    ['1400', 'Synthetik, Echo (2010/w)', 'SBNM, SBEM']
  ])]);
  assert.equal(l.verein, 'Testverein (1234567)');
  assert.equal(l.stichtag, '2026-12-11');
  assert.equal(l.spieler.length, 5);
  assert.deepEqual(l.spieler[0], { name: 'Synthetik, Alfa', jahrgang: 1990, geschlecht: 'm', qttr: 1800, qttr_status: 'vergleichbar',
    spielberechtigung: 'SBEM', sbem: true, sbnm: false, seite: 1 });
  assert.equal(l.spieler[0].qttr, 1800, 'Q-TTR aus der Stichtagsspalte, nicht aus älteren Spalten');
  assert.deepEqual([l.spieler[1].qttr, l.spieler[1].qttr_status], [1700, 'nicht_vergleichbar']);
  assert.deepEqual([l.spieler[2].qttr, l.spieler[2].qttr_status], [null, 'fehlt']);
  assert.equal(l.spieler[3].sbem, false);
  assert.equal(l.spieler[4].sbnm, true);
  assert.deepEqual(l.fehler, []);
});

test('PDF-Vorschau: nur SBEM wird übernommen, Sonderfälle getrennt ausgewiesen', () => {
  const l = M.liesQttrListe([seite([
    ['1800', 'Synthetik, Alfa (1990/m)', 'SBEM'], ['1700*', 'Synthetik, Bravo (1980/w)', 'SBEM, SBSM'],
    ['-', 'Synthetik, Charlie (1999/m)', 'SBEM'], ['1500', 'Synthetik, Delta (1970/m)', '-']
  ])]);
  const v = M.importVorschau(l, '2026-12-11');
  assert.equal(v.uebernehmen.length, 3);
  assert.equal(v.ohneSbem, 1);
  assert.equal(v.nichtVergleichbar.length, 1);
  assert.equal(v.ohneWert.length, 1);
  assert.ok(v.ok);
  assert.deepEqual(M.rpcSpieler(v).map(s => s.name), ['Synthetik, Alfa', 'Synthetik, Bravo', 'Synthetik, Charlie']);
  assert.match(M.importVorschau(l, '2026-05-11').hinweise[0], /weicht vom Q-TTR-Stichtag/);
});

test('PDF: fremdes Dokument und unzulässige Zeichen werden gemeldet', () => {
  assert.match(M.liesQttrListe([[{ str: 'Irgendein Text', x: 10, y: 10 }]]).fehler[0], /Keine Q-TTR-Liste erkannt/);
  const l = M.liesQttrListe([seite([['1500', '<img>, X (1990/m)', 'SBEM']])]);
  assert.equal(l.spieler.length, 0);
  assert.match(l.fehler.join(), /Unzulässige Zeichen/);
});

// ---------------------------------------------------------------- Regeln
let n = 0;
const sp = (qttr, extra = {}) => ({ id: 'p' + (++n), name: 'Spieler ' + n, qttr, qttr_status: 'vergleichbar',
  nachwuchs: false, landeskader: false, in_liste: true, vorrunde_nr: null, vorrunde_sperrvermerk: false, sperrvermerk_clicktt: false, ...extra });
const MS = [{ id: 'm1', nr: 1, min: 6 }, { id: 'm2', nr: 2, min: 6 }, { id: 'm3', nr: 3, min: 4 }];
const pruefe = (a1, a2 = [], a3 = []) => M.pruefeMeldung({ mannschaften: MS, aufstellung: { m1: a1, m2: a2, m3: a3 } });
const arten = (e, art) => e.befunde.filter(b => b.art === art);

test('Regel: Positionen 1.1 … 3.4 und Sollstärke 6/6/4', () => {
  const e = pruefe([sp(1900), sp(1890), sp(1880), sp(1870), sp(1860), sp(1850)], [sp(1700)], [sp(1500), sp(1490), sp(1480), sp(1470)]);
  assert.deepEqual(e.eintraege.map(x => x.code).slice(5, 8), ['1.6', '2.1', '3.1']);
  assert.equal(e.proMannschaft[1].ampel, 'gruen');
  assert.equal(e.proMannschaft[2].ampel, 'orange', '2. Mannschaft: 1 von 6');
  assert.equal(e.proMannschaft[3].ampel, 'gruen');
  const soll = e.befunde.filter(b => b.regel === 'Sollstärke');
  assert.equal(soll.length, 1);
  assert.deepEqual([soll[0].art, soll[0].nr, soll[0].code, soll[0].text],
    ['pruefung', 2, '2. Mannschaft', 'Aufstellung unvollständig: 1 von 6 Spielern.']);
  assert.equal(pruefe([], [], []).proMannschaft[1].ampel, 'leer');
});

test('Regel H 2.3: 35 Punkte innerhalb der Mannschaft – genau 35 erlaubt, 36 nicht', () => {
  assert.equal(arten(pruefe([sp(1500), sp(1535)]), 'fehler').length, 0);
  const e = pruefe([sp(1500), sp(1536)]);
  assert.equal(arten(e, 'fehler').length, 1);
  assert.match(arten(e, 'fehler')[0].text, /36 Punkte stärker.*Toleranz innerhalb der Mannschaft: 35/);
});

test('Regel H 2.3: vollständige Reihenfolge, nicht nur Nachbarn', () => {
  // Nachbarn je +20, aber 1.4 ist 60 stärker als 1.1
  const e = pruefe([sp(1500), sp(1520), sp(1540), sp(1560)]);
  const f = arten(e, 'fehler');
  assert.ok(f.some(b => b.code === '1.3'), '1.3 ist 40 stärker als 1.1');
  assert.ok(f.some(b => b.code === '1.4' && /60 Punkte stärker/.test(b.text)), 'größte Abweichung wird genannt');
});

test('Regel H 2.3: 50 Punkte mannschaftsübergreifend – genau 50 erlaubt, 51 → Sperrvermerk-Prüfhinweis', () => {
  assert.equal(Object.keys(pruefe([sp(1500)], [sp(1550)]).sperrvermerke).length, 0);
  const b = sp(1551);
  const e = pruefe([sp(1500)], [b]);
  assert.equal(e.sperrvermerke[b.id].art, 'vorgeschlagen');
  assert.equal(e.sperrvermerke[b.id].zulaessigkeit, 'unklar', 'ohne bisherige Mannschaft nicht als zulässig bewertbar');
  assert.match(arten(e, 'pruefung')[0].text, /Bisherige Mannschaft unbekannt/);
});

test('Regel H 2.3: Nachwuchs +35 (85/70), Landeskader +70 (120/105)', () => {
  assert.equal(Object.keys(pruefe([sp(1500)], [sp(1585, { nachwuchs: true })]).sperrvermerke).length, 0);
  assert.equal(Object.keys(pruefe([sp(1500)], [sp(1586, { nachwuchs: true })]).sperrvermerke).length, 1);
  assert.equal(arten(pruefe([sp(1500), sp(1570, { nachwuchs: true })]), 'fehler').length, 0);
  assert.equal(arten(pruefe([sp(1500), sp(1571, { nachwuchs: true })]), 'fehler').length, 1);
  assert.equal(Object.keys(pruefe([sp(1500)], [sp(1620, { landeskader: true })]).sperrvermerke).length, 0);
  assert.equal(arten(pruefe([sp(1500), sp(1606, { landeskader: true })]), 'fehler').length, 1);
});

test('Regel H 2.4: Rückrunde – Sperrvermerk nur zum Verbleib in der bisherigen Mannschaft', () => {
  const bleibt = sp(1600, { vorrunde_nr: 2 });
  const e1 = pruefe([sp(1500)], [bleibt]);
  assert.equal(e1.sperrvermerke[bleibt.id].zulaessigkeit, 'moeglich');
  assert.equal(arten(e1, 'fehler').length, 0);
  const wechsel = sp(1600, { vorrunde_nr: 3 });
  const e2 = pruefe([sp(1500)], [wechsel]);
  assert.equal(e2.sperrvermerke[wechsel.id].zulaessigkeit, 'nicht_zulaessig');
  assert.equal(e2.proMannschaft[2].ampel, 'rot');
});

test('Regel H 2.4: über dem Spieler gemeldete Mannschaftskameraden erhalten Folge-Hinweis', () => {
  const oben1 = sp(1450), oben2 = sp(1440), betroffen = sp(1600, { vorrunde_nr: 2 }), unten = sp(1430);
  const e = pruefe([sp(1500)], [oben1, oben2, betroffen, unten]);
  assert.equal(e.sperrvermerke[betroffen.id].art, 'vorgeschlagen');
  assert.equal(e.sperrvermerke[oben1.id].art, 'folge');
  assert.equal(e.sperrvermerke[oben2.id].art, 'folge');
  assert.equal(e.sperrvermerke[unten.id], undefined);
});

test('Sperrvermerk: vorgeschlagen und in click-TT bestätigt werden unterschieden', () => {
  const b = sp(1600, { sperrvermerk_clicktt: true, vorrunde_nr: 2 });
  const e = pruefe([sp(1500)], [b]);
  assert.equal(e.sperrvermerke[b.id].art, 'bestaetigt');
  assert.equal(arten(e, 'pruefung').filter(x => x.spieler_id).length, 0, 'kein offener Prüfhinweis zum Spieler');
  assert.match(arten(e, 'hinweis')[0].text, /in click-TT bestätigten Sperrvermerk gedeckt/);
});

test('Bestehender Vorrunden-Sperrvermerk: keine obere Mannschaft, Fortbestand, Löschung', () => {
  const hoch = sp(1400, { vorrunde_nr: 2, vorrunde_sperrvermerk: true });
  assert.match(arten(pruefe([sp(1500), hoch]), 'fehler')[0].text, /in keiner oberen Mannschaft/);
  const runter = sp(1600, { vorrunde_nr: 2, vorrunde_sperrvermerk: true });
  assert.match(arten(pruefe([sp(1500)], [], [runter]), 'fehler').map(b => b.text).join(), /besteht fort – Meldung in einer anderen Mannschaft nicht erlaubt/);
  const frei = sp(1480, { vorrunde_nr: 2, vorrunde_sperrvermerk: true });
  assert.match(arten(pruefe([sp(1500)], [frei]), 'hinweis')[0].text, /Löschung .* kann beantragt werden/);
});

test('Sonderfälle: ohne vergleichbaren Q-TTR nicht in Toleranzprüfung, aber gekennzeichnet', () => {
  const stern = sp(1900, { qttr_status: 'nicht_vergleichbar' }), ohne = sp(null, { qttr_status: 'fehlt' });
  const e = pruefe([sp(1500), stern, ohne]);
  assert.equal(arten(e, 'fehler').length, 0);
  assert.equal(arten(e, 'pruefung').filter(b => /zuständige Stelle/.test(b.text)).length, 2);
  const x = M.exportZeilen(e);
  assert.deepEqual(x.map(r => r.qttr), ['1500', '1900*', '–']);
});

test('Pool: Suche, nur freie Spieler, Sortierung nach Q-TTR', () => {
  const p = [sp(1500, { name: 'Muster, Anna' }), sp(null, { name: 'Muster, Bert', qttr_status: 'fehlt' }), sp(1700, { name: 'Probe, Carl' })];
  assert.deepEqual(M.poolFiltern(p, '', {}, false).map(s => s.name), ['Probe, Carl', 'Muster, Anna', 'Muster, Bert']);
  assert.deepEqual(M.poolFiltern(p, 'muster', { [p[0].id]: 'm1' }, true).map(s => s.name), ['Muster, Bert']);
});

test('SBNM: Sonderfall ohne ungeprüfte Nachwuchs-Toleranz', () => {
  // 1571 in der 2. Mannschaft ist 71 Punkte über 1500: ohne Bestätigung keine +35-Toleranz
  const ohne = pruefe([sp(1500)], [sp(1571, { spielberechtigung: 'SBNM, SBEM' })]);
  assert.equal(Object.keys(ohne.sperrvermerke).length, 1);
  assert.ok(ohne.befunde.some(b => /Sonderfall Nachwuchs-Spielberechtigung \(SBNM\)/.test(b.text)));
  const bestaetigt = pruefe([sp(1500)], [sp(1571, { spielberechtigung: 'SBNM, SBEM', nachwuchs: true })]);
  assert.equal(Object.keys(bestaetigt.sperrvermerke).length, 0);
  assert.ok(!bestaetigt.befunde.some(b => /SBNM/.test(b.text)));
  assert.equal(M.istSbnm({ spielberechtigung: 'SBEM' }), false);
});
