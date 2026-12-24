// The drawings of the dates, from docs/art/date-drawings.json (viewBox 0 0 250 150). Fills and their outlines are fixed
// colours; strokes with nothing behind them (`open`) and `ink` dots take the tile's ink so they show on the dark looks.
import type { ReactNode } from 'react';
import { Circle, Ellipse, Path, Rect } from 'react-native-svg';

export const INK = '#3B2A2F';
export const line = { stroke: INK, strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
type Pen = { stroke: string; strokeWidth: number; strokeLinecap: 'round'; strokeLinejoin: 'round' };

export const DRAWINGS: Record<string, (p: { line: Pen; open: Pen; ink: string }) => ReactNode> = {
  'walk-my-city': ({ line, open, ink }) => (
        <>
          <Path d="M22 140 H80 M174 140 H230 M48 140 V56 C48 42 68 40 68 52" fill="none" {...open} />
          <Path d="M59 52 H77 L73 63 H63 Z" fill="#FFE7A8" {...line} />
          <Path d="M202 140 V106" fill="none" {...open} />
          <Circle cx={202} cy={80} r={27} fill="#CDEBDB" {...line} />
          <Rect x={89} y={8} width={72} height={134} rx={13} fill="#FFFFFF" {...line} />
          <Rect x={97} y={20} width={56} height={106} rx={6} fill="#CDEBDB" {...line} />
          <Path d="M130 50 H146 V98 H130 Z" fill="#E9BD8C" {...line} />
          <Path d="M104 70 H128 V98 H104 Z" fill="#FFE7A8" {...line} />
          <Path d="M100 70 L116 54 L132 70 Z" fill="#FBD0DC" {...line} />
          <Path d="M117 98 H133 L145 126 H105 Z" fill="#FFFFFF" {...line} />
          <Path d="M125 104 V109 M125 115 V120" fill="none" {...line} />
          <Path d="M119 134 H131" fill="none" {...line} />
        </>
  ),
  'question-night': ({ line, open, ink }) => (
        <>
          <Path d="M200 14 C190 24 197 42 215 38 C209 53 187 51 184 34 C182 23 190 15 200 14 Z" fill="#FFE7A8" {...line} />
          <Path d="M46 20 H124 Q142 20 142 38 V72 Q142 90 124 90 H72 L50 108 L53 90 H46 Q28 90 28 72 V38 Q28 20 46 20 Z" fill="#FFFFFF" {...line} />
          <Path d="M72 46 C72 31 98 31 98 46 C98 57 85 55 85 66" fill="none" {...line} />
          <Circle cx={85} cy={76} r={2.8} fill={INK} />
          <Path d="M130 66 H206 Q224 66 224 84 V106 Q224 124 206 124 H203 L206 143 L182 124 H130 Q112 124 112 106 V84 Q112 66 130 66 Z" fill="#FBD0DC" {...line} />
          <Path d="M168 111 C146 96 148 80 159 80 C164 80 167 83 168 87 C169 83 172 80 177 80 C188 80 190 96 168 111 Z" fill="#FFFFFF" {...line} />
        </>
  ),
  'portrait-swap': ({ line, open, ink }) => (
        <>
          <Path d="M30 26 L110 16 L121 112 L41 122 Z" fill="#FFFFFF" {...line} />
          <Path d="M54 96 C48 56 96 50 101 89 Q102 95 96 96 L61 100 Q55 100 54 96 Z" fill="#FBD0DC" {...line} />
          <Circle cx={69} cy={79} r={2.5} fill={INK} />
          <Circle cx={86} cy={77} r={2.5} fill={INK} />
          <Path d="M74 85 Q79 89 82 84" fill="none" {...line} />
          <Path d="M140 16 L220 26 L209 122 L129 112 Z" fill="#FFFFFF" {...line} />
          <Path d="M149 90 C154 50 202 56 196 96 Q195 101 189 100 L154 96 Q148 95 149 90 Z" fill="#FFE7A8" {...line} />
          <Circle cx={165} cy={77} r={2.5} fill={INK} />
          <Circle cx={182} cy={79} r={2.5} fill={INK} />
          <Path d="M169 84 Q172 89 177 85" fill="none" {...line} />
          <Path d="M70 134 L90 125 V143 Z" fill="#E9BD8C" {...line} />
          <Path d="M90 125 H166 V143 H90 Z" fill="#CDEBDB" {...line} />
          <Path d="M166 125 H176 Q182 125 182 134 Q182 143 176 143 H166 Z" fill="#FBD0DC" {...line} />
          <Path d="M90 134 H166" fill="none" {...line} />
        </>
  ),
  'read-to-me': ({ line, open, ink }) => (
        <>
          <Path d="M28 60 H190 V138 C160 126 130 128 109 140 C88 128 58 126 28 138 Z" fill="#FBD0DC" {...line} />
          <Path d="M36 52 C62 40 92 42 109 56 V130 C92 118 62 116 36 126 Z" fill="#FFFFFF" {...line} />
          <Path d="M182 52 C156 40 126 42 109 56 V130 C126 118 156 116 182 126 Z" fill="#FFFFFF" {...line} />
          <Path d="M50 68 C66 62 82 63 95 70 M50 84 C66 78 82 79 95 86 M50 100 C66 94 82 95 95 102 M123 70 C136 63 152 62 168 68 M123 86 C136 79 152 78 168 84 M123 102 C136 95 152 94 168 100" fill="none" {...line} />
          <Path d="M109 34 C92 22 94 9 102 9 C106 9 108 12 109 15 C110 12 112 9 116 9 C124 9 126 22 109 34 Z" fill="#FFE7A8" {...line} />
          <Path d="M232 108 C246 108 246 127 232 127 M210 90 C205 83 215 78 210 70 M223 90 C218 83 228 78 223 70" fill="none" {...open} />
          <Path d="M202 100 H232 V130 Q232 140 222 140 H212 Q202 140 202 130 Z" fill="#FFE7A8" {...line} />
        </>
  ),
  'same-dish': ({ line, open, ink }) => (
        <>
          <Path d="M66 48 C57 40 75 33 66 23 M184 48 C193 40 175 33 184 23 M30 98 H18 M106 98 H116 M144 98 H134 M220 98 H232" fill="none" {...open} />
          <Path d="M125 54 C95 34 99 13 112 13 C119 13 124 17 125 23 C126 17 131 13 138 13 C151 13 155 34 125 54 Z" fill="#FFFFFF" {...line} />
          <Path d="M30 86 H106 V120 Q106 138 88 138 H48 Q30 138 30 120 Z" fill="#CFE6FF" {...line} />
          <Path d="M34 86 C36 66 100 66 102 86 Z" fill="#FFFFFF" {...line} />
          <Circle cx={68} cy={65} r={6} fill="#FFE7A8" {...line} />
          <Path d="M144 86 H220 V120 Q220 138 202 138 H162 Q144 138 144 120 Z" fill="#FFE7A8" {...line} />
          <Path d="M148 86 C150 66 214 66 216 86 Z" fill="#FFFFFF" {...line} />
          <Circle cx={182} cy={65} r={6} fill="#CFE6FF" {...line} />
          <Path d="M24 86 H112 M138 86 H226" fill="none" {...open} />
        </>
  ),
  'museum-night': ({ line, open, ink }) => (
        <>
          <Path d="M125 6 V14" fill="none" {...open} />
          <Rect x={66} y={14} width={118} height={84} rx={5} fill="#E9BD8C" {...line} />
          <Rect x={77} y={25} width={96} height={62} rx={2} fill="#CFE6FF" {...line} />
          <Circle cx={150} cy={44} r={9} fill="#FFE7A8" {...line} />
          <Path d="M77 87 V72 C92 54 112 56 124 72 C136 58 158 58 173 72 V87 Z" fill="#CDEBDB" {...line} />
          <Rect x={112} y={106} width={26} height={9} rx={2} fill="#FFFFFF" {...line} />
          <Path d="M46 106 C78 142 172 142 204 106 V113 C172 149 78 149 46 113 Z" fill="#FBD0DC" {...line} />
          <Path d="M46 104 V143 M34 143 H58 M204 104 V143 M192 143 H216" fill="none" {...open} />
          <Circle cx={46} cy={99} r={7} fill="#FFE7A8" {...line} />
          <Circle cx={204} cy={99} r={7} fill="#FFE7A8" {...line} />
        </>
  ),
  'time-capsule': ({ line, open, ink }) => (
        <>
          <Path d="M42 26 V40 M35 33 H49 M208 30 V44 M201 37 H215" fill="none" {...open} />
          <Path d="M58 82 L38 64 H86 L104 82 Z" fill="#CFE6FF" {...line} />
          <Path d="M192 82 L212 64 H164 L146 82 Z" fill="#CFE6FF" {...line} />
          <Path d="M80 28 L164 20 L172 92 L88 100 Z" fill="#FFFFFF" {...line} />
          <Path d="M80 28 L127 64 L164 20" fill="none" {...line} />
          <Path d="M127 74 C110 62 112 48 120 48 C124 48 126 51 126 54 C127 50 130 47 134 47 C142 47 143 61 127 74 Z" fill="#FBD0DC" {...line} />
          <Path d="M58 82 H192 V142 H58 Z" fill="#E9BD8C" {...line} />
          <Circle cx={125} cy={112} r={18} fill="#FFFFFF" {...line} />
          <Path d="M125 112 V101 M125 112 L133 117" fill="none" {...line} />
        </>
  ),
  'dream-trip': ({ line, open, ink }) => (
        <>
          <Path d="M24 54 L84 38 V126 L24 142 Z" fill="#FFFFFF" {...line} />
          <Path d="M84 38 L144 54 V142 L84 126 Z" fill="#CDEBDB" {...line} />
          <Path d="M144 54 L204 38 V126 L144 142 Z" fill="#FFFFFF" {...line} />
          <Path d="M46 116 C66 88 92 122 116 100 S 152 104 172 88" fill="none" {...line} strokeDasharray="5 6" />
          <Circle cx={46} cy={116} r={6} fill="#FFE7A8" {...line} />
          <Path d="M174 86 C152 62 154 38 174 38 C194 38 196 62 174 86 Z" fill="#FBD0DC" {...line} />
          <Circle cx={174} cy={56} r={6} fill="#FFFFFF" {...line} />
          <Path d="M190 18 L240 6 L222 42 L212 28 Z" fill="#FFFFFF" {...line} />
          <Path d="M212 28 L240 6" fill="none" {...line} />
        </>
  ),
  'show-and-tell': ({ line, open, ink }) => (
        <>
          <Circle cx={42} cy={121} r={22} fill="#CFE6FF" {...line} />
          <Path d="M21 114 C34 126 50 126 63 114" fill="none" {...line} />
          <Ellipse cx={121} cy={118} rx={33} ry={26} fill="#E9BD8C" {...line} />
          <Ellipse cx={121} cy={122} rx={17} ry={15} fill="#FFFFFF" {...line} />
          <Ellipse cx={89} cy={114} rx={10} ry={14} fill="#E9BD8C" {...line} />
          <Ellipse cx={153} cy={114} rx={10} ry={14} fill="#E9BD8C" {...line} />
          <Circle cx={92} cy={30} r={14} fill="#E9BD8C" {...line} />
          <Circle cx={150} cy={30} r={14} fill="#E9BD8C" {...line} />
          <Circle cx={121} cy={56} r={39} fill="#E9BD8C" {...line} />
          <Ellipse cx={121} cy={69} rx={16} ry={12} fill="#FFFFFF" {...line} />
          <Circle cx={106} cy={50} r={3} fill={INK} />
          <Circle cx={136} cy={50} r={3} fill={INK} />
          <Ellipse cx={121} cy={64} rx={4.5} ry={3.2} fill={INK} />
          <Path d="M121 66 V72 M115 73 Q121 78 127 73" fill="none" {...line} />
          <Path d="M206 92 V74" fill="none" {...open} />
          <Path d="M192 104 C192 88 220 88 220 104 Z" fill="#FFE7A8" {...line} />
          <Path d="M178 104 H234 C232 122 214 130 206 143 C198 130 180 122 178 104 Z" fill="#FBD0DC" {...line} />
        </>
  ),
  soundtrack: ({ line, open, ink }) => (
        <>
          <Path d="M36 58 V26 C40 36 50 36 49 47 M208 44 V16 L230 10 V38" fill="none" {...open} />
          <Ellipse cx={30} cy={59} rx={6.5} ry={5} fill={ink} />
          <Ellipse cx={202} cy={45} rx={6.5} ry={5} fill={ink} />
          <Ellipse cx={224} cy={39} rx={6.5} ry={5} fill={ink} />
          <Rect x={50} y={48} width={150} height={92} rx={11} fill="#FFE7A8" {...line} />
          <Rect x={64} y={60} width={122} height={48} rx={7} fill="#FFFFFF" {...line} />
          <Circle cx={92} cy={84} r={14} fill="#CFE6FF" {...line} />
          <Circle cx={158} cy={84} r={14} fill="#CFE6FF" {...line} />
          <Circle cx={92} cy={84} r={3.5} fill={INK} />
          <Circle cx={158} cy={84} r={3.5} fill={INK} />
          <Path d="M125 98 C107 86 109 72 117 72 C121 72 124 75 125 78 C126 75 129 72 133 72 C141 72 143 86 125 98 Z" fill="#FBD0DC" {...line} />
          <Path d="M84 140 L92 118 H158 L166 140 Z" fill="#E9BD8C" {...line} />
        </>
  ),
};
