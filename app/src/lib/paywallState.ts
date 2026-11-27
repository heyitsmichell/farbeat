// Pure paywall decision logic (doc 02 §5.1, ADR-003). No native imports so it is unit-testable.

export type CoupleBilling = {
  is_premium: boolean;
  subscribed_by_user_id: string | null;
  subscription_expires_at: string | null; // ISO
};

export type PaywallState =
  | { kind: 'purchase'; showPurchaseButtons: true }
  | { kind: 'unlocked_by_partner'; showPurchaseButtons: false; label: string }
  | { kind: 'manage'; showPurchaseButtons: false; label: string }
  | { kind: 'activating'; showPurchaseButtons: false; label: string; shouldRefreshEntitlement: true };

export type PaywallInput = {
  /** My local RevenueCat customerInfo has an active `couple_pro` entitlement. Never trusted alone for gating. */
  myLocalEntitlementActive?: boolean;
  partnerDisplayName?: string | null;
  now?: Date;
};

export function isCouplePremium(couple: CoupleBilling | null | undefined, now: Date = new Date()): boolean {
  if (!couple?.is_premium) return false;
  if (!couple.subscription_expires_at) return true;
  return new Date(couple.subscription_expires_at).getTime() > now.getTime();
}

export function shouldShowPaywall(
  couple: CoupleBilling | null | undefined,
  myUserId: string,
  input: PaywallInput = {},
): PaywallState {
  const now = input.now ?? new Date();
  if (isCouplePremium(couple, now)) {
    if (couple!.subscribed_by_user_id === myUserId) {
      return { kind: 'manage', showPurchaseButtons: false, label: 'Manage subscription' };
    }
    const name = input.partnerDisplayName?.trim() || 'your person';
    return { kind: 'unlocked_by_partner', showPurchaseButtons: false, label: `Included by ${name}` };
  }
  if (input.myLocalEntitlementActive) {
    // Webhook lag of 5-60 s: show Activating... and trigger the refresh path.
    return { kind: 'activating', showPurchaseButtons: false, label: 'Activating…', shouldRefreshEntitlement: true };
  }
  return { kind: 'purchase', showPurchaseButtons: true };
}
