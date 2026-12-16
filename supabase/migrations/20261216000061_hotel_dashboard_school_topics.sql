-- Dashboard links get a kind: 'hotel' (default) or 'school'. A school link (Kupuev Academy) counts school topics on the overview.
alter table public.hotel_dashboard_links add column if not exists kind text not null default 'hotel';
alter table public.hotel_dashboard_links drop constraint if exists hotel_dashboard_links_kind_check;
alter table public.hotel_dashboard_links add constraint hotel_dashboard_links_kind_check check (kind in ('hotel', 'school'));

do $mig$
declare
  d text;
  hotel_end constant text := E'''(банкет|свадьб|корпоратив|мероприят|event|wedding|юрт)'')\n  )';
begin
  d := pg_get_functiondef('public.hotel_dashboard(text,int)'::regprocedure);
  if position('''admission''' in d) > 0 then return; end if; -- already applied
  if position('  topics(key, label, re) as (values' in d) = 0 or position(hotel_end in d) = 0 then raise exception 'hotel_dashboard: topics pattern not found'; end if;
  d := replace(d, '  topics(key, label, re) as (values', '  topics(key, label, re) as (select * from (values');
  d := replace(d, hotel_end, E'''(банкет|свадьб|корпоратив|мероприят|event|wedding|юрт)'')\n  ) h(key, label, re) where v_link.kind <> ''school''\n'
    || E'  union all select * from (values\n'
    || E'    (''admission'',   ''Поступление и лист ожидания'', ''(поступ|запис|лист ожидан|анкет|зачисл|принима|приём|прием|набор|кабыл|катта)''),\n'
    || E'    (''price'',       ''Стоимость обучения'',          ''(сколько|стоим|цен[аы]|оплат|price|cost|how much|канча|баасы|акы)''),\n'
    || E'    (''grade'',       ''Классы и возраст'',            ''(класс|grade|возраст|жаш)''),\n'
    || E'    (''test'',        ''Тест и визит в школу'',        ''(тест|экзамен|собеседован|визит|приехать|экскурс|test|visit)''),\n'
    || E'    (''scholarship'', ''Стипендии'',                   ''(стипенд|грант|scholar|бесплатн)''),\n'
    || E'    (''study'',       ''Предметы и результаты'',       ''(математ|английск|english|предмет|программ|язык обучен|орт|ort|sat|ielts|университет|universit)''),\n'
    || E'    (''schedule'',    ''Режим дня и школьная жизнь'',  ''(расписан|полный день|до скольки|во сколько|кружк|секци|питани|форма|транспорт)''),\n'
    || E'    (''address'',     ''Адрес и контакты'',            ''(адрес|где |кайда|location|address|телефон)'')\n'
    || E'  ) s(key, label, re) where v_link.kind = ''school''\n  )');
  execute d;
end
$mig$;

update public.hotel_dashboard_links set kind = 'school' where label = 'Kupuev Academy';
