insert into public.daily_prompts (body, category) values
  ('What small thing did I do recently that made your day easier?', 'gratitude'),
  ('Describe a place you want us to see together for the first time.', 'dreams'),
  ('What is a song that reminds you of us, and why?', 'memories'),
  ('What was the best part of your day today, in three words?', 'daily'),
  ('If we had a free Saturday together tomorrow, how would you spend it?', 'dreams'),
  ('What is something you are proud of this week that nobody knows about?', 'daily'),
  ('Which of our inside jokes still makes you laugh the most?', 'memories'),
  ('What is one thing you would like us to try doing together next month?', 'dreams');

insert into public.date_cards (title, description, mode, budget, energy) values
  ('Cook the same recipe on video', 'Pick a dish, cook it at the same time, and eat together on a call.', 'apart', 1, 'med'),
  ('Watch a film in sync', 'Start the same movie at the same second and keep the call open.', 'apart', 0, 'low'),
  ('Write each other a postcard', 'Send a handwritten note with a small drawing of where you are.', 'apart', 1, 'low'),
  ('Sunrise walk', 'Wake early and walk somewhere you have never been.', 'together', 0, 'med'),
  ('Picnic with a twist', 'Each person packs three surprise snacks for the other.', 'together', 1, 'low'),
  ('Day trip by train', 'Choose a random station and spend the day there.', 'together', 2, 'high'),
  ('Dance in the living room', 'Pick five songs and do not stop until they end.', 'together', 0, 'high'),
  ('Fancy dinner night', 'Dress up and book somewhere you have been saving for.', 'together', 3, 'med');

with d as (
  insert into public.call_decks (title, description, is_spicy) values
    ('Get to know the deeper you', 'Slow, curious questions for a quiet call.', false),
    ('After dark', 'Flirty questions for when the day is done.', true)
  returning id, title)
insert into public.call_cards (deck_id, body, position)
select d.id, q.body, q.pos from d join (values
  ('Get to know the deeper you', 'What is a fear you have gotten braver about?', 1),
  ('Get to know the deeper you', 'What did you want to be when you were ten?', 2),
  ('Get to know the deeper you', 'What is a memory of us you replay when we are apart?', 3),
  ('After dark', 'What is a moment you wish I could have teleported to you?', 1),
  ('After dark', 'Describe our perfect first hour together after a long separation.', 2),
  ('After dark', 'What is something I do that you secretly find irresistible?', 3)
) as q(deck, body, pos) on q.deck = d.title;
