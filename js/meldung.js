// ============================================================
// Mannschaftsmeldung & Q-TTR – reine Funktionen (ohne DOM/DB)
// ------------------------------------------------------------
//  * liesQttrListe(seiten): Textbausteine der click-TT-PDF „Q-TTR-Liste“
//    (pdf.js getTextContent) → Spielerliste mit Kennzeichnung
//  * pruefeMeldung(eingabe): Regelprüfung nach TTBW-WO (Stand 01.07.2026)
//    H 2.2 Spielstärke-Reihenfolge, H 2.3 Toleranzen, H 2.4 Sperrvermerk
// Die Prüfung erzeugt nur Hinweise. Sie genehmigt nichts: Erteilung und
// Bestätigung von Sperrvermerken erfolgen durch die zuständige Stelle in click-TT.
// ============================================================
(function (root) {
  'use strict';

  var TOLERANZ = { intern: 35, gesamt: 50, nachwuchs: 35, landeskader: 70 };

  // ---------------------------------------------------------------- PDF
  function zeilenBilden(items) {
    var zeilen = [];
    items.filter(function (it) { return String(it.str || '').trim() !== ''; })
      .sort(function (a, b) { return b.y - a.y || a.x - b.x; })
      .forEach(function (it) {
        var z = zeilen.length ? zeilen[zeilen.length - 1] : null;
        if (z && Math.abs(z.y - it.y) <= 2) z.items.push(it);
        else zeilen.push({ y: it.y, items: [it] });
      });
    zeilen.forEach(function (z) { z.items.sort(function (a, b) { return a.x - b.x; }); });
    return zeilen;
  }

  function isoAusKurz(t) {
    var r = /^(\d{2})\.(\d{2})\.(\d{2}|\d{4})$/.exec(String(t || '').trim());
    if (!r) return null;
    var j = r[3].length === 2 ? 2000 + Number(r[3]) : Number(r[3]);
    return j + '-' + r[2] + '-' + r[1];
  }

  var NAME_RE = /^(.+?),\s*(.+?)\s*\((\d{4})\/([mwd])\)$/;

  function qttrLesen(text) {
    var t = String(text || '').trim();
    if (/^\d{1,4}$/.test(t)) return { qttr: Number(t), qttr_status: 'vergleichbar' };
    if (/^\d{1,4}\*$/.test(t)) return { qttr: Number(t.slice(0, -1)), qttr_status: 'nicht_vergleichbar' };
    if (t === '' || t === '-' || t === '–') return { qttr: null, qttr_status: 'fehlt' };
    return null;
  }

  // seiten: [[{str, x, y}]] je PDF-Seite
  function liesQttrListe(seiten) {
    var erg = { verein: '', stichtag: null, spieler: [], fehler: [], zeilenGelesen: 0 };
    var spalten = null;
    (seiten || []).forEach(function (items, sIdx) {
      var zeilen = zeilenBilden(items || []), kopfY = null;
      zeilen.forEach(function (z) {
        var texte = z.items.map(function (i) { return String(i.str).trim(); });
        if (!erg.verein) {
          var v = texte.join(' ');
          if (/\(\d{5,}\)$/.test(v) && !NAME_RE.test(v)) erg.verein = v;
        }
        var iName = texte.indexOf('Name, Vorname'), iSb = texte.indexOf('Spielberechtigung');
        if (iName !== -1 && iSb !== -1) {
          spalten = spalten || {};
          spalten.name = z.items[iName].x; spalten.sb = z.items[iSb].x;
          kopfY = z.y;
        }
      });
      if (!spalten || kopfY === null) return;
      // Q-TTR-Spalten: Kopfzeile(n) „Q-TTR“ direkt über/neben dem Namenskopf
      var qx = [];
      zeilen.forEach(function (z) {
        if (Math.abs(z.y - kopfY) <= 12) z.items.forEach(function (i) { if (String(i.str).trim() === 'Q-TTR') qx.push(i.x); });
      });
      if (!qx.length) return;
      qx.sort(function (a, b) { return a - b; });
      spalten.q = qx[0];
      var alle = [spalten.q, spalten.name, spalten.sb].concat(qx.slice(1));
      // Datumszeile unter dem Kopf: Stichtag der ersten Q-TTR-Spalte
      zeilen.forEach(function (z) {
        if (z.y < kopfY && kopfY - z.y <= 12 && !erg.stichtag) {
          var d = z.items.filter(function (i) { return Math.abs(i.x - spalten.q) < 20 && isoAusKurz(i.str); })[0];
          if (d) erg.stichtag = isoAusKurz(d.str);
        }
      });
      zeilen.forEach(function (z) {
        if (z.y >= kopfY - 6) return;
        var spalte = function (x) {
          var best = null;
          alle.forEach(function (sx) { if (best === null || Math.abs(sx - x) < Math.abs(best - x)) best = sx; });
          return best;
        };
        var feld = { q: [], name: [], sb: [] };
        z.items.forEach(function (i) {
          var s = spalte(i.x);
          if (s === spalten.q) feld.q.push(i.str); else if (s === spalten.name) feld.name.push(i.str); else if (s === spalten.sb) feld.sb.push(i.str);
        });
        var nameText = feld.name.join(' ').replace(/\s+/g, ' ').trim();
        var m = NAME_RE.exec(nameText);
        if (!m) return;                        // Fußzeilen, Erläuterungen
        erg.zeilenGelesen++;
        var q = qttrLesen(feld.q.join(''));
        var sb = feld.sb.join(' ').replace(/\s+/g, ' ').trim();
        var codes = sb === '-' ? [] : sb.split(',').map(function (c) { return c.trim(); }).filter(Boolean);
        var sp = {
          name: m[1].trim() + ', ' + m[2].trim(), jahrgang: Number(m[3]), geschlecht: m[4],
          qttr: q ? q.qttr : null, qttr_status: q ? q.qttr_status : 'fehlt',
          spielberechtigung: codes.join(', '), sbem: codes.indexOf('SBEM') !== -1,
          sbnm: codes.indexOf('SBNM') !== -1, seite: sIdx + 1
        };
        if (!q) erg.fehler.push('Seite ' + (sIdx + 1) + ': Q-TTR-Wert nicht lesbar bei „' + sp.name + '“');
        if (/[<>]/.test(sp.name)) { erg.fehler.push('Unzulässige Zeichen im Namen (Seite ' + (sIdx + 1) + ')'); return; }
        erg.spieler.push(sp);
      });
    });
    if (!spalten) erg.fehler.push('Keine Q-TTR-Liste erkannt (Kopfzeile „Name, Vorname“ / „Spielberechtigung“ fehlt).');
    var gesehen = {};
    erg.spieler.forEach(function (s) {
      var k = s.name + '|' + s.jahrgang;
      if (gesehen[k]) erg.fehler.push('Doppelter Eintrag: ' + s.name + ' (' + s.jahrgang + ')');
      gesehen[k] = true;
    });
    return erg;
  }

  // Vorschau: was übernommen wird und was gesondert zu beachten ist
  function importVorschau(liste, erwarteterStichtag) {
    var sbem = liste.spieler.filter(function (s) { return s.sbem; });
    var hinweise = [];
    if (erwarteterStichtag && liste.stichtag !== erwarteterStichtag) {
      hinweise.push('Stichtag der Liste (' + (liste.stichtag || 'unbekannt') + ') weicht vom Q-TTR-Stichtag ' + erwarteterStichtag + ' ab.');
    }
    return {
      uebernehmen: sbem,
      ohneSbem: liste.spieler.length - sbem.length,
      nichtVergleichbar: sbem.filter(function (s) { return s.qttr_status === 'nicht_vergleichbar'; }),
      ohneWert: sbem.filter(function (s) { return s.qttr_status === 'fehlt'; }),
      sbnm: sbem.filter(function (s) { return s.sbnm; }),
      hinweise: hinweise,
      fehler: liste.fehler.slice(),
      ok: liste.fehler.length === 0 && sbem.length > 0
    };
  }

  function rpcSpieler(vorschau) {
    return vorschau.uebernehmen.map(function (s) {
      return { name: s.name, jahrgang: s.jahrgang, geschlecht: s.geschlecht, qttr: s.qttr,
               qttr_status: s.qttr_status, spielberechtigung: s.spielberechtigung };
    });
  }

  // ---------------------------------------------------------------- Regeln
  function istSbnm(sp) { return /(^|[ ,])SBNM($|[ ,])/.test(String(sp.spielberechtigung || '')); }
  function bonus(sp) { return sp.landeskader ? TOLERANZ.landeskader : sp.nachwuchs ? TOLERANZ.nachwuchs : 0; }
  function vergleichbar(sp) { return sp.qttr_status === 'vergleichbar' && typeof sp.qttr === 'number'; }
  function mName(nr) { return nr + '. Mannschaft'; }

  // eingabe: { mannschaften: [{id, nr, min}], aufstellung: { [mannschaftId]: [spieler…] } }
  // spieler: {id, name, qttr, qttr_status, spielberechtigung, nachwuchs, landeskader, in_liste,
  //           vorrunde_nr, vorrunde_sperrvermerk, sperrvermerk_clicktt}
  function pruefeMeldung(eingabe) {
    var ms = (eingabe.mannschaften || []).slice().sort(function (a, b) { return a.nr - b.nr; });
    var liste = [];
    ms.forEach(function (m) {
      ((eingabe.aufstellung || {})[m.id] || []).forEach(function (sp, i) {
        liste.push({ sp: sp, nr: m.nr, pos: i + 1, code: m.nr + '.' + (i + 1), mid: m.id });
      });
    });
    var befunde = [], sperr = {}, abw = {};
    var add = function (art, e, text, regel) {
      befunde.push({ art: art, nr: e ? e.nr : null, spieler_id: e ? e.sp.id : null, code: e ? e.code : '', text: text, regel: regel || '' });
    };

    // H 2.3: vollständige Reihenfolge – jeder Spieler gegen alle vor ihm gemeldeten
    for (var j = 0; j < liste.length; j++) {
      var b = liste[j];
      if (!vergleichbar(b.sp)) continue;
      var schlimmsterIntern = null, schlimmsterGesamt = null;
      for (var i = 0; i < j; i++) {
        var a = liste[i];
        if (!vergleichbar(a.sp)) continue;
        var d = b.sp.qttr - a.sp.qttr;
        if (a.nr === b.nr && d > TOLERANZ.intern + bonus(b.sp) && (!schlimmsterIntern || d > schlimmsterIntern.d)) schlimmsterIntern = { a: a, d: d };
        if (a.nr !== b.nr && d > TOLERANZ.gesamt + bonus(b.sp) && (!schlimmsterGesamt || d > schlimmsterGesamt.d)) schlimmsterGesamt = { a: a, d: d };
      }
      if (schlimmsterIntern) {
        add('fehler', b, b.sp.name + ' (' + b.code + ', ' + b.sp.qttr + ') ist ' + schlimmsterIntern.d + ' Punkte stärker als ' +
          schlimmsterIntern.a.sp.name + ' (' + schlimmsterIntern.a.code + ') und steht dahinter. Toleranz innerhalb der Mannschaft: ' +
          (TOLERANZ.intern + bonus(b.sp)) + ' Punkte. Reihenfolge anpassen.', 'WO H 2.3');
      }
      if (schlimmsterGesamt) abw[b.sp.id] = { e: b, ueber: schlimmsterGesamt };
    }

    // H 2.4: Abweichung → Sperrvermerk-Prüfhinweis
    Object.keys(abw).forEach(function (id) {
      var x = abw[id], e = x.e, sp = e.sp;
      var grund = sp.name + ' (' + sp.qttr + ') ist ' + x.ueber.d + ' Punkte stärker als ' + x.ueber.a.sp.name + ' (' +
        x.ueber.a.code + ', ' + x.ueber.a.sp.qttr + ') in einer oberen Mannschaft – Toleranz ' + (TOLERANZ.gesamt + bonus(sp)) + ' Punkte.';
      if (sp.sperrvermerk_clicktt) {
        sperr[id] = { art: 'bestaetigt', zulaessigkeit: 'bestaetigt', grund: grund };
        add('hinweis', e, 'Abweichung durch den in click-TT bestätigten Sperrvermerk gedeckt. ' + grund, 'WO H 2.4');
        return;
      }
      var z, text;
      if (sp.vorrunde_nr == null) {
        z = 'unklar';
        text = 'Bisherige Mannschaft unbekannt – vom Admin zu ergänzen. Ohne diese Angabe ist der Sperrvermerk nicht als zulässig bewertbar.';
      } else if (sp.vorrunde_nr === e.nr) {
        z = 'moeglich';
        text = 'Voraussetzung kann erfüllt sein: Verbleib in der bisherigen ' + mName(e.nr) + '. Erteilung nur durch die zuständige Stelle in click-TT.';
      } else {
        z = 'nicht_zulaessig';
        text = 'Zur Rückrunde nur zulässig, damit der Spieler in seiner bisherigen Mannschaft (' + mName(sp.vorrunde_nr) + ') verbleiben kann.';
      }
      sperr[id] = { art: 'vorgeschlagen', zulaessigkeit: z, grund: grund };
      add(z === 'nicht_zulaessig' ? 'fehler' : 'pruefung', e, 'Sperrvermerk prüfen: ' + grund + ' ' + text, 'WO H 2.4');
    });

    // H 2.4: alle über einem Sperrvermerk-Spieler derselben Mannschaft gemeldeten Spieler
    Object.keys(sperr).forEach(function (id) {
      var e = abw[id] && abw[id].e; if (!e) return;
      liste.forEach(function (o) {
        if (o.nr !== e.nr || o.pos >= e.pos || sperr[o.sp.id]) return;
        sperr[o.sp.id] = { art: o.sp.sperrvermerk_clicktt ? 'bestaetigt' : 'folge', zulaessigkeit: o.sp.sperrvermerk_clicktt ? 'bestaetigt' : 'folge',
                           grund: 'steht über ' + e.sp.name + ' (' + e.code + ')' };
        add('pruefung', o, o.sp.name + ' (' + o.code + ') steht über ' + e.sp.name + ' und erhielte bei Erteilung ebenfalls einen Sperrvermerk.', 'WO H 2.4');
      });
    });

    // Bestehende Sperrvermerke aus der Vorrunde
    liste.forEach(function (e) {
      var sp = e.sp;
      if (!sp.vorrunde_sperrvermerk || sp.vorrunde_nr == null) return;
      var braucht = !!abw[sp.id];
      if (e.nr < sp.vorrunde_nr) {
        add('fehler', e, sp.name + ' hatte in der Vorrunde einen Sperrvermerk (' + mName(sp.vorrunde_nr) + ') und darf in keiner oberen Mannschaft gemeldet werden.', 'WO H 2.4');
      } else if (e.nr > sp.vorrunde_nr && braucht) {
        add('fehler', e, 'Vorrunden-Sperrvermerk von ' + sp.name + ' besteht fort – Meldung in einer anderen Mannschaft nicht erlaubt.', 'WO H 2.4');
      } else if (braucht) {
        add('hinweis', e, 'Vorrunden-Sperrvermerk von ' + sp.name + ' besteht fort.', 'WO H 2.4');
      } else {
        add('hinweis', e, 'Löschung des Vorrunden-Sperrvermerks von ' + sp.name + ' kann beantragt werden (keine Abweichung mehr).', 'WO H 2.4');
      }
    });

    // Sonderfälle der Liste
    liste.forEach(function (e) {
      var sp = e.sp;
      if (sp.in_liste === false) add('fehler', e, sp.name + ' ist in der aktuellen Q-TTR-Liste nicht mehr enthalten.', 'WO H 2.2');
      if (!vergleichbar(sp)) {
        add('pruefung', e, sp.name + ': ' + (sp.qttr_status === 'fehlt' ? 'kein Q-TTR-Wert' : 'Q-TTR-Wert ' + sp.qttr + '* nicht vergleichbar') +
          '. Einstufung legt die zuständige Stelle fest; nicht in die Toleranzprüfung einbezogen.', 'WO H 2.2');
      }
      if (istSbnm(sp) && !sp.nachwuchs) {
        add('pruefung', e, sp.name + ': Sonderfall Nachwuchs-Spielberechtigung (SBNM). Nachwuchs-Toleranz wird erst nach Bestätigung durch den Admin angewendet.', 'WO H 2.3');
      }
    });

    var pro = {};
    ms.forEach(function (m) {
      var anz = ((eingabe.aufstellung || {})[m.id] || []).length;
      var eig = befunde.filter(function (b) { return b.nr === m.nr; });
      var fehler = eig.filter(function (b) { return b.art === 'fehler'; }).length;
      var pruef = eig.filter(function (b) { return b.art === 'pruefung'; }).length;
      if (anz > 0 && anz < m.min) {
        befunde.push({ art: 'pruefung', nr: m.nr, spieler_id: null, code: mName(m.nr),
                       text: 'Aufstellung unvollständig: ' + anz + ' von ' + m.min + ' Spielern.', regel: 'Sollstärke' });
      }
      pro[m.nr] = { anzahl: anz, min: m.min, fehler: fehler, pruefungen: pruef + (anz > 0 && anz < m.min ? 1 : 0),
                    ampel: anz === 0 ? 'leer' : fehler ? 'rot' : (pruef || anz < m.min) ? 'orange' : 'gruen' };
    });

    return { eintraege: liste, befunde: befunde, sperrvermerke: sperr, proMannschaft: pro };
  }

  function poolFiltern(spieler, suche, belegt, nurFrei) {
    var s = String(suche || '').trim().toLowerCase();
    return (spieler || []).filter(function (p) {
      return (!s || p.name.toLowerCase().indexOf(s) !== -1) && (!nurFrei || !belegt[p.id]);
    }).sort(function (a, b) {
      var qa = typeof a.qttr === 'number' ? a.qttr : -1, qb = typeof b.qttr === 'number' ? b.qttr : -1;
      return qb - qa || a.name.localeCompare(b.name, 'de');
    });
  }

  var SPERR_TEXT = { bestaetigt: 'Sperrvermerk bestätigt (click-TT)', vorgeschlagen: 'Sperrvermerk vorgeschlagen', folge: 'Sperrvermerk (Folge)' };

  // Zeilen für PDF/Excel-Export
  function exportZeilen(ergebnis) {
    return ergebnis.eintraege.map(function (e) {
      var sv = ergebnis.sperrvermerke[e.sp.id];
      var hinweise = ergebnis.befunde.filter(function (b) { return b.spieler_id === e.sp.id; })
        .map(function (b) { return b.text; });
      return { position: e.code, mannschaft: e.nr, name: e.sp.name,
               qttr: e.sp.qttr_status === 'fehlt' ? '–' : (e.sp.qttr + (e.sp.qttr_status === 'nicht_vergleichbar' ? '*' : '')),
               sperrvermerk: sv ? SPERR_TEXT[sv.art] : '', hinweise: hinweise.join(' | ') };
    });
  }

  var api = { TOLERANZ: TOLERANZ, liesQttrListe: liesQttrListe, importVorschau: importVorschau, rpcSpieler: rpcSpieler,
              pruefeMeldung: pruefeMeldung, poolFiltern: poolFiltern, exportZeilen: exportZeilen, SPERR_TEXT: SPERR_TEXT,
              zeilenBilden: zeilenBilden, istSbnm: istSbnm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SPMeldung = api;
})(this);
