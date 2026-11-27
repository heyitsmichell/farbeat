// Cargo paper items: small hand-inked SVGs (same wobbly-stroke feel as icons.tsx) with flat paper-pastel fills.
// Fills are fixed (like Mochi bodies); the ink is the theme-independent dark brown so each item reads as a paper object on any surface.
import Svg, { Circle, Path } from 'react-native-svg';
import { isCargoKind, type CargoKind } from '../lib/moments4b';

const INK = '#3B2A2F';
const P = { blush: '#F9D3DA', butter: '#FFE7A8', lavender: '#DCCBFF', sky: '#CFE6FF', mint: '#CDEBDB', cream: '#FFF7F1', rose: '#F4A9BB' };

type Stroke = { d: string; fill?: string };
const ART: Record<CargoKind, Stroke[]> = {
  paper_star: [{ d: 'M12 2.8 L14.6 8.6 L20.9 9.2 L16.2 13.4 L17.6 19.7 L12 16.5 L6.4 19.8 L7.8 13.5 L3.1 9.3 L9.4 8.7 Z', fill: P.butter }, { d: 'M12 2.8 L12 16.5 M3.1 9.3 L16.2 13.4' }],
  tiny_letter: [{ d: 'M3.4 6.6 C8 6 16 6.1 20.6 6.5 C20.8 10 20.7 14 20.5 17.8 C16 18.2 8 18.1 3.5 17.9 C3.3 14 3.3 10 3.4 6.6 Z', fill: P.cream }, { d: 'M3.7 7.2 C7 10 9.6 12.4 12 13 C14.5 12.3 17.3 10 20.3 7.2' }, { d: 'M12 17 C10.6 15.9 10 15 10 14.2 C10 13.2 11.4 12.6 12 13.6 C12.6 12.6 14 13.2 14 14.2 C14 15 13.4 15.9 12 17 Z', fill: P.rose }],
  pressed_flower: [{ d: 'M12 21 C11.6 17 12.4 13.6 12 10.6' }, { d: 'M12 17 C9.6 16.6 8.4 15.4 8 13.6 C10 13.6 11.4 14.6 12 17 Z', fill: P.mint }, { d: 'M12 9.6 C10.2 8.6 9.4 6 11 4.4 C11.8 3.6 12.4 3.8 12.9 4.4 C14.6 3.8 16.6 5.4 15.8 7.4 C17.4 8.4 16.4 10.6 14.6 10.6 C13.8 11.4 12.6 11.2 12 9.6 Z', fill: P.blush }, { d: 'M11.6 7.4 C12 7 12.6 7.3 12.6 7.8 C12.5 8.3 11.9 8.4 11.6 7.9', fill: P.butter }],
  ticket_stub: [{ d: 'M3 7.4 L20.8 7.2 L20.9 10 C19.6 10.2 19.6 13.4 20.9 13.7 L20.8 16.6 L3.2 16.8 L3.1 13.8 C4.4 13.5 4.4 10.4 3.1 10.1 Z', fill: P.sky }, { d: 'M15 7.5 L15 9 M15 11 L15 13 M15 15 L15 16.7' }, { d: 'M6.6 10.6 L11.4 10.5 M6.6 13.4 L10 13.3' }],
  seashell: [{ d: 'M12 20.4 C7 19.6 3.8 15.4 4.2 10.6 C4.6 6.6 8 3.8 12 3.8 C16 3.8 19.4 6.6 19.8 10.6 C20.2 15.4 17 19.6 12 20.4 Z', fill: P.blush }, { d: 'M12 20.2 L12 4 M12 20 L7.6 5.6 M12 20 L16.4 5.6 M12 20 L5 9 M12 20 L19 9' }, { d: 'M9.4 21.2 L14.6 21.2' }],
  origami_crane: [{ d: 'M2.8 8.4 L11.6 12.2 L9.4 17.6 Z', fill: P.lavender }, { d: 'M11.6 12.2 L21.2 4 L15.6 15.8 Z', fill: P.sky }, { d: 'M11.6 12.2 L15.6 15.8 L9.4 17.6 Z', fill: P.cream }, { d: 'M21.2 4 L23 6.4 L19.4 6.6' }],
  moon_charm: [{ d: 'M15.6 20.2 C10.6 21 6.2 17.6 6 12.6 C5.8 8.8 8.2 5.6 11.8 4.6 C10.2 7.8 10.6 12.2 13.2 15 C14.2 16.1 15.4 16.8 16.8 17 C16.6 18.4 16.2 19.4 15.6 20.2 Z', fill: P.butter }, { d: 'M13.2 1.6 C14.8 1.4 15.8 2.4 15.7 3.6 C15.6 4.6 14.6 5.3 13.6 5.1 C12.6 4.9 12 4 12.2 3 C12.3 2.4 12.7 1.8 13.2 1.6 Z' }, { d: 'M18.6 9.6 L19 10.8 L20.3 11 L19.2 11.8 L19.5 13 L18.5 12.3 L17.4 13 L17.8 11.8 L16.8 11 L18.1 10.8 Z', fill: P.cream }],
  tea_bag: [{ d: 'M5.6 8.4 C9 8 15 8.1 18.4 8.4 C18.6 11.8 18.5 16 18.3 19.6 C14.8 19.9 9.2 19.9 5.8 19.6 C5.4 16 5.4 11.8 5.6 8.4 Z', fill: P.mint }, { d: 'M5.8 8.4 L7.4 10.6 L16.6 10.6 L18.2 8.4' }, { d: 'M12 8.3 C12 6 12.6 4.6 14 3.6' }, { d: 'M14 2.6 L18.2 2.9 L18 5.8 L13.8 5.5 Z', fill: P.blush }],
  sticker_heart: [{ d: 'M12 21 C6.2 17 2.4 13.4 2.2 9 C2.1 5.8 4.4 3.6 7.2 3.7 C9.4 3.8 11 5.2 12 6.8 C13 5.2 14.7 3.7 16.9 3.6 C19.7 3.5 22 5.8 21.8 9 C21.5 13.4 17.8 17 12 21 Z', fill: P.cream }, { d: 'M12 18.6 C7.6 15.4 4.8 12.6 4.7 9.2 C4.6 7.4 5.9 6.2 7.4 6.2 C9.1 6.3 10.6 7.8 12 9.6 C13.4 7.8 14.9 6.3 16.6 6.2 C18.1 6.2 19.4 7.4 19.3 9.2 C19.1 12.6 16.4 15.4 12 18.6 Z', fill: P.rose }],
  postcard: [{ d: 'M2.8 5.8 C8 5.3 16 5.4 21.2 5.8 C21.4 9.8 21.3 14 21.1 18.2 C16 18.6 8 18.6 2.9 18.2 C2.7 14 2.7 9.8 2.8 5.8 Z', fill: P.cream }, { d: 'M12.4 6 L12.4 18' }, { d: 'M15.4 7.6 L19.4 7.6 L19.4 11.2 L15.4 11.2 Z', fill: P.butter }, { d: 'M15.2 14 L19.2 14 M15.2 16 L18 16' }, { d: 'M5 9 L9.8 9 M5 11.6 L9.2 11.6 M5 14.2 L8.4 14.2' }],
  button: [{ d: 'M12 3 C16.8 2.9 21 7 21 12 C21 17 16.8 21.1 11.9 21 C7 20.9 3 16.9 3 12 C3 7.1 7.2 3.1 12 3 Z', fill: P.lavender }, { d: 'M12 6.4 C14.9 6.4 17.4 8.9 17.4 12 C17.4 15 14.9 17.6 11.9 17.5 C9 17.4 6.6 15 6.6 12 C6.6 9 9.1 6.5 12 6.4 Z' }, { d: 'M10.2 10.2 L10.3 10.3 M13.8 10.2 L13.9 10.3 M10.2 13.8 L10.3 13.9 M13.8 13.8 L13.9 13.9' }],
  ribbon: [{ d: 'M12 12 C9.4 8.4 5.6 5.8 3.4 7.8 C1.8 9.4 3.8 13.4 12 12 Z', fill: P.blush }, { d: 'M12 12 C14.6 8.4 18.4 5.8 20.6 7.8 C22.2 9.4 20.2 13.4 12 12 Z', fill: P.blush }, { d: 'M11.6 12.4 C10 15.4 8.2 18.4 6.6 21 L9.6 20.4 L11.4 21.6 C11.8 18.6 12 15.6 12.2 12.6', fill: P.rose }, { d: 'M12.4 12.4 C14 15.4 15.8 18.4 17.4 21 L14.4 20.4 L12.6 21.6' }, { d: 'M10.4 10.6 C11.2 10 12.8 10 13.6 10.6 C14 11.6 13.8 12.8 12.8 13.2 C11.6 13.4 10.6 12.8 10.4 10.6 Z', fill: P.rose }],
};

export const CARGO_ART_KINDS = Object.keys(ART) as CargoKind[];

export function CargoIcon({ kind, size = 44 }: { kind: string; size?: number }) {
  const strokes = isCargoKind(kind) ? ART[kind] : null;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {strokes ? strokes.map((s, i) => (
        <Path key={i} d={s.d} stroke={INK} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" fill={s.fill ?? 'none'} />
      )) : <Circle cx={12} cy={12} r={7} stroke={INK} strokeWidth={1.4} fill={P.cream} />}
    </Svg>
  );
}
