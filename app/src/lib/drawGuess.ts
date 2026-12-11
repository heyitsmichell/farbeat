export type DrawGuessScreen = 'pick' | 'drawing' | 'waiting' | 'guess' | 'drawer_waits' | 'done' | 'gone';

export type DrawGuessScreenInput = {
  status: 'open' | 'done' | 'cancelled';
  turn_user: string | null;
  state: { phase: 'pick' | 'draw' | 'guess'; drawer: string };
};

export function drawGuessScreen(game: DrawGuessScreenInput, myId: string): DrawGuessScreen {
  if (game.status === 'cancelled') return 'gone';
  if (game.status === 'done') return 'done';
  const drawer = game.state.drawer === myId;
  if (game.state.phase === 'pick') return drawer ? 'pick' : 'drawer_waits';
  if (game.state.phase === 'draw') return drawer ? 'drawing' : 'drawer_waits';
  return drawer ? 'waiting' : 'guess';
}

export function letterBoxes(length: number | undefined, hint: string): string[] {
  const count = Number.isFinite(length) ? Math.max(0, Math.min(40, Math.floor(length as number))) : 0;
  return Array.from({ length: count }, (_, i) => hint[i] ?? '');
}

export function triesList(guesses: string[]): string {
  return guesses.join(', ');
}

export function jsonUtf8Length(value: Record<string, unknown>): number {
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError('Payload is not JSON serializable');
  let bytes = 0;
  let inString = false;
  let escaped = false;
  for (const char of json) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === ',' || char === ':') {
      bytes += 1;
    }
  }
  return bytes;
}

export const MAX_GAME_PAYLOAD_BYTES = 262_144;

export function gamePayloadFits(value: Record<string, unknown>): boolean {
  return jsonUtf8Length(value) <= MAX_GAME_PAYLOAD_BYTES;
}

export function pointWithElapsedTime(point: [number, number], startedAt: number, now: number): [number, number, number] {
  return [point[0], point[1], Math.max(0, now - startedAt)];
}
