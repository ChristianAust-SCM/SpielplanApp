-- ============================================================================
-- Migration 10 · Mannschaftsmeldung & Q-TTR (Modul, additiv)
-- Status: VORBEREITET, NICHT ANGEWENDET (Freigabe durch Christian erforderlich)
-- ============================================================================
-- Neue, eigenständige Tabellen mit Präfix mm_. Bestehende Tabellen (Spielplan,
-- Abfragen, Antworten, sr_*) werden weder gelesen noch verändert – einzige
-- Verknüpfung ist der Fremdschlüssel auf public.mannschaften(id).
--
-- Rechte (serverseitig):
--   * Lesen: jeder angemeldete Nutzer mit einer Rolle (MF oder Admin) –
--     alle Mannschaftsführer sehen den gemeinsamen Spielerpool.
--   * Schreiben ausschließlich über SECURITY-DEFINER-Funktionen:
--       mm_import            – nur Admin (Q-TTR-Liste übernehmen)
--       mm_spieler_angaben   – nur Admin (Vorrunde, Sperrvermerk click-TT, Nachwuchs)
--       mm_aufstellung_speichern – MF nur eigene Mannschaft, Admin alle
--       mm_status_setzen     – MF: in Bearbeitung/eingereicht (eigene),
--                              Admin: zusätzlich „freigegeben“ (interne Freigabe)
--   * anon: kein Zugriff. Spieler brauchen für dieses Modul keinen Login.
-- Rückfall: supabase/rollback/R10_mannschaftsmeldung_entfernen.sql
-- Titan_Ghost: nur Standard-PostgreSQL; Supabase-Bezug allein über
-- private.aktueller_nutzer() / private.ist_admin() / private.darf_mannschaft().
-- ============================================================================
begin;

-- --------------------------------------------------------------------- Tabellen
create table if not exists public.mm_meldung (
  id         uuid primary key default gen_random_uuid(),
  saison     text not null check (saison ~ '^\d{4}/\d{2}$'),
  halbrunde  text not null check (halbrunde in ('Vorrunde', 'Rückrunde')),
  stichtag   date not null,
  importiert_am timestamptz not null default now(),
  unique (saison, halbrunde)
);

create table if not exists public.mm_spieler (
  id          uuid primary key default gen_random_uuid(),
  meldung_id  uuid not null references public.mm_meldung(id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 120 and name !~ '[<>]'),
  jahrgang    int  check (jahrgang between 1900 and 2100),
  geschlecht  text check (geschlecht in ('m', 'w', 'd')),
  qttr        int  check (qttr between 0 and 3500),
  qttr_status text not null check (qttr_status in ('vergleichbar', 'nicht_vergleichbar', 'fehlt')),
  spielberechtigung text not null check (char_length(spielberechtigung) <= 60 and spielberechtigung !~ '[<>]'),
  in_liste    boolean not null default true,     -- false: in neuerer Liste nicht mehr enthalten
  nachwuchs   boolean not null default false,    -- Toleranz +35 (WO H 2.3)
  landeskader boolean not null default false,    -- Toleranz +70 (WO H 2.3)
  vorrunde_mannschaft_id uuid references public.mannschaften(id),
  vorrunde_sperrvermerk  boolean not null default false,
  sperrvermerk_clicktt   boolean not null default false,  -- offiziell in click-TT bestätigt
  unique (meldung_id, name, jahrgang)
);

create table if not exists public.mm_aufstellung (
  spieler_id    uuid primary key references public.mm_spieler(id) on delete cascade,  -- keine Doppelzuordnung
  meldung_id    uuid not null references public.mm_meldung(id) on delete cascade,
  mannschaft_id uuid not null references public.mannschaften(id),
  position      int  not null check (position between 1 and 30),
  geaendert_am  timestamptz not null default now(),
  constraint mm_aufstellung_position_eindeutig unique (meldung_id, mannschaft_id, position)
);

create table if not exists public.mm_status (
  meldung_id    uuid not null references public.mm_meldung(id) on delete cascade,
  mannschaft_id uuid not null references public.mannschaften(id),
  status        text not null default 'in_bearbeitung'
                check (status in ('in_bearbeitung', 'eingereicht', 'freigegeben')),
  geaendert_am  timestamptz not null default now(),
  geaendert_von uuid,
  primary key (meldung_id, mannschaft_id)
);

create index if not exists idx_mm_spieler_meldung on public.mm_spieler (meldung_id);
create index if not exists idx_mm_aufstellung_mannschaft on public.mm_aufstellung (meldung_id, mannschaft_id);

-- --------------------------------------------------------------------- Lesen
create or replace function private.mm_darf_lesen()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.nutzer_rollen where user_id = private.aktueller_nutzer());
$$;
revoke all on function private.mm_darf_lesen() from public, anon;
grant execute on function private.mm_darf_lesen() to authenticated;

alter table public.mm_meldung    enable row level security;
alter table public.mm_spieler    enable row level security;
alter table public.mm_aufstellung enable row level security;
alter table public.mm_status     enable row level security;

revoke all on public.mm_meldung, public.mm_spieler, public.mm_aufstellung, public.mm_status from public, anon, authenticated;
grant select on public.mm_meldung, public.mm_spieler, public.mm_aufstellung, public.mm_status to authenticated;

drop policy if exists mm_meldung_select on public.mm_meldung;
create policy mm_meldung_select on public.mm_meldung for select to authenticated using (private.mm_darf_lesen());
drop policy if exists mm_spieler_select on public.mm_spieler;
create policy mm_spieler_select on public.mm_spieler for select to authenticated using (private.mm_darf_lesen());
drop policy if exists mm_aufstellung_select on public.mm_aufstellung;
create policy mm_aufstellung_select on public.mm_aufstellung for select to authenticated using (private.mm_darf_lesen());
drop policy if exists mm_status_select on public.mm_status;
create policy mm_status_select on public.mm_status for select to authenticated using (private.mm_darf_lesen());
-- Keine insert/update/delete-Policies: Schreiben nur über die Funktionen unten.

-- Mannschaften für das Modul (alle drei; nur Name, Nummer, Mindeststärke –
-- keine Kontaktdaten). Die bestehende Policy auf mannschaften bleibt unverändert.
create or replace function public.mm_mannschaften()
returns table (id uuid, name text, nr int, min_spieler int)
language sql stable security definer
set search_path = ''
as $$
  select m.id, m.name, substring(m.name from '^(\d+)\.')::int, coalesce(m.min_spieler, 6)
    from public.mannschaften m
   where private.mm_darf_lesen() and m.name ~ '^\d+\. Mannschaft$'
   order by 3;
$$;

-- --------------------------------------------------------------------- Import (Admin)
-- p_spieler: [{name, jahrgang, geschlecht, qttr, qttr_status, spielberechtigung}]
-- Nur Spieler mit SBEM werden übernommen. p_speichern=false: reine Prüfung.
create or replace function public.mm_import(p_saison text, p_halbrunde text, p_stichtag date,
                                            p_spieler jsonb, p_speichern boolean default false)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_meldung uuid; v_neu int := 0; v_akt int := 0; v_weg int := 0; v_weg_aufgestellt int := 0;
  v_anz int; r jsonb; v_id uuid; v_namen text[] := '{}';
begin
  if not private.ist_admin() then
    raise exception 'Nur Administratoren dürfen die Q-TTR-Liste übernehmen' using errcode = '42501';
  end if;
  if p_halbrunde not in ('Vorrunde', 'Rückrunde') or p_saison !~ '^\d{4}/\d{2}$' or p_stichtag is null then
    raise exception 'Saison, Halbrunde oder Stichtag ungültig' using errcode = '22023';
  end if;
  if jsonb_typeof(p_spieler) <> 'array' then
    raise exception 'Spielerliste fehlt' using errcode = '22023';
  end if;
  v_anz := jsonb_array_length(p_spieler);
  if v_anz = 0 or v_anz > 400 then
    raise exception 'Spielerliste leer oder zu lang (max. 400)' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_spieler) loop
    if coalesce(r->>'spielberechtigung', '') !~ '(^|[ ,])SBEM($|[ ,])' then
      raise exception 'Nur Spieler mit Spielberechtigung SBEM zulässig' using errcode = '22023';
    end if;
    if coalesce(r->>'qttr_status', '') not in ('vergleichbar', 'nicht_vergleichbar', 'fehlt') then
      raise exception 'Q-TTR-Status ungültig' using errcode = '22023';
    end if;
    v_namen := v_namen || ((r->>'name') || '|' || coalesce(r->>'jahrgang', ''));
  end loop;
  if (select count(distinct x) from unnest(v_namen) x) <> v_anz then
    raise exception 'Doppelte Spieler in der Liste' using errcode = '22023';
  end if;

  select id into v_meldung from public.mm_meldung where saison = p_saison and halbrunde = p_halbrunde;
  if v_meldung is null then
    if p_speichern then
      insert into public.mm_meldung (saison, halbrunde, stichtag) values (p_saison, p_halbrunde, p_stichtag)
      returning id into v_meldung;
    end if;
  elsif p_speichern then
    update public.mm_meldung set stichtag = p_stichtag, importiert_am = now() where id = v_meldung;
  end if;

  for r in select * from jsonb_array_elements(p_spieler) loop
    v_id := null;
    if v_meldung is not null then
      select id into v_id from public.mm_spieler
       where meldung_id = v_meldung and name = r->>'name'
         and jahrgang is not distinct from nullif(r->>'jahrgang', '')::int;
    end if;
    if v_id is null then
      v_neu := v_neu + 1;
      if p_speichern then
        -- SBNM setzt KEINE Nachwuchs-Toleranz: nur Sonderfall, Bestätigung durch Admin (mm_spieler_angaben)
        insert into public.mm_spieler (meldung_id, name, jahrgang, geschlecht, qttr, qttr_status,
                                       spielberechtigung)
        values (v_meldung, r->>'name', nullif(r->>'jahrgang', '')::int, nullif(r->>'geschlecht', ''),
                nullif(r->>'qttr', '')::int, r->>'qttr_status', r->>'spielberechtigung');
      end if;
    else
      v_akt := v_akt + 1;
      if p_speichern then
        update public.mm_spieler
           set qttr = nullif(r->>'qttr', '')::int, qttr_status = r->>'qttr_status',
               spielberechtigung = r->>'spielberechtigung', geschlecht = nullif(r->>'geschlecht', ''),
               in_liste = true
         where id = v_id;
      end if;
    end if;
  end loop;

  if v_meldung is not null then
    select count(*), count(a.spieler_id) into v_weg, v_weg_aufgestellt
      from public.mm_spieler s left join public.mm_aufstellung a on a.spieler_id = s.id
     where s.meldung_id = v_meldung
       and (s.name || '|' || coalesce(s.jahrgang::text, '')) <> all (v_namen);
    if p_speichern then
      -- Nicht mehr gelistete Spieler: ohne Aufstellung entfernen, sonst nur markieren
      delete from public.mm_spieler s
       where s.meldung_id = v_meldung
         and (s.name || '|' || coalesce(s.jahrgang::text, '')) <> all (v_namen)
         and not exists (select 1 from public.mm_aufstellung a where a.spieler_id = s.id);
      update public.mm_spieler s set in_liste = false
       where s.meldung_id = v_meldung
         and (s.name || '|' || coalesce(s.jahrgang::text, '')) <> all (v_namen);
    end if;
  end if;

  return jsonb_build_object('meldung_id', v_meldung, 'neu', v_neu, 'aktualisiert', v_akt,
                            'nicht_mehr_gelistet', v_weg, 'davon_aufgestellt', v_weg_aufgestellt,
                            'gespeichert', p_speichern);
end $$;

-- --------------------------------------------------------------------- Angaben (Admin)
create or replace function public.mm_spieler_angaben(p_spieler_id uuid, p_nachwuchs boolean,
  p_landeskader boolean, p_vorrunde_mannschaft_id uuid, p_vorrunde_sperrvermerk boolean,
  p_sperrvermerk_clicktt boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.ist_admin() then
    raise exception 'Nur Administratoren dürfen diese Angaben ändern' using errcode = '42501';
  end if;
  if p_vorrunde_sperrvermerk and p_vorrunde_mannschaft_id is null then
    raise exception 'Für einen Vorrunden-Sperrvermerk ist die bisherige Mannschaft anzugeben' using errcode = '22023';
  end if;
  update public.mm_spieler
     set nachwuchs = coalesce(p_nachwuchs, false), landeskader = coalesce(p_landeskader, false),
         vorrunde_mannschaft_id = p_vorrunde_mannschaft_id,
         vorrunde_sperrvermerk = coalesce(p_vorrunde_sperrvermerk, false),
         sperrvermerk_clicktt = coalesce(p_sperrvermerk_clicktt, false)
   where id = p_spieler_id;
  if not found then
    raise exception 'Spieler nicht gefunden' using errcode = 'P0002';
  end if;
end $$;

-- --------------------------------------------------------------------- Aufstellung
-- Ersetzt die Aufstellung einer Mannschaft in einer Transaktion (Positionen 1..n
-- in der übergebenen Reihenfolge). Doppelzuordnung verhindert der Primärschlüssel.
create or replace function public.mm_aufstellung_speichern(p_meldung_id uuid, p_mannschaft_id uuid,
                                                           p_spieler uuid[])
returns int
language plpgsql security definer
set search_path = ''
as $$
declare v_status text; v_anz int := coalesce(array_length(p_spieler, 1), 0); v_konflikt text;
begin
  if not private.darf_mannschaft(p_mannschaft_id) then
    raise exception 'Keine Berechtigung für diese Mannschaft' using errcode = '42501';
  end if;
  if not exists (select 1 from public.mm_meldung where id = p_meldung_id) then
    raise exception 'Mannschaftsmeldung nicht gefunden' using errcode = 'P0002';
  end if;
  if v_anz > 30 then
    raise exception 'Zu viele Spieler (max. 30)' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_spieler) x) <> v_anz then
    raise exception 'Ein Spieler ist mehrfach aufgeführt' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_spieler) x
              where not exists (select 1 from public.mm_spieler s where s.id = x and s.meldung_id = p_meldung_id)) then
    raise exception 'Unbekannter Spieler' using errcode = '22023';
  end if;
  select status into v_status from public.mm_status
   where meldung_id = p_meldung_id and mannschaft_id = p_mannschaft_id for update;
  if v_status = 'freigegeben' then
    raise exception 'Die Meldung dieser Mannschaft ist freigegeben und gesperrt' using errcode = '42501';
  end if;
  select s.name into v_konflikt
    from public.mm_aufstellung a join public.mm_spieler s on s.id = a.spieler_id
   where a.spieler_id = any (p_spieler) and a.mannschaft_id <> p_mannschaft_id limit 1;
  if v_konflikt is not null then
    raise exception 'Spieler ist bereits in einer anderen Mannschaft gemeldet' using errcode = '23505';
  end if;

  delete from public.mm_aufstellung where meldung_id = p_meldung_id and mannschaft_id = p_mannschaft_id;
  insert into public.mm_aufstellung (spieler_id, meldung_id, mannschaft_id, position)
  select x, p_meldung_id, p_mannschaft_id, ord::int from unnest(p_spieler) with ordinality as u(x, ord);

  insert into public.mm_status (meldung_id, mannschaft_id, status, geaendert_von)
  values (p_meldung_id, p_mannschaft_id, 'in_bearbeitung', private.aktueller_nutzer())
  on conflict (meldung_id, mannschaft_id)
  do update set status = 'in_bearbeitung', geaendert_am = now(), geaendert_von = excluded.geaendert_von;
  return v_anz;
end $$;

-- --------------------------------------------------------------------- Status
create or replace function public.mm_status_setzen(p_meldung_id uuid, p_mannschaft_id uuid, p_status text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_alt text;
begin
  if p_status not in ('in_bearbeitung', 'eingereicht', 'freigegeben') then
    raise exception 'Status ungültig' using errcode = '22023';
  end if;
  if not private.darf_mannschaft(p_mannschaft_id) then
    raise exception 'Keine Berechtigung für diese Mannschaft' using errcode = '42501';
  end if;
  select status into v_alt from public.mm_status
   where meldung_id = p_meldung_id and mannschaft_id = p_mannschaft_id for update;
  if (p_status = 'freigegeben' or v_alt = 'freigegeben') and not private.ist_admin() then
    raise exception 'Die interne Freigabe erteilen oder zurücknehmen dürfen nur Administratoren' using errcode = '42501';
  end if;
  if p_status in ('eingereicht', 'freigegeben')
     and not exists (select 1 from public.mm_aufstellung where meldung_id = p_meldung_id and mannschaft_id = p_mannschaft_id) then
    raise exception 'Leere Aufstellung kann nicht eingereicht werden' using errcode = '22023';
  end if;
  insert into public.mm_status (meldung_id, mannschaft_id, status, geaendert_von)
  values (p_meldung_id, p_mannschaft_id, p_status, private.aktueller_nutzer())
  on conflict (meldung_id, mannschaft_id)
  do update set status = excluded.status, geaendert_am = now(), geaendert_von = excluded.geaendert_von;
end $$;

-- --------------------------------------------------------------------- Rechte
revoke all on function public.mm_mannschaften() from public, anon, authenticated;
grant execute on function public.mm_mannschaften() to authenticated;
revoke all on function public.mm_import(text, text, date, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.mm_spieler_angaben(uuid, boolean, boolean, uuid, boolean, boolean) from public, anon, authenticated;
revoke all on function public.mm_aufstellung_speichern(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.mm_status_setzen(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mm_import(text, text, date, jsonb, boolean) to authenticated;
grant execute on function public.mm_spieler_angaben(uuid, boolean, boolean, uuid, boolean, boolean) to authenticated;
grant execute on function public.mm_aufstellung_speichern(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.mm_status_setzen(uuid, uuid, text) to authenticated;

commit;
