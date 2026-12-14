-- Mannschaftsmeldung & Q-TTR (Migration 10): Rechte und Transaktionen
-- Synthetische Spieler (Pool P1–P8), keine echten Daten.
begin;
select plan(37);

create temp table bestand as
  select (select count(*) from public.spieltermine) t, (select count(*) from public.verfuegbarkeiten) v,
         (select count(*) from public.spieler) s, (select count(*) from public.mannschaften) m;

-- ------------------------------------------------------------ Import
\set liste '''[{"name":"Pool, Paula","jahrgang":1990,"geschlecht":"w","qttr":1700,"qttr_status":"vergleichbar","spielberechtigung":"SBEM"},{"name":"Pool, Peter","jahrgang":1985,"geschlecht":"m","qttr":1650,"qttr_status":"vergleichbar","spielberechtigung":"SBEM, SBSM"},{"name":"Pool, Pia","jahrgang":2009,"geschlecht":"w","qttr":1600,"qttr_status":"vergleichbar","spielberechtigung":"SBNM, SBEM"},{"name":"Pool, Paul","jahrgang":1980,"geschlecht":"m","qttr":1550,"qttr_status":"vergleichbar","spielberechtigung":"SBEM"},{"name":"Pool, Pit","jahrgang":1979,"geschlecht":"m","qttr":990,"qttr_status":"nicht_vergleichbar","spielberechtigung":"SBEM"},{"name":"Pool, Pan","jahrgang":1999,"geschlecht":"d","qttr":null,"qttr_status":"fehlt","spielberechtigung":"SBEM"}]'''

:als_anon
select throws_ok($$select public.mm_import('2026/27','Rückrunde','2026-12-11','[]'::jsonb,false)$$, '42501', null, 'anon darf mm_import nicht ausführen');
select throws_ok($$select count(*) from public.mm_spieler$$, '42501', null, 'anon hat keinen Lesezugriff auf den Spielerpool');
select throws_ok($$select * from public.mm_mannschaften()$$, '42501', null, 'anon darf mm_mannschaften nicht aufrufen');

:als_mf1
select throws_ok(format('select public.mm_import(%L,%L,%L,%L::jsonb,true)', '2026/27','Rückrunde','2026-12-11', :liste), '42501', null, 'MF darf die Q-TTR-Liste nicht übernehmen');

:als_admin
select is((public.mm_import('2026/27','Rückrunde','2026-12-11', :liste::jsonb, false))->>'neu', '6', 'Admin: Prüflauf meldet 6 neue Spieler');
select is((select count(*)::int from public.mm_meldung), 0, 'Prüflauf speichert nichts');
select is((public.mm_import('2026/27','Rückrunde','2026-12-11', :liste::jsonb, true))->>'neu', '6', 'Admin: Übernahme speichert 6 Spieler');
select is((select count(*)::int from public.mm_spieler), 6, '6 Spieler im Pool');
select ok((select not nachwuchs and spielberechtigung ~ 'SBNM' from public.mm_spieler where name = 'Pool, Pia'), 'SBNM bleibt Sonderfall, keine ungeprüfte Nachwuchs-Toleranz');
select is((select qttr_status from public.mm_spieler where name = 'Pool, Pan'), 'fehlt', 'fehlender Q-TTR-Wert bleibt gekennzeichnet');
select throws_ok($$select public.mm_import('2026/27','Rückrunde','2026-12-11','[{"name":"Senior, Sam","jahrgang":1950,"qttr":1200,"qttr_status":"vergleichbar","spielberechtigung":"SBSM"}]'::jsonb,true)$$,
  '22023', null, 'Spieler ohne SBEM werden abgewiesen');
select is((public.mm_import('2026/27','Rückrunde','2026-12-11', :liste::jsonb, true))->>'aktualisiert', '6', 'erneuter Import aktualisiert statt zu duplizieren');
select is((select count(*)::int from public.mm_spieler), 6, 'weiterhin 6 Spieler (keine Dubletten)');

-- ------------------------------------------------------------ Lesen
:als_mf2
select is((select count(*)::int from public.mm_spieler), 6, 'MF 2 sieht den gemeinsamen Spielerpool');
select is((select array_agg(nr order by nr) from public.mm_mannschaften()), array[1,2,3], 'MF 2 sieht Nummern aller drei Mannschaften für die Gesamtprüfung');
select is((select min_spieler from public.mm_mannschaften() where nr = 3), 4, 'Mindeststärke der 3. Mannschaft: 4');
:als_ohne
select is((select count(*)::int from public.mm_spieler), 0, 'Nutzer ohne Rolle sieht nichts');
select throws_ok($$insert into public.mm_aufstellung (spieler_id, meldung_id, mannschaft_id, position) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 1)$$,
  '42501', null, 'kein direktes Schreiben in mm_aufstellung');

-- ------------------------------------------------------------ Aufstellung
:als_postgres
create temp table ids as
  select (select id from public.mm_meldung) as meldung,
         (select id from public.mm_spieler where name = 'Pool, Paula') as paula,
         (select id from public.mm_spieler where name = 'Pool, Peter') as peter,
         (select id from public.mm_spieler where name = 'Pool, Pia') as pia,
         (select id from public.mm_spieler where name = 'Pool, Paul') as paul;
grant select on ids to authenticated;

:als_mf1
select is(public.mm_aufstellung_speichern((select meldung from ids), :m1, array[(select paula from ids), (select peter from ids)]), 2,
  'MF 1 speichert die eigene Aufstellung');
select is((select array_agg(position order by position) from public.mm_aufstellung where mannschaft_id = :m1), array[1,2], 'Positionen 1.1 und 1.2 vergeben');
select throws_ok(format('select public.mm_aufstellung_speichern(%L,%L,array[%L]::uuid[])', (select meldung from ids), :m2, (select pia from ids)),
  '42501', null, 'MF 1 darf die 2. Mannschaft nicht bearbeiten');
select throws_ok(format('select public.mm_aufstellung_speichern(%L,%L,array[%L,%L]::uuid[])', (select meldung from ids), :m1, (select paula from ids), (select paula from ids)),
  '22023', null, 'derselbe Spieler zweimal in einer Liste wird abgewiesen');

:als_mf2
select throws_ok(format('select public.mm_aufstellung_speichern(%L,%L,array[%L]::uuid[])', (select meldung from ids), :m2, (select peter from ids)),
  '23505', null, 'Spieler der 1. Mannschaft kann nicht zusätzlich in der 2. gemeldet werden');
select is(public.mm_aufstellung_speichern((select meldung from ids), :m2, array[(select pia from ids), (select paul from ids)]), 2,
  'MF 2 speichert die eigene Aufstellung');

:als_mf1
select is(public.mm_aufstellung_speichern((select meldung from ids), :m1, array[(select peter from ids), (select paula from ids)]), 2,
  'Reihenfolge ändern: Neuspeichern in einer Transaktion');
select is((select position from public.mm_aufstellung where spieler_id = (select peter from ids)), 1, 'Peter steht jetzt auf 1.1');

-- ------------------------------------------------------------ Status und Freigabe
select lives_ok(format('select public.mm_status_setzen(%L,%L,%L)', (select meldung from ids), :m1, 'eingereicht'), 'MF reicht die eigene Meldung ein');
select throws_ok(format('select public.mm_status_setzen(%L,%L,%L)', (select meldung from ids), :m1, 'freigegeben'), '42501', null, 'MF darf nicht intern freigeben');
select throws_ok(format('select public.mm_status_setzen(%L,%L,%L)', (select meldung from ids), :m2, 'eingereicht'), '42501', null, 'MF 1 darf den Status der 2. Mannschaft nicht setzen');
:als_admin
select lives_ok(format('select public.mm_status_setzen(%L,%L,%L)', (select meldung from ids), :m1, 'freigegeben'), 'Admin erteilt die interne Freigabe');
:als_mf1
select throws_ok(format('select public.mm_aufstellung_speichern(%L,%L,array[%L]::uuid[])', (select meldung from ids), :m1, (select paula from ids)),
  '42501', null, 'freigegebene Meldung ist für den MF gesperrt');
select throws_ok(format('select public.mm_status_setzen(%L,%L,%L)', (select meldung from ids), :m1, 'in_bearbeitung'), '42501', null, 'MF kann die Freigabe nicht zurücknehmen');
select is((select count(*)::int from public.mm_aufstellung where mannschaft_id = :m1), 2, 'Aufstellung nach abgewiesenem Versuch unverändert');

-- ------------------------------------------------------------ Angaben (Admin)
select throws_ok(format('select public.mm_spieler_angaben(%L,false,false,%L,true,false)', (select paul from ids), :m2), '42501', null, 'MF darf Sperrvermerk-Angaben nicht ändern');
:als_admin
select lives_ok(format('select public.mm_spieler_angaben(%L,false,false,%L,true,true)', (select paul from ids), :m2), 'Admin erfasst bisherige Mannschaft und bestätigten Sperrvermerk');
select throws_ok(format('select public.mm_spieler_angaben(%L,false,false,null,true,false)', (select paul from ids)), '22023', null, 'Vorrunden-Sperrvermerk ohne bisherige Mannschaft wird abgewiesen');

-- ------------------------------------------------------------ Bestand unberührt
:als_postgres
select ok((select (t, v, s, m) = ((select count(*) from public.spieltermine), (select count(*) from public.verfuegbarkeiten),
                                    (select count(*) from public.spieler), (select count(*) from public.mannschaften)) from bestand),
  'Spieltermine, Antworten, Spieler und Mannschaften unverändert');
select * from finish();
rollback;
