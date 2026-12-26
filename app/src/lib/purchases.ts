import { Platform } from 'react-native';
import Purchases, { type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';
import { supabase } from './supabase';
import { mapPackages, planOfPackage, type PlanId, type PlanOffers } from './proLogic';
import { askStore } from './storeRetry';

import * as Updates from 'expo-updates';

/**
 * QA-O51: Test Store keys (test_*) are allowed in dev and in preview builds only.
 * The channel comes from eas.json and is built into the binary, so it survives OTA updates.
 * Anything other than exactly 'preview' (null, empty, 'production') is strict.
 */
export function testStoreKeyAllowed(isDev: boolean, channel: string | null | undefined): boolean {
  return isDev || channel === 'preview';
}

export { shouldShowPaywall, isCouplePremium } from './paywallState';
export type { CoupleBilling, PaywallState } from './paywallState';

export const ENTITLEMENT_ID = 'couple_pro';
export const PRODUCTS = { monthly: 'couple_pro_monthly', annual: 'couple_pro_annual', lifetime: 'couple_pro_lifetime', gift: 'couple_pro_gift_year' } as const;

let configured = false;

/** Configure once at startup with platform keys from env (public SDK keys, not secrets). */
export function configurePurchases() {
  if (configured) return;
  const apiKey = Platform.select({
    ios: process.env.EXPO_PUBLIC_RC_IOS_KEY,
    android: process.env.EXPO_PUBLIC_RC_ANDROID_KEY,
  });
  if (!apiKey) {
    console.warn('[purchases] RevenueCat key missing for this platform; purchases disabled');
    return;
  }
  if (apiKey.startsWith('test_') && !testStoreKeyAllowed(__DEV__, Updates.channel)) {
    console.error('[purchases] refusing to configure RevenueCat with a Test Store key (test_*) outside dev and preview builds; purchases unavailable');
    return;
  }
  Purchases.configure({ apiKey });
  configured = true;
}

/** After sign-in: app_user_id = auth.uid() (doc 02 §5.1). */
export async function identifyPurchaser(userId: string) {
  if (!configured) return null;
  const { customerInfo } = await Purchases.logIn(userId);
  return customerInfo;
}

export async function logOutPurchaser() {
  if (!configured) return;
  try {
    // logOut on an anonymous user makes RevenueCat log a dev error toast (QA-D18).
    if (await Purchases.isAnonymous()) return;
    await Purchases.logOut();
  } catch { /* ignore */ }
}

export const hasLocalEntitlement = (info: CustomerInfo | null | undefined) =>
  !!info?.entitlements.active[ENTITLEMENT_ID];

/** Ask the server to re-run reconciliation for me (contract: refresh_my_entitlement_request). */
export async function requestEntitlementRefresh() {
  const { error } = await supabase.rpc('refresh_my_entitlement_request');
  if (error) console.warn('[purchases] refresh request failed', error.message);
}

export const purchasesConfigured = () => configured;
/** Shown when keys are missing (dev builds). Never crash on a purchase button. */
export const PURCHASES_UNAVAILABLE = "Purchases aren’t set up in this build yet.";
export class PurchasesUnavailableError extends Error { constructor() { super(PURCHASES_UNAVAILABLE); } }
export const isUserCancel = (e: unknown) => !!(e as { userCancelled?: boolean } | null)?.userCancelled;

export type LoadedOfferings = { offers: PlanOffers; packages: Partial<Record<PlanId, PurchasesPackage>>; configured: boolean };

/** Google leaves the trial out for people who used it; Apple still lists it, so ask. Not sure means no trial is promised. */
async function iosTrialAllowed(productId: string): Promise<boolean> {
  try {
    const r = await Purchases.checkTrialOrIntroductoryPriceEligibility([productId]);
    return r[productId]?.status === Purchases.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
  } catch { return false; }
}

/** RevenueCat default offering mapped to annual/monthly/lifetime. Rejects when not configured or the store gives no price. */
export async function loadOfferings(): Promise<LoadedOfferings> {
  try {
    return await askStore(configured, async () => {
      const packages: Partial<Record<PlanId, PurchasesPackage>> = {};
      let trialAllowed = true;
      const o = await Purchases.getOfferings();
      for (const p of o.current?.availablePackages ?? []) { const plan = planOfPackage(p); if (plan && !packages[plan] && p.product.priceString) packages[plan] = p; }
      if (Platform.OS === 'ios' && packages.annual) trialAllowed = await iosTrialAllowed(packages.annual.product.identifier);
      const offers = mapPackages(Object.values(packages) as PurchasesPackage[], trialAllowed);
      return Object.keys(offers).length ? { offers, packages, configured } : null;
    });
  } catch (e) {
    if (configured) console.warn('[purchases] offerings failed', e);
    throw e;
  }
}

/** Store price string for the gift product. Rejects when not configured or the store gives no price. */
export async function loadGiftPrice(): Promise<string> {
  return askStore(configured, async () => {
    const [p] = await Purchases.getProducts([PRODUCTS.gift], Purchases.PURCHASE_TYPE.INAPP);
    return p?.priceString;
  });
}

/** Identify the user, purchasePackage, then ask the server to refresh. Throws PurchasesUnavailableError without keys; callers ignore isUserCancel. */
export async function purchasePlan(plan: PlanId, loaded: LoadedOfferings, userId: string | undefined): Promise<CustomerInfo> {
  const pkg = loaded.packages[plan];
  if (!configured || !pkg) throw new PurchasesUnavailableError();
  if (userId) await identifyPurchaser(userId);
  const r = await Purchases.purchasePackage(pkg);
  await requestEntitlementRefresh();
  return r.customerInfo;
}

/** Gift year: a non-renewing product bought by the giver after create_gift_intent. */
export async function purchaseGiftYear(userId: string | undefined): Promise<CustomerInfo> {
  if (!configured) throw new PurchasesUnavailableError();
  const [product] = await Purchases.getProducts([PRODUCTS.gift], Purchases.PURCHASE_TYPE.INAPP);
  if (!product) throw new PurchasesUnavailableError();
  if (userId) await identifyPurchaser(userId);
  const r = await Purchases.purchaseStoreProduct(product);
  await requestEntitlementRefresh();
  return r.customerInfo;
}

export type RestoreOutcome = 'found' | 'none' | 'error';

/** Restore from the store. found = Pro entitlement active afterwards; none = restored fine, nothing to restore; error = unavailable, network or store trouble. Never throws. */
export async function restorePurchases(userId: string | undefined): Promise<RestoreOutcome> {
  if (!configured) return 'error'; // callers show PURCHASES_UNAVAILABLE when !purchasesConfigured()
  try {
    if (userId) await identifyPurchaser(userId).catch(() => {});
    const info = await Purchases.restorePurchases();
    await requestEntitlementRefresh().catch(() => {});
    return hasLocalEntitlement(info) ? 'found' : 'none';
  } catch (e) {
    console.warn('[purchases] restore failed', e);
    return 'error';
  }
}

/** Which of my plans is active locally (payer's device only), for the Manage screen. */
export async function localPlan(): Promise<PlanId | null> {
  if (!configured) return null;
  try {
    const e = (await Purchases.getCustomerInfo()).entitlements.active[ENTITLEMENT_ID];
    return e ? planOfPackage({ product: { identifier: e.productIdentifier, priceString: '' } }) : null;
  } catch { return null; }
}

export const STORE_SUBSCRIPTIONS_URL = Platform.select({
  ios: 'https://apps.apple.com/account/subscriptions',
  default: 'https://play.google.com/store/account/subscriptions?package=app.farbeat',
});
