-- Sources tab: show who added a file. The dashboard has no personal accounts (links are shared), so the person types their name
-- on upload (stored as typed); files added by us during setup read "Команда Satuu AI". The date is created_at.
alter table public.hotel_sources add column if not exists added_by text check (added_by is null or char_length(added_by) between 1 and 60);
update public.hotel_sources set added_by = 'Команда Satuu AI' where added_by is null;
-- hotel_source_add gets a required p_added_by; hotel_sources_list returns added_by (bodies: see the applied migration)
