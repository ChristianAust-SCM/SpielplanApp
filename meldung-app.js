// ============================================================
// Mannschaftsmeldung & Q-TTR · meldung-app.js
// ------------------------------------------------------------
//  * Rechte setzt ausschließlich der Server durch (RLS + mm_*-Funktionen);
//    die Oberfläche blendet nur Bedienelemente passend ein.
//  * Alle Datenwerte laufen durch esc(); Aktionen über data-Attribute,
//    IDs werden als UUID geprüft.
//  * Regelprüfung: js/meldung.js (WO H 2.2–2.4) – erzeugt Hinweise,
//    genehmigt nichts. Die Meldung in click-TT erfolgt manuell.
// Benötigt: js/config.js, js/symbole.js, js/sicherheit.js, js/meldung.js,
//           js/meldung-daten.js, export.js (Bibliothekslader)
// ============================================================
(function () {
  'use strict';

  var SAISON = '2026/27', HALBRUNDE = 'Rückrunde', STICHTAG = '2026-12-11';
  var PDFJS = {
    src: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    sri: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e',
    worker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    workerSri: 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2'
  };
  var STATUS_TEXT = { leer: 'Nicht begonnen', in_bearbeitung: 'In Bearbeitung', eingereicht: 'Eingereicht', freigegeben: 'Intern freigegeben' };

  var sb = window.supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON);
  var D = SPMeldungDaten.erstelle(sb);
  var esc = SPS.esc;

  var ST = {
    email: '', istAdmin: false, eigene: {}, mannschaften: [], meldung: null,
    spieler: {}, gespeichert: {}, entwurf: {}, status: {}, aktiv: null, suche: '', nurFrei: false,
    ergebnis: null, ziehen: null
  };

  // ---------------------------------------------------------------- Hilfen
  function uuid(id) { return SPS.istUuid(id) ? id : ''; }
  function fehler(err, kontext) {
    console.error(kontext || 'Fehler', err && err.code, err && err.message);
    window.alert((kontext ? kontext + ': ' : '') + SPS.fehlerText(err));
  }
  function mannschaft(id) { return ST.mannschaften.filter(function (m) { return m.id === id; })[0] || null; }
  function nrVon(id) { var m = mannschaft(id); return m ? m.nr : null; }
  function darfBearbeiten(mid) { return (ST.istAdmin || !!ST.eigene[mid]) && statusVon(mid) !== 'freigegeben'; }
  function statusVon(mid) { return ST.status[mid] || 'leer'; }
  function istGeaendert(mid) { return (ST.entwurf[mid] || []).join() !== (ST.gespeichert[mid] || []).join(); }
  function irgendwasGeaendert() { return ST.mannschaften.some(function (m) { return istGeaendert(m.id); }); }
  function belegt() {
    var b = {};
    ST.mannschaften.forEach(function (m) { (ST.entwurf[m.id] || []).forEach(function (id, i) { b[id] = { mid: m.id, code: m.nr + '.' + (i + 1) }; }); });
    return b;
  }
  function regelSpieler(id) {
    var s = ST.spieler[id];
    return { id: s.id, name: s.name, qttr: s.qttr, qttr_status: s.qttr_status, spielberechtigung: s.spielberechtigung, nachwuchs: s.nachwuchs, landeskader: s.landeskader,
             in_liste: s.in_liste, vorrunde_nr: s.vorrunde_mannschaft_id ? nrVon(s.vorrunde_mannschaft_id) : null,
             vorrunde_sperrvermerk: s.vorrunde_sperrvermerk, sperrvermerk_clicktt: s.sperrvermerk_clicktt };
  }
  function pruefen() {
    var auf = {};
    ST.mannschaften.forEach(function (m) { auf[m.id] = (ST.entwurf[m.id] || []).map(regelSpieler); });
    ST.ergebnis = SPMeldung.pruefeMeldung({ mannschaften: ST.mannschaften.map(function (m) { return { id: m.id, nr: m.nr, min: m.min_spieler }; }),
                                            aufstellung: auf });
  }
  function qttrHtml(s) {
    if (s.qttr_status === 'fehlt') return '<span class="qttr ohne" title="Kein Q-TTR-Wert">–</span>';
    if (s.qttr_status === 'nicht_vergleichbar') return '<span class="qttr stern" title="Q-TTR-Wert nicht vergleichbar">' + esc(String(s.qttr)) + '*</span>';
    return '<span class="qttr">' + esc(String(s.qttr)) + '</span>';
  }
  function markenHtml(s) {
    var h = [];
    if (s.qttr_status === 'nicht_vergleichbar') h.push('<span class="marke-k mk-gelb">nicht vergleichbar</span>');
    if (s.qttr_status === 'fehlt') h.push('<span class="marke-k mk-gelb">ohne Q-TTR</span>');
    if (s.nachwuchs) h.push('<span class="marke-k mk-blau">Nachwuchs bestätigt</span>');
    else if (SPMeldung.istSbnm(s)) h.push('<span class="marke-k mk-gelb" title="Nachwuchs-Spielberechtigung – Toleranz erst nach Admin-Prüfung">SBNM · Sonderfall</span>');
    if (s.landeskader) h.push('<span class="marke-k mk-blau">Landeskader</span>');
    if (s.sperrvermerk_clicktt) h.push('<span class="marke-k mk-gruen">SV bestätigt</span>');
    if (s.vorrunde_sperrvermerk) h.push('<span class="marke-k mk-grau">SV Vorrunde</span>');
    if (!s.in_liste) h.push('<span class="marke-k mk-rot">nicht mehr gelistet</span>');
    return h.join('');
  }
  function statusChip(mid) {
    var st = statusVon(mid);
    return '<span class="status-chip st-' + st + '">' + esc(STATUS_TEXT[st]) + '</span>';
  }
  function modal(html) {
    var m = document.createElement('div');
    m.className = 'sp-modal'; m.setAttribute('role', 'dialog');
    m.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px;overflow-y:auto';
    m.innerHTML = html;
    m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-aktion="schliessen"]')) m.remove(); });
    document.body.appendChild(m);
    return m;
  }
  function rahmen(o) {
    return '<div class="mdl ' + (o.klasse || '') + '" style="max-width:' + (o.breite || 560) + 'px">' +
      '<div class="mdl-kopf">' + (o.sym || SYM.wappen()) + '<div style="min-width:0">' +
        (o.kicker ? '<div class="mdl-kicker">' + o.kicker + '</div>' : '') +
        '<div class="mdl-titel">' + o.titel + '</div>' + (o.unter ? '<div class="mdl-unter">' + o.unter + '</div>' : '') + '</div>' +
        '<button class="mdl-zu" data-aktion="schliessen" aria-label="Schließen">' + SYM.kreuz() + '</button></div>' +
      '<div class="mdl-inhalt" style="grid-template-columns:minmax(0,1fr)">' + o.inhalt + '</div>' +
      (o.fuss ? '<div class="mdl-fuss">' + o.fuss + '</div>' : '') + '</div>';
  }

  // ---------------------------------------------------------------- Laden
  async function laden() {
    ST.mannschaften = await D.mannschaften();
    ST.meldung = await D.meldung(SAISON, HALBRUNDE);
    ST.spieler = {}; ST.gespeichert = {}; ST.status = {};
    ST.mannschaften.forEach(function (m) { ST.gespeichert[m.id] = []; });
    if (ST.meldung) {
      var r = await Promise.all([D.spieler(ST.meldung.id), D.aufstellung(ST.meldung.id), D.status(ST.meldung.id)]);
      r[0].forEach(function (s) { ST.spieler[s.id] = s; });
      r[1].forEach(function (a) { (ST.gespeichert[a.mannschaft_id] = ST.gespeichert[a.mannschaft_id] || []).push(a.spieler_id); });
      r[2].forEach(function (s) { ST.status[s.mannschaft_id] = s.status; });
    }
    ST.entwurf = {};
    ST.mannschaften.forEach(function (m) { ST.entwurf[m.id] = ST.gespeichert[m.id].slice(); });
    if (!ST.aktiv || (ST.aktiv !== 'gesamt' && !mannschaft(ST.aktiv))) {
      var eigene = ST.mannschaften.filter(function (m) { return ST.eigene[m.id]; })[0];
      ST.aktiv = ST.istAdmin ? 'gesamt' : (eigene || ST.mannschaften[0] || {}).id || null;
    }
    zeichnen();
  }

  // ---------------------------------------------------------------- Zeichnen
  function zeichnen() {
    pruefen();
    zeichneReiter();
    zeichneKennzahlen();
    var inh = document.getElementById('inhalt');
    if (!ST.mannschaften.length) { inh.innerHTML = '<div class="leer-hinweis">Keine Berechtigung für die Mannschaftsmeldung.</div>'; return; }
    if (!ST.meldung) {
      inh.innerHTML = '<div class="panel"><div class="leer-hinweis">' + (ST.istAdmin
        ? 'Für die ' + esc(HALBRUNDE) + ' ' + esc(SAISON) + ' wurde noch keine Q-TTR-Liste übernommen.<br><br>' +
          '<button class="knopf knopf-akzent" data-aktion="import">' + SYM.hochladen('sym-s') + 'Q-TTR-Liste (PDF) importieren</button>'
        : 'Der Administrator hat die Q-TTR-Liste für die ' + esc(HALBRUNDE) + ' noch nicht übernommen.') + '</div></div>';
      return;
    }
    inh.innerHTML = ST.aktiv === 'gesamt' ? gesamtHtml() : mannschaftHtml(ST.aktiv);
  }

  function zeichneReiter() {
    var h = ST.mannschaften.map(function (m) {
      var p = ST.ergebnis && ST.ergebnis.proMannschaft[m.nr];
      return '<button class="tab' + (ST.aktiv === m.id ? ' active' : '') + '" data-aktion="reiter" data-mid="' + uuid(m.id) + '">' +
        '<span class="ampel-punkt ' + (p ? p.ampel : '') + '"></span>' + esc(m.name) +
        (istGeaendert(m.id) ? ' <span title="Ungespeicherte Änderungen">•</span>' : '') + '</button>';
    }).join('');
    if (ST.istAdmin) h += '<button class="tab tab-gesamt' + (ST.aktiv === 'gesamt' ? ' active' : '') + '" data-aktion="reiter" data-mid="gesamt">' +
      SYM.raster('sym-s') + 'Gesamtprüfung</button>';
    h += '<div class="leiste-rechts">' +
      (ST.istAdmin ? '<button class="knopf knopf-rahmen knopf-klein" data-aktion="import">' + SYM.hochladen('sym-s') + 'Q-TTR-Liste importieren</button>' : '') +
      (ST.meldung ? '<button class="knopf knopf-still knopf-klein" data-aktion="export-pdf">' + SYM.datei('sym-s') + 'PDF</button>' +
                    '<button class="knopf knopf-still knopf-klein" data-aktion="export-xlsx">' + SYM.raster('sym-s') + 'Excel</button>' : '') +
      '</div>';
    document.getElementById('reiter').innerHTML = h;
  }

  function zeichneKennzahlen() {
    var el = document.getElementById('kennzahlen');
    if (!ST.meldung) { el.innerHTML = ''; return; }
    var alle = Object.keys(ST.spieler).map(function (k) { return ST.spieler[k]; });
    var b = belegt(), gemeldet = Object.keys(b).length;
    var sv = ST.ergebnis.sperrvermerke, svOffen = Object.keys(sv).filter(function (k) { return sv[k].art !== 'bestaetigt'; }).length;
    var fehlerZahl = ST.ergebnis.befunde.filter(function (x) { return x.art === 'fehler'; }).length;
    var frei = ST.mannschaften.filter(function (m) { return statusVon(m.id) === 'freigegeben'; }).length;
    var stichtag = ST.meldung.stichtag ? ST.meldung.stichtag.split('-').reverse().join('.') : '';
    el.innerHTML =
      '<div class="kz kz-blau"><div class="kz-label">Spielerpool (SBEM)</div><div class="kz-wert">' + alle.length + '</div><div class="kz-unter">Q-TTR-Stichtag ' + esc(stichtag) + '</div></div>' +
      '<div class="kz kz-gruen"><div class="kz-label">Gemeldet</div><div class="kz-wert">' + gemeldet + '</div><div class="kz-unter">' +
        ST.mannschaften.map(function (m) { return esc(m.nr + '.') + ' ' + (ST.entwurf[m.id] || []).length + '/' + m.min_spieler; }).join(' · ') + '</div></div>' +
      '<div class="kz ' + (fehlerZahl ? 'kz-rot' : 'kz-orange') + '"><div class="kz-label">Regelverstöße / SV-Prüfung</div><div class="kz-wert">' + fehlerZahl + ' / ' + svOffen +
        '</div><div class="kz-unter">Fehler · Sperrvermerk-Hinweise offen</div></div>' +
      '<div class="kz ' + (frei === ST.mannschaften.length ? 'kz-gruen' : 'kz-blau') + '"><div class="kz-label">Intern freigegeben</div><div class="kz-wert">' + frei + ' / ' + ST.mannschaften.length +
        '</div><div class="kz-unter">Meldung in click-TT erfolgt manuell</div></div>';
  }

  function poolHtml(mid) {
    var b = belegt(), darf = darfBearbeiten(mid);
    var alle = Object.keys(ST.spieler).map(function (k) { return ST.spieler[k]; });
    var liste = SPMeldung.poolFiltern(alle, ST.suche, b, ST.nurFrei);
    var zeilen = liste.map(function (s) {
      var bel = b[s.id], frei = !bel;
      return '<div class="pool-zeile' + (bel ? ' belegt' : '') + '"' + (darf && frei ? ' draggable="true" data-zieh="pool" data-id="' + uuid(s.id) + '"' : '') + '>' +
        qttrHtml(s) +
        '<div style="min-width:0"><div class="sp-name" title="' + esc(s.name) + '">' + esc(s.name) + '</div>' +
          '<div class="sp-meta">' + (s.jahrgang ? esc(String(s.jahrgang)) : '') + markenHtml(s) + '</div></div>' +
        (bel ? '<span class="marke-k mk-orange">' + esc(bel.code) + '</span>'
             : darf ? '<button class="mini mini-plus" data-aktion="hinzufuegen" data-id="' + uuid(s.id) + '" title="In die Aufstellung übernehmen" aria-label="Hinzufügen">+</button>' : '') +
      '</div>';
    }).join('');
    return '<section class="panel" aria-label="Spielerpool"><div class="panel-kopf"><span class="panel-titel">' + SYM.team('sym') + ' Spielerpool</span>' +
      '<span class="panel-zusatz">' + liste.length + ' Spieler</span></div>' +
      '<div class="suche"><input id="pool-suche" class="eingabe" type="search" placeholder="Name suchen" value="' + esc(ST.suche) + '" aria-label="Spieler suchen">' +
      '<label class="schalter"><input type="checkbox" id="pool-frei"' + (ST.nurFrei ? ' checked' : '') + '> nur frei</label></div>' +
      '<div class="pool">' + (zeilen || '<div class="leer-hinweis">Keine Spieler gefunden.</div>') + '</div></section>';
  }

  function aufstellungHtml(mid) {
    var m = mannschaft(mid), ids = ST.entwurf[mid] || [], darf = darfBearbeiten(mid);
    var erg = ST.ergebnis, ampelVon = {};
    erg.befunde.forEach(function (x) {
      if (!x.spieler_id) return;
      if (x.art === 'fehler') ampelVon[x.spieler_id] = 'rot';
      else if (x.art === 'pruefung' && ampelVon[x.spieler_id] !== 'rot') ampelVon[x.spieler_id] = 'orange';
    });
    var zeilen = ids.map(function (id, i) {
      var s = ST.spieler[id], sv = erg.sperrvermerke[id];
      return '<div class="auf-zeile ' + (ampelVon[id] || '') + '"' + (darf ? ' draggable="true" data-zieh="auf" data-id="' + uuid(id) + '"' : '') + ' data-index="' + i + '">' +
        '<span class="griff" aria-hidden="true">' + (darf ? '⋮⋮' : '') + '</span>' +
        '<span class="pos">' + m.nr + '.' + (i + 1) + '</span>' +
        '<div style="min-width:0"><div class="sp-name" title="' + esc(s.name) + '">' + esc(s.name) + '</div><div class="sp-meta">' + markenHtml(s) +
          (sv ? '<span class="marke-k ' + (sv.art === 'bestaetigt' ? 'mk-gruen' : sv.zulaessigkeit === 'nicht_zulaessig' ? 'mk-rot' : 'mk-orange') + '">' + esc(SPMeldung.SPERR_TEXT[sv.art]) + '</span>' : '') +
        '</div></div>' + qttrHtml(s) +
        '<div class="auf-aktionen">' + (darf
          ? '<button class="mini" data-aktion="hoch" data-id="' + uuid(id) + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Nach oben">▲</button>' +
            '<button class="mini" data-aktion="runter" data-id="' + uuid(id) + '"' + (i === ids.length - 1 ? ' disabled' : '') + ' aria-label="Nach unten">▼</button>' +
            '<button class="mini" data-aktion="entfernen" data-id="' + uuid(id) + '" aria-label="Entfernen">✕</button>' : '') +
          (ST.istAdmin ? '<button class="mini" data-aktion="angaben" data-id="' + uuid(id) + '" title="Angaben zu Vorrunde/Sperrvermerk" aria-label="Angaben">' + SYM.flagge('sym-s') + '</button>' : '') +
        '</div></div>';
    }).join('');
    var p = erg.proMannschaft[m.nr], st = statusVon(mid), geaendert = istGeaendert(mid);
    var fuss = '';
    if (darf) {
      fuss += '<button class="knopf knopf-akzent" data-aktion="speichern" data-mid="' + uuid(mid) + '"' + (geaendert ? '' : ' disabled') + '>' + SYM.haken('sym-s') + 'Aufstellung speichern</button>';
      if (geaendert) fuss += '<button class="knopf knopf-still knopf-klein" data-aktion="verwerfen" data-mid="' + uuid(mid) + '">Verwerfen</button><span class="ungespeichert">Ungespeicherte Änderungen</span>';
      if (!geaendert && st === 'in_bearbeitung' && ids.length) fuss += '<button class="knopf knopf-rahmen" data-aktion="status" data-status="eingereicht" data-mid="' + uuid(mid) + '">Zur Freigabe einreichen</button>';
    }
    if (ST.istAdmin && !geaendert) {
      if (st === 'eingereicht' || (st === 'in_bearbeitung' && ids.length)) fuss += '<button class="knopf knopf-gruen" data-aktion="status" data-status="freigegeben" data-mid="' + uuid(mid) + '">' + SYM.haken('sym-s') + 'Intern freigeben</button>';
      if (st === 'freigegeben') fuss += '<button class="knopf knopf-still knopf-klein" data-aktion="status" data-status="in_bearbeitung" data-mid="' + uuid(mid) + '">Freigabe zurücknehmen</button>';
    }
    return '<section class="panel" aria-label="Aufstellung"><div class="panel-kopf"><span class="panel-titel">' + SYM.liste('sym') + ' ' + esc(m.name) + '</span>' +
      '<span class="panel-zusatz">' + statusChip(mid) + '</span></div>' +
      '<div class="aufstellung" id="aufstellung" data-mid="' + uuid(mid) + '">' +
        (zeilen || '<div class="leer-hinweis">' + (darf ? 'Spieler aus dem Pool hierher ziehen oder mit + übernehmen.' : 'Noch keine Spieler gemeldet.') + '</div>') + '</div>' +
      '<div class="sollstaerke"><span>Sollstärke: ' + ids.length + ' von mindestens ' + m.min_spieler + '</span><span class="ampel-punkt ' + p.ampel + '"></span></div>' +
      (darf || ST.istAdmin ? '<div class="auf-fuss">' + fuss + '</div>' : '') +
      (!darf && !ST.istAdmin ? '<div class="rechtshinweis">Nur der Mannschaftsführer dieser Mannschaft und der Administrator können hier ändern.</div>' : '') +
      '</section>';
  }

  function befundHtml(b) {
    var sym = b.art === 'fehler' ? SYM.warnung() : b.art === 'pruefung' ? SYM.flagge() : b.art === 'ok' ? SYM.haken() : b.art === 'offen' ? SYM.liste() : SYM.frage();
    return '<div class="befund bf-' + b.art + '">' + sym + '<div>' + (b.code ? '<span class="bf-code">' + esc(b.code) + '</span>' : '') + esc(b.text) +
      (b.regel ? '<div class="bf-regel">' + esc(b.regel) + '</div>' : '') + '</div></div>';
  }

  // Gesamtstatus der Regelprüfung: grün nur, wenn alle betroffenen Aufstellungen
  // vollständig sind und weder Fehler noch Prüfhinweise offen sind.
  function pruefstatus(nrFilter, bf) {
    var teams = ST.mannschaften.filter(function (m) { return nrFilter == null || m.nr === nrFilter; });
    var leer = teams.filter(function (m) { return !(ST.entwurf[m.id] || []).length; });
    var offen = bf.some(function (b) { return b.art === 'fehler' || b.art === 'pruefung'; });
    if (nrFilter != null && leer.length) return [{ art: 'offen', text: 'Noch keine Aufstellung. Regelprüfung ausstehend.' }];
    if (leer.length) {
      return [{ art: 'offen', text: 'Gesamtprüfung ausstehend: noch keine Aufstellung für ' +
        leer.map(function (m) { return m.name; }).join(', ') + '.' }];
    }
    var unvollstaendig = teams.some(function (m) { return ST.entwurf[m.id].length < m.min_spieler; });
    if (!offen && !unvollstaendig) return [{ art: 'ok', text: 'Keine Auffälligkeiten festgestellt.', regel: 'WO H 2.2–2.4' }];
    return [];
  }

  function pruefungHtml(nrFilter) {
    var erg = ST.ergebnis;
    var bf = erg.befunde.filter(function (b) { return nrFilter == null || b.nr === nrFilter; });
    var reihenfolge = { fehler: 0, pruefung: 1, hinweis: 2 };
    bf.sort(function (a, b) { return reihenfolge[a.art] - reihenfolge[b.art]; });
    var svIds = Object.keys(erg.sperrvermerke).filter(function (id) {
      var e = erg.eintraege.filter(function (x) { return x.sp.id === id; })[0];
      return e && (nrFilter == null || e.nr === nrFilter);
    });
    var svHtml = svIds.map(function (id) {
      var sv = erg.sperrvermerke[id], e = erg.eintraege.filter(function (x) { return x.sp.id === id; })[0];
      var z = { moeglich: ['mk-orange', 'Voraussetzung möglich'], unklar: ['mk-gelb', 'Angabe fehlt'], nicht_zulaessig: ['mk-rot', 'nicht zulässig'],
                folge: ['mk-orange', 'Folge'], bestaetigt: ['mk-gruen', 'click-TT bestätigt'] }[sv.zulaessigkeit];
      return '<div class="sv-zeile"><span class="bf-code">' + esc(e.code) + '</span><span class="sp-name">' + esc(e.sp.name) + '</span>' +
        '<span class="marke-k ' + (sv.art === 'bestaetigt' ? 'mk-gruen' : 'mk-orange') + '">' + esc(SPMeldung.SPERR_TEXT[sv.art]) + '</span>' +
        '<span class="marke-k ' + z[0] + '">' + esc(z[1]) + '</span>' +
        (ST.istAdmin ? '<button class="mini" data-aktion="angaben" data-id="' + uuid(id) + '" aria-label="Angaben">' + SYM.flagge('sym-s') + '</button>' : '') + '</div>';
    }).join('');
    return '<section class="panel" aria-label="Regelprüfung"><div class="panel-kopf"><span class="panel-titel">' + SYM.haken('sym') + ' Regelprüfung</span>' +
      '<span class="panel-zusatz">WO H 2.2–2.4</span></div>' +
      '<div class="befunde">' + pruefstatus(nrFilter, bf).concat(bf).map(befundHtml).join('') + '</div>' +
      '<div class="zwischentitel">Sperrvermerke</div><div class="sv-liste">' + (svHtml || '<div class="mdl-hinweis">Keine Sperrvermerke betroffen.</div>') + '</div>' +
      '<div class="rechtshinweis">Toleranzen: 35 Punkte innerhalb einer Mannschaft, 50 Punkte mannschaftsübergreifend (Nachwuchs +35, Landeskader +70). ' +
      'Die App prüft nur und genehmigt nichts. Sperrvermerke erteilt und bestätigt die zuständige Stelle in click-TT.</div></section>';
  }

  function mannschaftHtml(mid) {
    var m = mannschaft(mid);
    return '<div class="raster">' + poolHtml(mid) + aufstellungHtml(mid) + pruefungHtml(m.nr) + '</div>';
  }

  function gesamtHtml() {
    var erg = ST.ergebnis;
    var spalten = ST.mannschaften.map(function (m) {
      var p = erg.proMannschaft[m.nr], st = statusVon(m.id);
      var zeilen = erg.eintraege.filter(function (e) { return e.nr === m.nr; }).map(function (e) {
        var art = erg.befunde.filter(function (b) { return b.spieler_id === e.sp.id; }).reduce(function (a, b) {
          return a === 'rot' || b.art === 'fehler' ? 'rot' : (a === 'orange' || b.art === 'pruefung' ? 'orange' : a); }, '');
        var sv = erg.sperrvermerke[e.sp.id];
        return '<tr class="' + art + '"><td class="pos">' + esc(e.code) + '</td><td><div class="sp-name">' + esc(e.sp.name) + '</div>' +
          (sv ? '<span class="marke-k ' + (sv.art === 'bestaetigt' ? 'mk-gruen' : 'mk-orange') + '">' + esc(SPMeldung.SPERR_TEXT[sv.art]) + '</span>' : '') +
          '</td><td class="qttr">' + qttrHtml(ST.spieler[e.sp.id]) + '</td></tr>';
      }).join('');
      var akt = '';
      if (st !== 'freigegeben' && (ST.entwurf[m.id] || []).length && !istGeaendert(m.id))
        akt += '<button class="knopf knopf-gruen knopf-klein" data-aktion="status" data-status="freigegeben" data-mid="' + uuid(m.id) + '">Intern freigeben</button>';
      if (st === 'freigegeben') akt += '<button class="knopf knopf-still knopf-klein" data-aktion="status" data-status="in_bearbeitung" data-mid="' + uuid(m.id) + '">Freigabe zurücknehmen</button>';
      akt += '<button class="knopf knopf-still knopf-klein" data-aktion="reiter" data-mid="' + uuid(m.id) + '">Bearbeiten</button>';
      return '<section class="panel"><div class="panel-kopf"><span class="ampel-punkt ' + p.ampel + '"></span><span class="panel-titel">' + esc(m.name) + '</span>' +
        '<span class="panel-zusatz">' + statusChip(m.id) + '</span></div>' +
        '<div class="sp-meta" style="margin-bottom:8px">' + p.anzahl + ' von mindestens ' + p.min + ' Spielern · ' + p.fehler + ' Fehler · ' + p.pruefungen + ' Prüfhinweise</div>' +
        (zeilen ? '<table class="g-tabelle"><tbody>' + zeilen + '</tbody></table>' : '<div class="leer-hinweis">Noch keine Spieler gemeldet.</div>') +
        '<div class="g-aktionen">' + akt + '</div></section>';
    }).join('');
    return '<div class="gesamt">' + spalten + '</div>' + pruefungHtml(null);
  }

  // ---------------------------------------------------------------- Bearbeiten
  function verschieben(mid, id, ziel) {
    var l = ST.entwurf[mid], i = l.indexOf(id);
    if (i === -1) return;
    l.splice(i, 1);
    l.splice(Math.max(0, Math.min(ziel, l.length)), 0, id);
    zeichnen();
  }
  function einfuegen(mid, id, ziel) {
    if (!darfBearbeiten(mid) || belegt()[id] || !ST.spieler[id]) return;
    var l = ST.entwurf[mid];
    l.splice(ziel == null ? l.length : Math.max(0, Math.min(ziel, l.length)), 0, id);
    zeichnen();
  }

  async function speichern(mid) {
    try {
      await D.aufstellungSpeichern(ST.meldung.id, mid, ST.entwurf[mid]);
      await laden();
    } catch (err) { fehler(err, 'Speichern fehlgeschlagen'); await laden(); }
  }
  async function statusSetzen(mid, status) {
    if (status === 'freigegeben') {
      var p = ST.ergebnis.proMannschaft[nrVon(mid)];
      var t = 'Meldung der ' + mannschaft(mid).name + ' intern freigeben?' +
        (p.fehler ? '\n\nAchtung: Die Regelprüfung meldet ' + p.fehler + ' Fehler.' : '') +
        '\n\nDie Meldung in click-TT erfolgt weiterhin manuell.';
      if (!window.confirm(t)) return;
    }
    try { await D.statusSetzen(ST.meldung.id, mid, status); await laden(); }
    catch (err) { fehler(err, 'Status konnte nicht gesetzt werden'); }
  }

  function angabenOeffnen(id) {
    var s = ST.spieler[id]; if (!s) return;
    var opt = '<option value="">– unbekannt –</option>' + ST.mannschaften.map(function (m) {
      return '<option value="' + uuid(m.id) + '"' + (s.vorrunde_mannschaft_id === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('');
    var cb = function (n, t, v) { return '<label class="schalter" style="font-size:14px"><input type="checkbox" id="ang-' + n + '"' + (v ? ' checked' : '') + '> ' + t + '</label>'; };
    var m = modal(rahmen({
      sym: SYM.flagge(), kicker: 'Nur Administrator', titel: esc(s.name), unter: '<span>Q-TTR ' + qttrHtml(s) + '</span>',
      inhalt: '<div><label class="feld-label" for="ang-vorrunde">Bisherige Mannschaft (Vorrunde)</label><select id="ang-vorrunde" class="eingabe">' + opt + '</select>' +
        '<div class="mdl-hinweis" style="margin-top:6px">Nötig, um einen Sperrvermerk zur Rückrunde bewerten zu können (WO H 2.4).</div></div>' +
        '<div style="display:flex;flex-direction:column;gap:10px">' + cb('vsv', 'Sperrvermerk aus der Vorrunde', s.vorrunde_sperrvermerk) +
        cb('clicktt', 'Sperrvermerk in click-TT offiziell bestätigt', s.sperrvermerk_clicktt) +
        cb('nachwuchs', 'Nachwuchsspieler (Toleranz +35)', s.nachwuchs) + cb('kader', 'Landeskader (Toleranz +70)', s.landeskader) + '</div>',
      fuss: '<button class="knopf knopf-still" data-aktion="schliessen">Abbrechen</button><button class="knopf knopf-akzent" id="ang-speichern">Speichern</button>'
    }));
    m.querySelector('#ang-speichern').addEventListener('click', async function () {
      try {
        await D.angabenSpeichern(id, {
          vorrunde_mannschaft_id: uuid(m.querySelector('#ang-vorrunde').value) || null,
          vorrunde_sperrvermerk: m.querySelector('#ang-vsv').checked, sperrvermerk_clicktt: m.querySelector('#ang-clicktt').checked,
          nachwuchs: m.querySelector('#ang-nachwuchs').checked, landeskader: m.querySelector('#ang-kader').checked });
        m.remove(); await laden();
      } catch (err) { fehler(err, 'Angaben nicht gespeichert'); }
    });
  }

  // ---------------------------------------------------------------- PDF-Import
  function skript(src, sri) {
    return new Promise(function (ok, nein) {
      var s = document.createElement('script'); s.src = src; s.integrity = sri; s.crossOrigin = 'anonymous';
      s.onload = ok; s.onerror = function () { nein(new Error('PDF-Bibliothek konnte nicht geladen werden')); };
      document.head.appendChild(s);
    });
  }
  async function pdfjsLaden() {
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions.workerSrc) return window.pdfjsLib;
    if (!window.pdfjsLib) await skript(PDFJS.src, PDFJS.sri);
    var w = await fetch(PDFJS.worker, { integrity: PDFJS.workerSri, mode: 'cors', credentials: 'omit' });
    if (!w.ok) throw new Error('PDF-Worker konnte nicht geladen werden');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(await w.blob());
    return window.pdfjsLib;
  }
  async function pdfLesen(datei) {
    var lib = await pdfjsLaden();
    var doc = await lib.getDocument({ data: new Uint8Array(await datei.arrayBuffer()), isEvalSupported: false }).promise;
    var seiten = [];
    for (var p = 1; p <= Math.min(doc.numPages, 30); p++) {
      var c = await (await doc.getPage(p)).getTextContent();
      seiten.push(c.items.map(function (i) { return { str: i.str, x: i.transform[4], y: i.transform[5] }; }));
    }
    return seiten;
  }

  function importOeffnen() {
    var m = modal(rahmen({
      sym: SYM.hochladen(), kicker: esc(HALBRUNDE + ' ' + SAISON), titel: 'Q-TTR-Liste importieren', breite: 980, klasse: 'mdl-breit',
      unter: '<span>Stichtag laut WO H 2.2: 11.12.2026</span><span>Nur Spieler mit SBEM</span>',
      inhalt: '<div><label class="feld-label" for="imp-datei">click-TT „Q-TTR-Liste“ (PDF)</label><input id="imp-datei" class="eingabe" type="file" accept="application/pdf,.pdf"></div>' +
        '<div id="imp-vorschau"><div class="mdl-hinweis">Die Datei wird nur im Browser gelesen. Gespeichert wird erst nach Prüfung und Bestätigung.</div></div>',
      fuss: '<button class="knopf knopf-still" data-aktion="schliessen">Abbrechen</button><button class="knopf knopf-akzent" id="imp-speichern" disabled>Übernehmen</button>'
    }));
    var vorschau = null;
    m.querySelector('#imp-datei').addEventListener('change', async function (e) {
      var f = e.target.files && e.target.files[0], ziel = m.querySelector('#imp-vorschau');
      m.querySelector('#imp-speichern').disabled = true; vorschau = null;
      if (!f) return;
      ziel.innerHTML = '<div class="loading"><span class="loading-dot"></span><span class="loading-dot"></span><span class="loading-dot"></span></div>';
      try {
        if (f.size > 5 * 1024 * 1024) throw new Error('Datei zu groß (max. 5 MB)');
        var liste = SPMeldung.liesQttrListe(await pdfLesen(f));
        vorschau = SPMeldung.importVorschau(liste, STICHTAG);
        var server = vorschau.ok ? await D.importieren(SAISON, HALBRUNDE, liste.stichtag || STICHTAG, SPMeldung.rpcSpieler(vorschau), false) : null;
        ziel.innerHTML = importVorschauHtml(liste, vorschau, server);
        m.querySelector('#imp-speichern').disabled = !vorschau.ok;
        m.querySelector('#imp-speichern').textContent = vorschau.ok ? vorschau.uebernehmen.length + ' Spieler übernehmen' : 'Übernehmen';
        vorschau.stichtag = liste.stichtag || STICHTAG;
      } catch (err) { ziel.innerHTML = '<div class="befund bf-fehler">' + SYM.warnung() + '<div>' + esc(SPS.fehlerText(err)) + '</div></div>'; }
    });
    m.querySelector('#imp-speichern').addEventListener('click', async function () {
      if (!vorschau || !vorschau.ok) return;
      if (!window.confirm(vorschau.uebernehmen.length + ' Spieler mit SBEM in den Spielerpool übernehmen?')) return;
      try {
        await D.importieren(SAISON, HALBRUNDE, vorschau.stichtag, SPMeldung.rpcSpieler(vorschau), true);
        m.remove(); await laden();
      } catch (err) { fehler(err, 'Übernahme fehlgeschlagen'); }
    });
  }

  function importVorschauHtml(liste, v, server) {
    var k = function (z, t) { return '<div class="imp-kachel"><b>' + z + '</b><span>' + esc(t) + '</span></div>'; };
    var sonder = function (s) {
      return (s.qttr_status === 'nicht_vergleichbar' ? '<span class="marke-k mk-gelb">nicht vergleichbar</span> ' : '') +
             (s.qttr_status === 'fehlt' ? '<span class="marke-k mk-gelb">ohne Q-TTR</span> ' : '') +
             (s.sbnm ? '<span class="marke-k mk-gelb">SBNM · Sonderfall</span>' : '');
    };
    var hinweise = v.fehler.map(function (t) { return '<div class="befund bf-fehler">' + SYM.warnung() + '<div>' + esc(t) + '</div></div>'; })
      .concat(v.hinweise.map(function (t) { return '<div class="befund bf-pruefung">' + SYM.flagge() + '<div>' + esc(t) + '</div></div>'; }));
    v.sbnm.forEach(function (s) {
      hinweise.push('<div class="befund bf-pruefung">' + SYM.flagge() + '<div><b>Sonderfall:</b> ' + esc(s.name) + ' (' + esc(String(s.jahrgang || '')) +
        ') – zusätzliche Nachwuchs-Spielberechtigung (SBNM). Es wird keine Nachwuchs-Toleranz angewendet, bis der Admin sie in den Angaben bestätigt.</div></div>');
    });
    v.nichtVergleichbar.concat(v.ohneWert).forEach(function (s) {
      hinweise.push('<div class="befund bf-pruefung">' + SYM.flagge() + '<div><b>Sonderfall:</b> ' + esc(s.name) + ' (' + esc(String(s.jahrgang || '')) + ') – ' +
        (s.qttr_status === 'fehlt' ? 'kein Q-TTR-Wert' : 'Q-TTR-Wert ' + esc(String(s.qttr)) + '* nicht vergleichbar') +
        '. Einstufung legt die zuständige Stelle fest (WO H 2.2); nicht in die Toleranzprüfung einbezogen.</div></div>');
    });
    if (server) hinweise.push('<div class="befund bf-hinweis">' + SYM.haken() + '<div>Serverprüfung: ' + server.neu + ' neu, ' + server.aktualisiert + ' aktualisiert' +
      (server.nicht_mehr_gelistet ? ', ' + server.nicht_mehr_gelistet + ' nicht mehr gelistet (davon ' + server.davon_aufgestellt + ' aufgestellt – bleiben markiert erhalten)' : '') + '.</div></div>');
    var zeilen = v.uebernehmen.map(function (s) {
      return '<tr><td>' + qttrHtml(s) + '</td><td>' + esc(s.name) + '</td><td>' + esc(String(s.jahrgang || '')) + '</td><td>' + esc(s.spielberechtigung) + '</td><td>' + sonder(s) + '</td></tr>';
    }).join('');
    return '<div class="sp-meta">' + esc(liste.verein || 'Verein nicht erkannt') + ' · Stichtag ' + esc((liste.stichtag || '?').split('-').reverse().join('.')) + '</div>' +
      '<div class="imp-kacheln">' + k(v.uebernehmen.length, 'mit SBEM – übernehmen') + k(v.ohneSbem, 'ohne SBEM – ausgelassen') +
        k(v.nichtVergleichbar.length, 'nicht vergleichbar (*)') + k(v.ohneWert.length, 'ohne Q-TTR') + k(v.sbnm.length, 'SBNM – Sonderfall') + '</div>' +
      '<div class="befunde" style="margin-bottom:12px">' + hinweise.join('') + '</div>' +
      '<div class="imp-scroll"><table class="imp-tabelle"><thead><tr><th>Q-TTR</th><th>Name</th><th>Jg.</th><th>Spielberechtigung</th><th>Sonderfall</th></tr></thead><tbody>' + zeilen + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- Export
  function dateiname(endung) {
    return 'FCStrass_Mannschaftsmeldung_' + HALBRUNDE.replace('ü', 'ue') + '_' + SAISON.replace('/', '-') + '.' + endung;
  }
  async function exportPdf() {
    try {
      await ladePDFLibs();
      var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      var NAVY = [13, 27, 42], ORANGE = [212, 98, 10];
      var zeilen = SPMeldung.exportZeilen(ST.ergebnis);
      doc.setFillColor.apply(doc, NAVY); doc.rect(0, 0, 297, 24, 'F');
      doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.text('FC Strass · Mannschaftsmeldung ' + HALBRUNDE + ' ' + SAISON, 12, 11);
      doc.setFontSize(9.5); doc.text('Q-TTR-Stichtag ' + STICHTAG.split('-').reverse().join('.') + ' · Stand ' + new Date().toLocaleString('de-DE') +
        ' · Regelprüfung nach TTBW-WO H 2.2–2.4 (Hinweise, keine Genehmigung)', 12, 18);
      var y = 30;
      ST.mannschaften.forEach(function (m) {
        var p = ST.ergebnis.proMannschaft[m.nr];
        doc.setTextColor.apply(doc, ORANGE); doc.setFontSize(12);
        doc.text(m.name + ' – ' + STATUS_TEXT[statusVon(m.id)] + ' – ' + p.anzahl + '/' + p.min + ' Spieler', 12, y);
        doc.autoTable({ startY: y + 2, margin: { left: 12, right: 12 }, styles: { fontSize: 8.5, cellPadding: 1.6 },
          headStyles: { fillColor: NAVY }, columnStyles: { 0: { cellWidth: 14 }, 1: { cellWidth: 58 }, 2: { cellWidth: 16 }, 3: { cellWidth: 44 } },
          head: [['Pos.', 'Name', 'Q-TTR', 'Sperrvermerk', 'Hinweise']],
          body: zeilen.filter(function (z) { return z.mannschaft === m.nr; }).map(function (z) { return [z.position, z.name, z.qttr, z.sperrvermerk, z.hinweise]; }) });
        y = doc.lastAutoTable.finalY + 9;
        if (y > 180) { doc.addPage(); y = 16; }
      });
      doc.setTextColor(90, 90, 90); doc.setFontSize(8);
      doc.text('Sperrvermerke: „vorgeschlagen“ = Prüfhinweis der App; „bestätigt“ = in click-TT durch die zuständige Stelle erteilt. Die Meldung in click-TT erfolgt manuell.', 12, 203);
      doc.save(dateiname('pdf'));
    } catch (err) { fehler(err, 'PDF-Export fehlgeschlagen'); }
  }
  async function exportExcel() {
    try {
      await ladeExcelJS();
      var wb = new window.ExcelJS.Workbook();
      var ws = wb.addWorksheet('Mannschaftsmeldung');
      ws.columns = [{ header: 'Position', key: 'position', width: 10 }, { header: 'Mannschaft', key: 'mannschaft', width: 14 },
        { header: 'Name', key: 'name', width: 30 }, { header: 'Q-TTR (11.12.2026)', key: 'qttr', width: 18 },
        { header: 'Sperrvermerk', key: 'sperrvermerk', width: 32 }, { header: 'Hinweise (WO H 2.2–2.4)', key: 'hinweise', width: 110 }];
      SPMeldung.exportZeilen(ST.ergebnis).forEach(function (z) { ws.addRow(Object.assign({}, z, { mannschaft: z.mannschaft + '. Mannschaft' })); });
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D1B2A' } };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      var st = wb.addWorksheet('Status');
      st.columns = [{ header: 'Mannschaft', key: 'm', width: 16 }, { header: 'Status', key: 's', width: 20 }, { header: 'Spieler', key: 'a', width: 10 },
        { header: 'Mindeststärke', key: 'min', width: 14 }, { header: 'Fehler', key: 'f', width: 10 }, { header: 'Prüfhinweise', key: 'p', width: 14 }];
      ST.mannschaften.forEach(function (m) {
        var p = ST.ergebnis.proMannschaft[m.nr];
        st.addRow({ m: m.name, s: STATUS_TEXT[statusVon(m.id)], a: p.anzahl, min: p.min, f: p.fehler, p: p.pruefungen });
      });
      st.getRow(1).font = { bold: true };
      var buf = await wb.xlsx.writeBuffer();
      var url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      var a = document.createElement('a'); a.href = url; a.download = dateiname('xlsx'); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    } catch (err) { fehler(err, 'Excel-Export fehlgeschlagen'); }
  }

  // ---------------------------------------------------------------- Ereignisse
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-aktion]');
    if (!el || el.closest('.sp-modal')) return;
    var a = el.getAttribute('data-aktion'), id = uuid(el.getAttribute('data-id')), mid = el.getAttribute('data-mid');
    if (mid !== 'gesamt') mid = uuid(mid);
    var aktiv = ST.aktiv;
    switch (a) {
      case 'reiter': if (mid) { ST.aktiv = mid; zeichnen(); } break;
      case 'hinzufuegen': if (id) einfuegen(aktiv, id, null); break;
      case 'entfernen': if (id && darfBearbeiten(aktiv)) { ST.entwurf[aktiv] = ST.entwurf[aktiv].filter(function (x) { return x !== id; }); zeichnen(); } break;
      case 'hoch': if (id && darfBearbeiten(aktiv)) verschieben(aktiv, id, ST.entwurf[aktiv].indexOf(id) - 1); break;
      case 'runter': if (id && darfBearbeiten(aktiv)) verschieben(aktiv, id, ST.entwurf[aktiv].indexOf(id) + 1); break;
      case 'speichern': if (mid) speichern(mid); break;
      case 'verwerfen': if (mid) { ST.entwurf[mid] = ST.gespeichert[mid].slice(); zeichnen(); } break;
      case 'status': if (mid) statusSetzen(mid, el.getAttribute('data-status')); break;
      case 'angaben': if (id && ST.istAdmin) angabenOeffnen(id); break;
      case 'import': if (ST.istAdmin) importOeffnen(); break;
      case 'export-pdf': exportPdf(); break;
      case 'export-xlsx': exportExcel(); break;
      case 'abmelden': D.abmelden().then(function () { window.location.href = 'login.html'; }); break;
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'pool-suche') {
      ST.suche = e.target.value; var pos = e.target.selectionStart;
      zeichnen();
      var neu = document.getElementById('pool-suche'); if (neu) { neu.focus(); try { neu.setSelectionRange(pos, pos); } catch (x) { /* optional */ } }
    }
  });
  document.addEventListener('change', function (e) { if (e.target.id === 'pool-frei') { ST.nurFrei = e.target.checked; zeichnen(); } });

  // Drag-and-drop: Pool → Aufstellung, Umsortieren innerhalb der Aufstellung
  document.addEventListener('dragstart', function (e) {
    var el = e.target.closest && e.target.closest('[data-zieh]');
    if (!el) return;
    ST.ziehen = { art: el.getAttribute('data-zieh'), id: uuid(el.getAttribute('data-id')) };
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', ST.ziehen.id); } catch (x) { /* optional */ }
    el.classList.add('zieht');
  });
  document.addEventListener('dragend', function () { ST.ziehen = null; document.querySelectorAll('.zieht, .ziel').forEach(function (x) { x.classList.remove('zieht', 'ziel'); }); });
  document.addEventListener('dragover', function (e) {
    var ziel = e.target.closest && e.target.closest('#aufstellung');
    if (!ziel || !ST.ziehen) return;
    e.preventDefault(); ziel.classList.add('ziel');
  });
  document.addEventListener('drop', function (e) {
    var ziel = e.target.closest && e.target.closest('#aufstellung');
    if (!ziel || !ST.ziehen || !ST.ziehen.id) return;
    e.preventDefault();
    var mid = uuid(ziel.getAttribute('data-mid')), zeile = e.target.closest('.auf-zeile');
    var idx = zeile ? Number(zeile.getAttribute('data-index')) : ST.entwurf[mid].length;
    if (zeile) { var r = zeile.getBoundingClientRect(); if (e.clientY > r.top + r.height / 2) idx++; }
    if (ST.ziehen.art === 'pool') einfuegen(mid, ST.ziehen.id, idx);
    else if (darfBearbeiten(mid)) {
      var alt = ST.entwurf[mid].indexOf(ST.ziehen.id);
      verschieben(mid, ST.ziehen.id, alt < idx ? idx - 1 : idx);
    }
  });
  window.addEventListener('beforeunload', function (e) { if (irgendwasGeaendert()) { e.preventDefault(); e.returnValue = ''; } });

  // ---------------------------------------------------------------- Start
  function kopf() {
    document.querySelectorAll('[data-sym]').forEach(function (el) { var f = SYM[el.getAttribute('data-sym')]; if (f) el.outerHTML = f(el.className); });
    var logo = document.getElementById('marke-logo'); if (logo) logo.outerHTML = SYM.marke();
    document.getElementById('header-status').innerHTML =
      '<span class="nutzer-bild">' + SYM.nutzer() + '</span><div><div class="nutzer-rolle">' + esc(ST.istAdmin ? 'Admin' : 'Mannschaftsführer') + '</div>' +
      '<div class="nutzer-mail" title="' + esc(ST.email) + '">' + esc(ST.email) + '</div></div>' +
      '<button class="nutzer-ab" data-aktion="abmelden" title="Abmelden" aria-label="Abmelden">' + SYM.abmelden('sym-s') + '<span class="nutzer-ab-text">Abmelden</span></button>';
  }
  async function start() {
    var s = await D.sitzung();
    if (!s) { window.location.href = 'login.html'; return; }
    ST.email = s.user.email || '';
    try {
      var rollen = await D.rollen(s.user.id);
      ST.istAdmin = rollen.some(function (r) { return r.rolle === 'admin'; });
      rollen.forEach(function (r) { if (r.mannschaft_id) ST.eigene[r.mannschaft_id] = true; });
      kopf();
      await laden();
    } catch (err) {
      kopf();
      document.getElementById('inhalt').innerHTML = '<div class="befund bf-fehler">' + SYM.warnung() + '<div>' + esc(SPS.fehlerText(err)) + '</div></div>';
    }
  }
  window.SPMeldungApp = { zustand: ST, laden: laden };
  start();
})();
