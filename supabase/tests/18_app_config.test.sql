begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select has_table('public', 'app_config', 'app_config exists');
select is((select count(*)::int from public.app_config), 1, 'seed row exists');
select is((select min_version_ios || '/' || latest_version_android || '/' || maintenance::text from public.app_config where id = 1), '1.0.0/1.0.0/false', 'seed values');

set local role anon;
select is((select count(*)::int from public.app_config), 1, 'anon can read');
reset role;

set local role authenticated;
select throws_ok($$update public.app_config set maintenance = true$$, '42501', null, 'authenticated cannot update');
select throws_ok($$insert into public.app_config (id) values (2)$$, '42501', null, 'authenticated cannot insert');
reset role;

select * from finish();
rollback;
