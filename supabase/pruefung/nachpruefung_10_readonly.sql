-- ============================================================================
-- Nachprüfung Migration 10 (Mannschaftsmeldung) – AUSSCHLIESSLICH LESEND
-- ============================================================================
-- Läuft als postgres in einer read-only-Transaktion und endet mit ROLLBACK.
-- Simuliert je Konto mit Rolle die Sicht von PostgREST (SET LOCAL ROLE
-- authenticated + JWT-Claim). Ausgabe nur als NOTICE: Pseudonym (Hash), Rolle,
-- Prüfergebnisse – keine Namen, E-Mails oder IDs.
-- Soll: letzte Zeile „M10_PRUEFUNG geprueft=N ok=N fehler=0“.
-- ============================================================================
begin transaction read only;
set local statement_timeout = '15s';

do $$
declare
  ok int := 0; fehler int := 0;
  k record; m record;
  n int; n_mm int; frei text; soll text; ist_adm boolean;
  tab text; priv text;
begin

  -- 1. Objekte vorhanden, RLS aktiv, Policies nur SELECT
  foreach tab in array array['mm_meldung','mm_spieler','mm_aufstellung','mm_status'] loop
    if exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
                where s.nspname = 'public' and c.relname = tab and c.relkind = 'r' and c.relrowsecurity)
    then ok := ok + 1; else fehler := fehler + 1; raise notice 'FEHLER tabelle/rls %', tab; end if;
    select count(*) into n from pg_policies where schemaname = 'public' and tablename = tab;
    select count(*) into n_mm from pg_policies where schemaname = 'public' and tablename = tab
       and cmd = 'SELECT' and roles = '{authenticated}';
    if n = 1 and n_mm = 1 then ok := ok + 1; else fehler := fehler + 1; raise notice 'FEHLER policies % (% / %)', tab, n, n_mm; end if;
    -- 2. Tabellenrechte: anon nichts, authenticated nur SELECT
    foreach priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] loop
      if has_table_privilege('anon', 'public.' || tab, priv)
         or (priv <> 'SELECT' and has_table_privilege('authenticated', 'public.' || tab, priv))
         or (priv = 'SELECT' and not has_table_privilege('authenticated', 'public.' || tab, priv))
      then fehler := fehler + 1; raise notice 'FEHLER tabellenrecht % %', tab, priv;
      else ok := ok + 1; end if;
    end loop;
  end loop;

  -- 3. Funktionen: SECURITY DEFINER, search_path leer, anon ohne, authenticated mit EXECUTE
  for m in select p.oid, n.nspname || '.' || p.proname as name, p.prosecdef, p.proconfig
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'public' and p.proname in ('mm_mannschaften','mm_import','mm_spieler_angaben',
                                                          'mm_aufstellung_speichern','mm_status_setzen'))
               or (n.nspname = 'private' and p.proname = 'mm_darf_lesen') loop
    if m.prosecdef and m.proconfig @> array['search_path=""']
       and not has_function_privilege('anon', m.oid, 'EXECUTE')
       and has_function_privilege('authenticated', m.oid, 'EXECUTE')
    then ok := ok + 1; else fehler := fehler + 1; raise notice 'FEHLER funktion %', m.name; end if;
  end loop;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where (s.nspname = 'public' and p.proname like 'mm\_%') or (s.nspname = 'private' and p.proname = 'mm_darf_lesen');
  if n = 6 then ok := ok + 1; else fehler := fehler + 1; raise notice 'FEHLER anzahl mm-funktionen %', n; end if;

  -- 4. anon: kein Lesezugriff (Simulation)
  begin
    execute 'set local role anon';
    execute 'select count(*) from public.mm_spieler' into n;
    execute 'reset role';
    fehler := fehler + 1; raise notice 'FEHLER anon liest mm_spieler';
  exception when insufficient_privilege then
    execute 'reset role'; ok := ok + 1;
  end;

  -- 5. je Konto: Lesesicht und Schreibberechtigung je Mannschaft (wie mm_aufstellung_speichern)
  for k in
    select user_id, left(md5(user_id::text || 'spielplan-vorab'), 6) as konto,
           bool_or(rolle = 'admin') as admin, string_agg(distinct rolle, '+' order by rolle) as rollen
      from public.nutzer_rollen group by user_id order by 2
  loop
    perform set_config('request.jwt.claim.sub', k.user_id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', k.user_id, 'role', 'authenticated')::text, true);
    frei := ''; soll := '';
    for m in select id, substring(name from '^(\d+)\.') as nr from public.mannschaften
              where name ~ '^\d+\. Mannschaft$' order by 2 loop
      frei := frei || m.nr || ':' || case when private.darf_mannschaft(m.id) then 't' else 'f' end || ' ';
      soll := soll || m.nr || ':' || case when k.admin or exists (select 1 from public.nutzer_rollen r
                where r.user_id = k.user_id and r.mannschaft_id = m.id) then 't' else 'f' end || ' ';
    end loop;
    ist_adm := private.ist_admin();
    execute 'set local role authenticated';
    select count(*) into n from public.mm_mannschaften();
    select (select count(*) from public.mm_meldung) + (select count(*) from public.mm_spieler)
         + (select count(*) from public.mm_aufstellung) + (select count(*) from public.mm_status) into n_mm;
    execute 'reset role';
    if frei = soll and ist_adm = k.admin and n = 3
       and (k.admin or frei not like '%:t %:t %:t%')
    then ok := ok + 1; else fehler := fehler + 1; end if;
    raise notice 'KONTO konto=% rollen=% admin=% bearbeiten=% mannschaften_sichtbar=% mm_zeilen=%',
      k.konto, k.rollen, ist_adm, trim(frei), n, n_mm;
  end loop;

  -- 6. Mannschaften für das Modul: genau 3, Mindeststärken
  select string_agg(nr || '=' || min_spieler, ' ' order by nr) into frei
    from (select substring(name from '^(\d+)\.')::int nr, coalesce(min_spieler, 6) min_spieler
            from public.mannschaften where name ~ '^\d+\. Mannschaft$') x;
  raise notice 'MANNSCHAFTEN %', frei;
  if frei = '1=6 2=6 3=4' then ok := ok + 1; else fehler := fehler + 1; end if;

  raise notice 'M10_PRUEFUNG geprueft=% ok=% fehler=%', ok + fehler, ok, fehler;
end $$;

rollback;
