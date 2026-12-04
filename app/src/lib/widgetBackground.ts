// Android background widget refresh (QA-E03). Silent data-only pushes run a headless task that refreshes the doodle widget.
// Needs the optional `expo-task-manager` package; without it every export is a safe no-op.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { setDoodleWidget, setSongWidget } from '../../modules/couple-widget-actions';
import { latestDoodleForMe } from './togetherApi';
import { songForWidgetNow } from './songsApi';
import { songWidgetData } from './songs';

export const WIDGET_BG_TASK = 'farbeat-widget-background-refresh';
const REFRESH_KINDS = ['doodle', 'vibe', 'song'];

/** True for push kinds that should refresh widgets in the background. */
export function shouldRefreshWidgets(kind: unknown): boolean {
  return typeof kind === 'string' && REFRESH_KINDS.includes(kind);
}

/** Extracts the push `kind` from the background task payload (data-only pushes nest it differently per platform). */
export function kindFromTaskData(data: any): string | undefined {
  const d = data?.notification?.data ?? data?.data ?? data;
  let body = d?.body ?? d;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  return typeof body?.kind === 'string' ? body.kind : typeof d?.kind === 'string' ? d.kind : undefined;
}

let TaskManager: any = null;
try { TaskManager = require('expo-task-manager'); } catch { TaskManager = null; }

async function run(kind: string | undefined) {
  if (!shouldRefreshWidgets(kind)) return;
  if (kind === 'song') {
    // A song push while asleep arrives silent (notify_user). Sender name: native keeps the partner name from credentials.
    const s = await songForWidgetNow();
    if (s !== undefined) setSongWidget(songWidgetData(s, ''));
    return;
  }
  const dd = await latestDoodleForMe();
  if (dd) setDoodleWidget(dd.kind === 'svg' && dd.svg ? JSON.stringify(dd.svg) : '', dd.caption ?? '', '', new Date(dd.created_at).getTime());
}

// defineTask must run at module load (top level) so the headless JS context finds it.
if (Platform.OS === 'android' && TaskManager?.defineTask) {
  TaskManager.defineTask(WIDGET_BG_TASK, async ({ data, error }: any) => {
    if (error) return;
    try { await run(kindFromTaskData(data)); } catch (e) { console.warn('[widget-bg]', e); }
  });
}

export async function registerWidgetBackgroundTask(): Promise<boolean> {
  if (Platform.OS !== 'android' || !TaskManager?.defineTask) return false;
  try { await Notifications.registerTaskAsync(WIDGET_BG_TASK); return true; } catch (e) { console.warn('[widget-bg] register', e); return false; }
}
