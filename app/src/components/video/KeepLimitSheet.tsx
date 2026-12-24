// A free couple keeps a fourth video. The free way out comes first. Figma 204:2043.
import { useRef } from 'react';
import { useRouter } from 'expo-router';
import { useT } from '../../i18n';
import type { VideoRow } from '../../lib/videoLogic';
import { Body, Button } from '../../ui';
import { Sheet } from '../visit/Sheet';

export function KeepLimitSheet({ video, canSave, onClose, onSave }: { video: VideoRow | null; canSave: boolean; onClose: () => void; onSave: (v: VideoRow) => void }) {
  const t = useT();
  const router = useRouter();
  // Pages may only change once the sheet has slid away (QA-P1-179).
  const next = useRef<(() => void) | null>(null);
  const then = (f: () => void) => { next.current = f; onClose(); };
  return (
    <Sheet visible={!!video} title={t('video.keepLimit.title')} onClose={onClose} onClosed={() => { const f = next.current; next.current = null; f?.(); }}>
      <Body style={{ textAlign: 'center' }}>{canSave ? t('video.keepLimit.body') : t('video.keepLimit.bodyNoSave')}</Body>
      {canSave ? <Button title={t('video.play.save')} onPress={() => { const v = video; if (v) then(() => onSave(v)); }} /> : null}
      <Button title={t('video.limit.pro')} variant={canSave ? 'ghost' : 'primary'} onPress={() => then(() => router.push('/paywall' as never))} />
      {canSave ? null : <Button title={t('video.notNow')} variant="ghost" onPress={onClose} />}
    </Sheet>
  );
}
