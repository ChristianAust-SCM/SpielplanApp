// ============================================================
// Mannschaftsmeldung – zentrale Datenzugriffsschicht
// ------------------------------------------------------------
// Einzige Stelle mit Supabase-Aufrufen für dieses Modul. Lesen über
// RLS (mm_*), Schreiben ausschließlich über Serverfunktionen.
// Für Titan_Ghost nur diese Datei austauschen.
// ============================================================
(function (root) {
  'use strict';

  var SPALTEN = {
    meldung: 'id, saison, halbrunde, stichtag, importiert_am',
    spieler: 'id, meldung_id, name, jahrgang, geschlecht, qttr, qttr_status, spielberechtigung, in_liste, ' +
             'nachwuchs, landeskader, vorrunde_mannschaft_id, vorrunde_sperrvermerk, sperrvermerk_clicktt',
    aufstellung: 'spieler_id, mannschaft_id, position',
    status: 'mannschaft_id, status, geaendert_am'
  };

  function pruefe(res) {
    if (res && res.error) throw res.error;
    return res ? res.data : null;
  }

  function erstelle(sb) {
    return {
      sitzung: async function () { return (await sb.auth.getSession()).data.session; },
      abmelden: function () { return sb.auth.signOut(); },

      rollen: async function (userId) {
        return pruefe(await sb.from('nutzer_rollen').select('mannschaft_id, rolle').eq('user_id', userId)) || [];
      },
      mannschaften: async function () { return pruefe(await sb.rpc('mm_mannschaften')) || []; },

      meldung: async function (saison, halbrunde) {
        var r = pruefe(await sb.from('mm_meldung').select(SPALTEN.meldung)
          .eq('saison', saison).eq('halbrunde', halbrunde).limit(1));
        return (r && r[0]) || null;
      },
      spieler: async function (meldungId) {
        return pruefe(await sb.from('mm_spieler').select(SPALTEN.spieler).eq('meldung_id', meldungId)) || [];
      },
      aufstellung: async function (meldungId) {
        return pruefe(await sb.from('mm_aufstellung').select(SPALTEN.aufstellung).eq('meldung_id', meldungId)
          .order('position')) || [];
      },
      status: async function (meldungId) {
        return pruefe(await sb.from('mm_status').select(SPALTEN.status).eq('meldung_id', meldungId)) || [];
      },

      importieren: async function (saison, halbrunde, stichtag, spieler, speichern) {
        return pruefe(await sb.rpc('mm_import', { p_saison: saison, p_halbrunde: halbrunde, p_stichtag: stichtag,
                                                   p_spieler: spieler, p_speichern: !!speichern }));
      },
      aufstellungSpeichern: async function (meldungId, mannschaftId, spielerIds) {
        return pruefe(await sb.rpc('mm_aufstellung_speichern', { p_meldung_id: meldungId, p_mannschaft_id: mannschaftId,
                                                                  p_spieler: spielerIds }));
      },
      statusSetzen: async function (meldungId, mannschaftId, status) {
        return pruefe(await sb.rpc('mm_status_setzen', { p_meldung_id: meldungId, p_mannschaft_id: mannschaftId, p_status: status }));
      },
      angabenSpeichern: async function (spielerId, a) {
        return pruefe(await sb.rpc('mm_spieler_angaben', {
          p_spieler_id: spielerId, p_nachwuchs: !!a.nachwuchs, p_landeskader: !!a.landeskader,
          p_vorrunde_mannschaft_id: a.vorrunde_mannschaft_id || null, p_vorrunde_sperrvermerk: !!a.vorrunde_sperrvermerk,
          p_sperrvermerk_clicktt: !!a.sperrvermerk_clicktt }));
      }
    };
  }

  var api = { erstelle: erstelle, SPALTEN: SPALTEN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SPMeldungDaten = api;
})(this);
