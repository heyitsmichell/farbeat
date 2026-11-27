-- Realtime Presence on the private couple channel (ADR-008, ADR-021).
-- 0002 only allowed `broadcast` reads on realtime.messages, so Presence (hold hands, both-online glow,
-- watch countdown gating, fall asleep together) was silently rejected on private channels.
-- Couple members may now read broadcast + presence and write presence on their own couple topic only.

drop policy if exists "couple members receive broadcasts" on realtime.messages;

create policy "couple members receive broadcast and presence"
  on realtime.messages for select to authenticated
  using (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) = 'couple:' || (select private.get_my_couple_id())::text
  );

create policy "couple members track presence"
  on realtime.messages for insert to authenticated
  with check (
    extension = 'presence'
    and (select realtime.topic()) = 'couple:' || (select private.get_my_couple_id())::text
  );
