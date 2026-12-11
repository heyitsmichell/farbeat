begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

select is((select count(*)::int from private.dictionary where lang = 'en'), 13388,
  'dictionary holds the 13388 ENABLE words of 3 to 5 letters (13422 from 0038 minus 34 removed by 0039)');
select is((select count(*)::int from public.ladder_puzzles where lang = 'en'), 387,
  'there are 387 daily puzzles');
select is(
  (select array[min(day), max(day)] from public.ladder_puzzles where lang = 'en'),
  array[date '2026-12-10', date '2027-12-31'],
  'puzzles run from 2026-12-10 to 2027-12-31'
);
select is(
  (select count(*)::int from public.ladder_puzzles where lang = 'en' and num <> day - date '2026-12-09'),
  0,
  'every day has a puzzle and num counts up from 1 with no gaps'
);
select is(
  (select count(*)::int from public.ladder_puzzles where lang = 'en'
     and (char_length(start_word) <> char_length(end_word)
          or char_length(start_word) not between 3 and 5
          or start_word = end_word
          or min_steps not between 3 and 6)),
  0,
  'start and goal have the same length (3 to 5), differ, and need 3 to 6 steps'
);
select is(
  (select count(*)::int from public.ladder_puzzles p where lang = 'en'
     and not (exists (select 1 from private.dictionary d where d.lang = 'en' and d.word = p.start_word)
          and exists (select 1 from private.dictionary d where d.lang = 'en' and d.word = p.end_word))),
  0,
  'every start and goal word is in the dictionary'
);
select is(
  (select count(*)::int from (select start_word, end_word from public.ladder_puzzles where lang = 'en'
     group by 1, 2 having count(*) > 1) x),
  0,
  'no start and goal pair repeats'
);
select is(
  (select count(*)::int from private.dictionary
     where lang = 'en' and word in ('abo', 'abos', 'anal', 'anus', 'arse', 'arses', 'bitch', 'boner', 'boob', 'boobs', 'booby', 'butt', 'butts', 'chink', 'cock', 'cocks', 'coon', 'coons', 'crap', 'cum', 'cums', 'cunt', 'cunts', 'dago', 'dagos', 'damn', 'damns', 'darky', 'dick', 'dicks', 'dicky', 'dildo', 'dyke', 'dyked', 'dykes', 'dykey', 'fag', 'faggy', 'fags', 'fart', 'farts', 'feces', 'fuck', 'fucks', 'gook', 'gooks', 'gyp', 'gyps', 'gypsy', 'hebe', 'hebes', 'hell', 'hells', 'homo', 'homos', 'honky', 'horny', 'hymen', 'jap', 'japs', 'jew', 'jewed', 'jews', 'jism', 'jisms', 'jizz', 'kike', 'kikes', 'kraut', 'lesbo', 'lez', 'lezzy', 'nazi', 'nazis', 'negro', 'nigga', 'nookie', 'orgy', 'penis', 'perv', 'pervs', 'piss', 'poof', 'poofs', 'poon', 'poons', 'porn', 'porno', 'porns', 'porny', 'prick', 'pube', 'pubes', 'pussy', 'queer', 'rape', 'raped', 'raper', 'rapes', 'scrot', 'semen', 'sex', 'sexed', 'sexes', 'sexy', 'shag', 'shags', 'shat', 'shit', 'shits', 'slut', 'sluts', 'smut', 'smuts', 'spaz', 'spic', 'spick', 'spics', 'spunk', 'squaw', 'tit', 'tits', 'titty', 'turd', 'turds', 'twat', 'twats', 'vulva', 'wank', 'wanks', 'whore', 'wog', 'wogs', 'wop', 'wops', 'yid', 'yids')),
  0,
  'no blocklisted word (build_ladder.py BLOCK, incl. the QA-P2-30 inflections removed by 0039) is accepted as a step'
);
select is(
  (select count(*)::int from private.dictionary where lang = 'en' and word !~ '^[a-z]{3,5}$'),
  0,
  'dictionary words are lower-case letters only'
);

-- Puzzle #1 (mule to dial) is solvable in exactly min_steps with dictionary words.
select is(
  (select start_word || '>' || end_word || ':' || min_steps from public.ladder_puzzles where lang = 'en' and num = 1),
  'mule>dial:4',
  'puzzle #1 is mule to dial in 4 steps'
);
select is(
  (with path(w, i) as (select * from unnest(array['mule', 'mile', 'mill', 'dill', 'dial']) with ordinality u(w, i))
   select bool_and(
     exists (select 1 from private.dictionary d where d.lang = 'en' and d.word = b.w)
     and (select count(*) from generate_series(1, char_length(a.w)) n
            where substr(a.w, n, 1) <> substr(b.w, n, 1)) = 1)
   from path a join path b on b.i = a.i + 1),
  true,
  'each step of the puzzle #1 solution changes one letter and is a dictionary word'
);

select * from finish();
rollback;
