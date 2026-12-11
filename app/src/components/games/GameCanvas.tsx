import { useCallback, useMemo, useRef, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Path, Rect } from 'react-native-svg';
import { Body, PressableScale } from '../../ui';
import { DOODLE_COLORS, DOODLE_HEX, DOODLE_LABEL, DOODLE_WIDTHS, MAX_POINTS, MAX_STROKES, decimate, finishStroke, normalizePoint, type DoodleColor, type Pt } from '../../lib/stepD';
import { pointWithElapsedTime } from '../../lib/drawGuess';
import type { GameStroke } from './DrawGuessGame';
import { useT } from '../../i18n';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

type Tool = 'pen' | 'eraser';
type TimedPoint = [number, number, number];
type Point = Pt;

export type GameCanvasController = {
  strokes: GameStroke[];
  live: TimedPoint[];
  tool: Tool;
  color: DoodleColor;
  width: number;
  atLimit: boolean;
  setTool: (tool: Tool) => void;
  setColor: (color: DoodleColor) => void;
  setWidth: (width: number) => void;
  undo: () => void;
  clear: () => void;
  begin: (x: number, y: number, size: number) => void;
  move: (x: number, y: number, size: number) => void;
  end: () => void;
};

function pointDistance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function useGameCanvasController(): GameCanvasController {
  const [strokes, setStrokes] = useState<GameStroke[]>([]);
  const [live, setLive] = useState<TimedPoint[]>([]);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<DoodleColor>('rose');
  const [width, setWidth] = useState<number>(DOODLE_WIDTHS[1]);
  const [atLimit, setAtLimit] = useState(false);
  const liveRef = useRef<TimedPoint[]>([]);
  const startedAtRef = useRef<number | null>(null);

  const begin = useCallback((x: number, y: number, size: number) => {
    if (tool === 'eraser') {
      const point = normalizePoint(x, y, size, size) as Point;
      setStrokes((all) => all.filter((stroke) =>
        !stroke.points.some((p) => pointDistance([p[0], p[1]], point) <= (stroke.width / 320) * 1.5),
      ));
      return;
    }
    const startedAt = startedAtRef.current ?? Date.now();
    startedAtRef.current = startedAt;
    const point = normalizePoint(x, y, size, size) as Point;
    const next = [pointWithElapsedTime(point, startedAt, Date.now())];
    liveRef.current = next;
    setLive(next);
  }, [tool]);

  const move = useCallback((x: number, y: number, size: number) => {
    if (tool === 'eraser') {
      const point = normalizePoint(x, y, size, size) as Point;
      setStrokes((all) => all.filter((stroke) =>
        !stroke.points.some((p) => pointDistance([p[0], p[1]], point) <= (stroke.width / 320) * 1.5),
      ));
      return;
    }
    if (!liveRef.current.length) return;
    if (liveRef.current.length >= MAX_POINTS) {
      setAtLimit(true);
      return;
    }
    const point = normalizePoint(x, y, size, size) as Point;
    const next = [...liveRef.current, pointWithElapsedTime(point, startedAtRef.current ?? Date.now(), Date.now())];
    liveRef.current = next;
    setLive(next);
  }, [tool]);

  const end = useCallback(() => {
    const raw = liveRef.current;
    if (tool === 'pen' && raw.length) {
      if (strokes.length >= MAX_STROKES) {
        setAtLimit(true);
      } else {
        const compact = decimate(raw.map(([x, y]) => [x, y] as Point));
        const base = finishStroke(color, width, compact);
        if (base) {
          let cursor = 0;
          const points = compact.map(([x, y]) => {
            let found = raw.findIndex((point, index) => index >= cursor && point[0] === x && point[1] === y);
            if (found < 0) found = Math.min(cursor, raw.length - 1);
            cursor = found + 1;
            return [x, y, raw[found][2]] as TimedPoint;
          });
          setStrokes((all) => all.length >= MAX_STROKES ? all : [...all, { ...base, points }]);
        }
      }
    }
    liveRef.current = [];
    setLive([]);
  }, [color, strokes.length, tool, width]);

  const undo = useCallback(() => {
    setStrokes((all) => all.slice(0, -1));
    setAtLimit(false);
  }, []);

  const clear = useCallback(() => {
    setStrokes([]);
    liveRef.current = [];
    setLive([]);
    startedAtRef.current = null;
    setAtLimit(false);
  }, []);

  return { strokes, live, tool, color, width, atLimit, setTool, setColor, setWidth, undo, clear, begin, move, end };
}

function pathFor(stroke: GameStroke, size: number): string {
  const points = stroke.points.map(([x, y]) => [x * size, y * size] as const);
  if (!points.length) return '';
  return `M ${points[0][0]} ${points[0][1]}${points.slice(1).map(([x, y]) => ` L ${x} ${y}`).join('')}${points.length === 1 ? ' l 0.1 0' : ''}`;
}

export function GameCanvas({ controller, wide = false }: { controller: GameCanvasController; wide?: boolean }) {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const t = useT();
  const size = Math.max(200, Math.min(wide ? width / 2 - spacing.xl * 2 : width - spacing.xl * 2, height * 0.58, 560));
  const shown = controller.live.length
    ? [...controller.strokes, { color: controller.color, width: controller.width, points: controller.live }]
    : controller.strokes;
  const { begin, move, end } = controller;

  const pan = useMemo(() => Gesture.Pan().runOnJS(true).minDistance(0)
    .onBegin((event) => begin(event.x, event.y, size))
    .onUpdate((event) => move(event.x, event.y, size))
    .onFinalize(() => end()), [begin, move, end, size]);

  return (
    <View style={{ alignSelf: 'center', padding: 4, borderRadius: radii.card, backgroundColor: c.surface, borderWidth: 2, borderColor: c.border }}>
      <GestureDetector gesture={pan}>
        <View accessible accessibilityLabel={t('drawGuess.canvasA11y')} accessibilityHint={t('drawGuess.canvasHint')} style={{ width: size, height: size, borderRadius: radii.sm, overflow: 'hidden', backgroundColor: c.surface }}>
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <Rect x={0} y={0} width={size} height={size} fill={c.surface} />
            {shown.map((stroke, index) => (
              <Path key={index} d={pathFor(stroke, size)} stroke={DOODLE_HEX[stroke.color]} strokeWidth={(stroke.width * size) / 320} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            ))}
          </Svg>
        </View>
      </GestureDetector>
      {controller.atLimit ? <Body muted style={{ marginTop: spacing.xs }}>{t('drawGuess.canvasFull')}</Body> : null}
    </View>
  );
}

export function GameCanvasTools({ controller }: { controller: GameCanvasController }) {
  const { c } = useTheme();
  const t = useT();
  const widthOptions = [
    { value: DOODLE_WIDTHS[0], key: 'drawGuess.widthSmall' },
    { value: DOODLE_WIDTHS[1], key: 'drawGuess.widthMedium' },
    { value: DOODLE_WIDTHS[2], key: 'drawGuess.widthLarge' },
  ] as const;
  const toolOptions: { value: Tool; label: string }[] = [
    { value: 'pen', label: t('drawGuess.pen') },
    { value: 'eraser', label: t('drawGuess.eraser') },
  ];
  const chip = (label: string, selected: boolean, onPress: () => void, accessibilityRole: 'button' | 'radio' = 'radio', accessibilityLabel = label) => (
    <PressableScale
      key={label}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      accessibilityState={accessibilityRole === 'radio' ? { selected } : undefined}
      style={{ minHeight: 44, minWidth: 48, paddingHorizontal: spacing.md, borderRadius: radii.chip, justifyContent: 'center', alignItems: 'center', backgroundColor: selected ? c.glow : c.surface, borderWidth: 1, borderColor: selected ? c.primary : c.border }}
    >
      <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: selected ? c.link : c.text }}>{label}</Text>
    </PressableScale>
  );

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {toolOptions.map((option) => chip(option.label, controller.tool === option.value, () => controller.setTool(option.value)))}
        {chip(t('drawGuess.undo'), false, controller.undo, 'button')}
        {chip(t('drawGuess.clear'), false, controller.clear, 'button')}
      </View>
      <Body muted>{t('drawGuess.colorLabel')}</Body>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {DOODLE_COLORS.map((value) => (
          <PressableScale
            key={value}
            onPress={() => controller.setColor(value)}
            accessibilityLabel={t('drawGuess.colorA11y', { color: DOODLE_LABEL[value] })}
            accessibilityRole="radio"
            accessibilityState={{ selected: controller.color === value }}
            style={{ width: 44, height: 44, borderRadius: radii.pill, backgroundColor: DOODLE_HEX[value], borderWidth: controller.color === value ? 3 : 1, borderColor: controller.color === value ? c.primary : c.border }}
          >{null}</PressableScale>
        ))}
      </View>
      <Body muted>{t('drawGuess.widthLabel')}</Body>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {widthOptions.map(({ value, key }) => chip(
          t(key),
          controller.width === value,
          () => controller.setWidth(value),
        ))}
      </View>
    </View>
  );
}
