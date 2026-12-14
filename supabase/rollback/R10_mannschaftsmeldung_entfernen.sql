-- ============================================================================
-- Rückfall zu Migration 10 · Mannschaftsmeldung & Q-TTR vollständig entfernen
-- ============================================================================
-- Entfernt ausschließlich die Objekte des Moduls (mm_*). Spielplan, Abfragen,
-- Antworten und sr_* bleiben unberührt. ACHTUNG: löscht die erfassten
-- Mannschaftsmeldungen – vorher Backup ziehen bzw. PDF/Excel exportieren.
-- ============================================================================
begin;
drop function if exists public.mm_status_setzen(uuid, uuid, text);
drop function if exists public.mm_aufstellung_speichern(uuid, uuid, uuid[]);
drop function if exists public.mm_spieler_angaben(uuid, boolean, boolean, uuid, boolean, boolean);
drop function if exists public.mm_import(text, text, date, jsonb, boolean);
drop function if exists public.mm_mannschaften();
drop table if exists public.mm_status;
drop table if exists public.mm_aufstellung;
drop table if exists public.mm_spieler;
drop table if exists public.mm_meldung;
drop function if exists private.mm_darf_lesen();
commit;
