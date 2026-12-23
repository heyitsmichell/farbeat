-- P2-121: the partner's open app was not told when a Free couple unpaired (no couple field it watched changed).
-- Re-creates only private.trg_couple_broadcast (live = 20261126000003_rpc.sql). create or replace keeps grants and trigger.
create or replace function private.trg_couple_broadcast()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_premium is distinct from old.is_premium
     or new.subscribed_by_user_id is distinct from old.subscribed_by_user_id
     or new.subscription_expires_at is distinct from old.subscription_expires_at then
    perform private.broadcast(new.id, 'entitlement_changed', jsonb_build_object(
      'is_premium', new.is_premium, 'subscribed_by_user_id', new.subscribed_by_user_id,
      'subscription_expires_at', new.subscription_expires_at));
  end if;
  if new.status = 'archived' and old.status is distinct from new.status then
    perform private.broadcast(new.id, 'couple_updated', jsonb_build_object('status', new.status));
  elsif new.next_visit_at is distinct from old.next_visit_at or new.reunion_title is distinct from old.reunion_title then
    perform private.broadcast(new.id, 'couple_updated', jsonb_build_object(
      'next_visit_at', new.next_visit_at, 'reunion_title', new.reunion_title));
  end if;
  return new;
end $$;
