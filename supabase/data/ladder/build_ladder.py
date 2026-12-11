"""Build the Daily ladder data migration (dictionary + daily puzzles).

Usage (run from anywhere; the word lists are downloaded separately):
    python -I build_ladder.py <enable1.txt> <scowl final dir> <out.sql>

Sources
- ENABLE (enable1.txt, public domain): every 3- to 5-letter word, used to check ladder steps.
- SCOWL 2020.12.07 (english-words / american-words at sizes 10, 20, 35): common words,
  used for puzzle start and goal words and for the "fair path" check. See NOTICE-SCOWL.txt.

Puzzle rules
- Mostly 4-letter ladders; 3-letter on Mondays, 5-letter on Saturdays.
- min_steps is the shortest path over the whole dictionary (what the server accepts).
- A puzzle is kept only if a shortest path also exists using common words alone,
  so nobody needs an obscure word to match min_steps.
- Difficulty ramps through the week (3 to 6 steps).
- No start/goal pair repeats, and no start or goal word is reused within 60 days.
- Offensive words are removed from the dictionary; PUZZLE_SKIP words are never a start or goal.
"""
import collections
import datetime as dt
import random
import sys
from pathlib import Path

FIRST_DAY = dt.date(2026, 12, 10)  # covers every time zone on launch day
LAST_DAY = dt.date(2027, 12, 31)
SEED = 20261211

# Words never accepted as steps or used in puzzles (slurs, sexual and vulgar terms).
BLOCK = set("""
anal anus arse arses bitch boner boob boobs butt butts cock cocks coon coons crap cum cums
cunt cunts dago dagos damn dick dicks dildo dyke dykes fag fags faggy fart farts feces fuck
gook gooks hell homo homos honky horny hymen jap japs jew jewed jism jizz kike kikes kraut
lesbo nazi negro nigga nookie orgy penis perv pervs piss poof poofs poon porn porno prick
pube pubes pussy queer rape raped raper rapes scrot semen sex sexed sexes sexy shag shit shits
slut sluts smut spic spics spunk tit tits titty turd turds twat twats vulva wank wanks whore
wog wogs
abo abos booby chink damns darky dicky dyked dykey fucks gyp gyps gypsy hebe hebes hells jews jisms lez lezzy nazis poons porns porny shags shat smuts spaz spick squaw wop wops yid yids
""".split())

# Fine as steps, but not as a couple's daily start or goal word: violent, morbid,
# crude, or an odd form most people would not recognise.
PUZZLE_SKIP = set("""
aids ares bomb buts calk dead died dies dins dope dopes gall geld gilts gore gun guns hes
kill lewd leper maim nude noes penal sics slain thug wees wist wive
""".split())

STEPS_BY_WEEKDAY = {0: 3, 1: 3, 2: 4, 3: 4, 4: 5, 5: 5, 6: 6}  # Mon..Sun
LENGTH_BY_WEEKDAY = {0: 3, 5: 5}  # everything else is 4 letters


def load_enable(path):
    words = set()
    for line in Path(path).read_text(encoding='ascii', errors='ignore').splitlines():
        w = line.strip().lower()
        if 3 <= len(w) <= 5 and w.isalpha() and w.isascii():
            words.add(w)
    return words - BLOCK


def load_common(final_dir, enable):
    common = set()
    for name in ('english', 'american'):
        for size in (10, 20, 35):
            p = Path(final_dir) / f'{name}-words.{size}'
            for line in p.read_text(encoding='latin-1').splitlines():
                w = line.strip()
                # lower-case only: capitalised entries are names and places
                if w and w == w.lower() and w.isalpha() and w.isascii():
                    common.add(w)
    return (common & enable) - BLOCK


def neighbours_index(words):
    buckets = collections.defaultdict(list)
    for w in words:
        for i in range(len(w)):
            buckets[w[:i] + '_' + w[i + 1:]].append(w)
    graph = {w: set() for w in words}
    for group in buckets.values():
        for a in group:
            graph[a].update(x for x in group if x != a)
    return graph


def bfs(graph, start):
    dist = {start: 0}
    q = collections.deque([start])
    while q:
        w = q.popleft()
        for n in graph[w]:
            if n not in dist:
                dist[n] = dist[w] + 1
                q.append(n)
    return dist


def main(enable_path, final_dir, out_path):
    rng = random.Random(SEED)
    enable = load_enable(enable_path)
    common = load_common(final_dir, enable)
    graphs, cgraphs, starts = {}, {}, {}
    for n in (3, 4, 5):
        words = {w for w in enable if len(w) == n}
        cwords = {w for w in common if len(w) == n}
        graphs[n] = neighbours_index(words)
        cgraphs[n] = neighbours_index(cwords)
        starts[n] = sorted(w for w in cwords if cgraphs[n][w] and w not in PUZZLE_SKIP)

    puzzles, used_pairs, last_used = [], set(), {}
    day, num = FIRST_DAY, 1
    while day <= LAST_DAY:
        n = LENGTH_BY_WEEKDAY.get(day.weekday(), 4)
        want = STEPS_BY_WEEKDAY[day.weekday()]
        if n == 3:
            want = min(want, 4)
        found = None
        for _ in range(4000):
            s = rng.choice(starts[n])
            if day.toordinal() - last_used.get(s, -999) < 60:
                continue
            full = bfs(graphs[n], s)
            fair = bfs(cgraphs[n], s)
            options = [e for e, d in fair.items()
                       if d == want and full.get(e) == want and e not in PUZZLE_SKIP
                       and (s, e) not in used_pairs
                       and day.toordinal() - last_used.get(e, -999) >= 60]
            if options:
                found = (s, rng.choice(sorted(options)))
                break
        if not found:
            raise SystemExit(f'no puzzle for {day} (len {n}, steps {want})')
        s, e = found
        used_pairs.add((s, e))
        last_used[s] = last_used[e] = day.toordinal()
        puzzles.append((day.isoformat(), num, s, e, want))
        day += dt.timedelta(days=1)
        num += 1

    dict_words = sorted(enable)
    lines = [
        '-- 0038: Daily ladder data. Generated by supabase/data/ladder/build_ladder.py; do not edit by hand.',
        '-- Dictionary: ENABLE word list (public domain), 3 to 5 letters, offensive words removed.',
        '-- Puzzle start and goal words: SCOWL 2020.12.07 sizes 10-35, Copyright 2000-2018 Kevin Atkinson;',
        '-- the full notice is in supabase/data/ladder/NOTICE-SCOWL.txt and must appear on the licences page.',
        f'-- {len(dict_words)} dictionary words; {len(puzzles)} puzzles from {FIRST_DAY} to {LAST_DAY}.',
        '',
        "delete from private.dictionary where lang = 'en';",
    ]
    for i in range(0, len(dict_words), 500):
        chunk = dict_words[i:i + 500]
        lines.append('insert into private.dictionary (lang, word) values')
        lines.append(',\n'.join(f"('en','{w}')" for w in chunk) + ';')
    lines.append('')
    lines.append('insert into public.ladder_puzzles (lang, day, num, start_word, end_word, min_steps) values')
    lines.append(',\n'.join(f"('en','{d}',{k},'{s}','{e}',{m})" for d, k, s, e, m in puzzles))
    lines.append('on conflict (lang, day) do update set num = excluded.num, start_word = excluded.start_word,')
    lines.append('  end_word = excluded.end_word, min_steps = excluded.min_steps;')
    Path(out_path).write_text('\n'.join(lines) + '\n', encoding='utf-8', newline='\n')
    by_len = collections.Counter(len(s) for _, _, s, _, _ in puzzles)
    print(f'dictionary={len(dict_words)} common={len(common)} puzzles={len(puzzles)} by_len={dict(by_len)}')
    for p in puzzles[:8]:
        print(p)


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
