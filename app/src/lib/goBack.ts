// Close or Back on a page that a widget, notification or link can open with nothing behind it.
import { router } from 'expo-router';

/** Go back, or to Today when this page is the first one. `router.back()` alone does nothing there. */
export function goBack(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
