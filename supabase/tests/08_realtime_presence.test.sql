begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- The server-owned couple topic (`couple:{id}`): clients read broadcast + presence, write presence only.
-- 0030 adds a separate live-drawing topic (`draw:{id}`), checked at the end and in 27_phase1_together.
create temporary view couple_pol as
  select * from pg_policies where schemaname = 'realtime' and tablename = 'messages'
     and coalesce(qual, '') || coalesce(with_check, '') like '%''couple:''%';
create temporary view draw_pol as
  select * from pg_policies where schemaname = 'realtime' and tablename = 'messages'
     and coalesce(qual, '') || coalesce(with_check, '') like '%''draw:''%';
create temporary view listen_pol as
  select * from pg_policies where schemaname = 'realtime' and tablename = 'messages'
     and coalesce(qual, '') || coalesce(with_check, '') like '%''listen:''%';
create temporary view date_pol as
  select * from pg_policies where schemaname = 'realtime' and tablename = 'messages'
     and coalesce(qual, '') || coalesce(with_check, '') like '%''date:''%';

select is((select count(*)::int from couple_pol where cmd = 'SELECT' and roles @> array['authenticated']::name[]), 1, 'one couple-topic select policy for authenticated');
select ok((select qual from couple_pol where cmd = 'SELECT') like '%presence%', 'select policy covers presence');
select ok((select qual from couple_pol where cmd = 'SELECT') like '%broadcast%', 'select policy still covers broadcast');
select is((select count(*)::int from couple_pol where cmd = 'INSERT' and roles @> array['authenticated']::name[]), 1, 'one couple-topic insert policy for authenticated');
select ok((select with_check from couple_pol where cmd = 'INSERT') like '%''presence''%' and (select with_check from couple_pol where cmd = 'INSERT') not like '%broadcast%', 'clients may write presence only on the couple topic, never broadcast');
select ok((select bool_and(coalesce(qual, '') || coalesce(with_check, '') like '%get_my_couple_id%') from pg_policies where schemaname = 'realtime' and tablename = 'messages'), 'every realtime policy is scoped to the caller''s couple');
select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages')
          - (select count(*)::int from couple_pol) - (select count(*)::int from draw_pol) - (select count(*)::int from listen_pol) - (select count(*)::int from date_pol), 0, 'no realtime policy outside the couple, draw, listen and date topics');
select ok((select bool_and(coalesce(qual, '') || coalesce(with_check, '') like '%live_draw_open%') from draw_pol), 'draw-topic policies need an open drawing room');

select * from finish();
rollback;
