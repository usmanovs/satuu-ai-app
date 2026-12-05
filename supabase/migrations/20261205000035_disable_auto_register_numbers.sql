-- Unknown phone_number_ids are now logged and ignored (n8n function v17+). Numbers are added only on purpose.
update public.businesses set auto_register_numbers = false where auto_register_numbers is distinct from false;
