-- conversations.wa_number_id is the real link to a number; the older text column conversations.phone_number_id was
-- never filled for chats created before per-number routing existed. Fill it from the linked number so both agree.
-- Data only: no schema change. The triggers on conversations fire only on updates of state / outcome, not on this column.
update public.conversations c
   set phone_number_id = w.phone_number_id
  from public.wa_numbers w
 where w.id = c.wa_number_id
   and c.phone_number_id is distinct from w.phone_number_id;
