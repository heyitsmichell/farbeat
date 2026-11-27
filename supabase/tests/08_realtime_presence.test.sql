begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'SELECT' and roles @> array['authenticated']::name[]), 1, 'one select policy for authenticated');
select ok((select qual from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'SELECT') like '%presence%', 'select policy covers presence');
select ok((select qual from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'SELECT') like '%broadcast%', 'select policy still covers broadcast');
select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT' and roles @> array['authenticated']::name[]), 1, 'one insert policy for authenticated');
select ok((select with_check from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT') like '%''presence''%' and (select with_check from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT') not like '%broadcast%', 'clients may write presence only, never broadcast');
select ok((select bool_and(coalesce(qual, '') || coalesce(with_check, '') like '%get_my_couple_id%') from pg_policies where schemaname = 'realtime' and tablename = 'messages'), 'every realtime policy is scoped to the caller''s couple topic');

select * from finish();
rollback;
