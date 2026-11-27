// Renders doodle strokes (normalized 0..1) as SVG paths in a square box. Stroke width is in units of a 320 px reference canvas.
import Svg, { Path } from 'react-native-svg';
import { DOODLE_HEX, strokePath, type Stroke } from '../lib/stepD';

export const DOODLE_REF = 320;

export function DoodleView({ strokes, size }: { strokes: Stroke[]; size: number }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {strokes.map((s, i) => (
        <Path key={i} d={strokePath(s, size) + (s.points.length === 1 ? ' l0.1 0' : '')} stroke={DOODLE_HEX[s.color]} strokeWidth={(s.width * size) / DOODLE_REF} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </Svg>
  );
}
