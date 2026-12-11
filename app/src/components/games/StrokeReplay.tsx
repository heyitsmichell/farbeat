import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, View, useWindowDimensions } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { DOODLE_HEX } from '../../lib/stepD';
import { strokeReplaySchedule } from '../../lib/strokeReplay';
import type { GameStroke } from './DrawGuessGame';
import { radii, spacing } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

function pathFor(stroke: GameStroke, size: number): string {
  const points = stroke.points.map(([x, y]) => [x * size, y * size] as const);
  if (!points.length) return '';
  return `M ${points[0][0]} ${points[0][1]}${points.slice(1).map(([x, y]) => ` L ${x} ${y}`).join('')}${points.length === 1 ? ' l 0.1 0' : ''}`;
}

export function StrokeReplay({ strokes, replayKey = 0, wide = false, label }: { strokes: GameStroke[]; replayKey?: number; wide?: boolean; label: string }) {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const size = Math.max(200, Math.min(wide ? width / 2 - spacing.xl * 2 : width - spacing.xl * 2, height * 0.58, 560));
  const frames = useMemo(() => strokeReplaySchedule(strokes), [strokes]);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [visibleFrame, setVisibleFrame] = useState<{ strokeIndex: number; pointCount: number } | null>(null);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!frames.length) {
      setVisibleFrame(null);
      return;
    }
    if (reduceMotion) {
      const last = frames[frames.length - 1];
      setVisibleFrame(last);
      return;
    }

    let index = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    setVisibleFrame(null);
    const showNext = () => {
      if (stopped || index >= frames.length) return;
      const frame = frames[index];
      setVisibleFrame(frame);
      index += 1;
      if (index < frames.length) {
        timer = setTimeout(showNext, Math.max(0, frames[index].atMs - frame.atMs));
      }
    };
    showNext();
    return () => {
      stopped = true;
      if (timer != null) clearTimeout(timer);
    };
  }, [frames, reduceMotion, replayKey]);

  const visibleStrokes = visibleFrame
    ? strokes.slice(0, visibleFrame.strokeIndex + 1).map((stroke, index) =>
      index === visibleFrame.strokeIndex ? { ...stroke, points: stroke.points.slice(0, visibleFrame.pointCount) } : stroke,
    )
    : [];

  return (
    <View accessible accessibilityLabel={label} style={{ alignSelf: 'center', padding: 4, borderRadius: radii.card, backgroundColor: c.surface, borderWidth: 2, borderColor: c.border }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Rect x={0} y={0} width={size} height={size} fill={c.surface} />
        {visibleStrokes.map((stroke, index) => (
          <Path key={index} d={pathFor(stroke, size)} stroke={DOODLE_HEX[stroke.color]} strokeWidth={(stroke.width * size) / 320} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ))}
      </Svg>
    </View>
  );
}
