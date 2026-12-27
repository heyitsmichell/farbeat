export type Condition = "clear" | "cloudy" | "rain" | "snow" | "storm" | "fog";

/** One forecast hour as kept in private.weather_cache: time, temperature, MET symbol code. */
export interface Step {
  t: string;
  c: number;
  s: string | null;
}

const HOUR = 3_600_000;
const KEEP_AHEAD = 30 * HOUR;
const MAX_AGE = 6 * HOUR;

/** MET Norway symbol code -> condition enum. The order of the checks matters. */
export function mapSymbol(code: string | null): Condition {
  const s = (code ?? "").replace(/_(day|night|polartwilight)$/, "");
  if (s.includes("thunder")) return "storm";
  if (s.includes("snow") || s.includes("sleet")) return "snow";
  if (s.includes("rain")) return "rain";
  if (s === "fog") return "fog";
  if (s === "clearsky" || s === "fair") return "clear";
  return "cloudy"; // partlycloudy, cloudy and anything unknown
}

/** Locationforecast "compact" body -> the steps worth keeping. Throws "bad_payload" when there are none. */
export function toSteps(body: unknown, now: number): Step[] {
  // deno-lint-ignore no-explicit-any
  const series = (body as any)?.properties?.timeseries;
  if (!Array.isArray(series)) throw new Error("bad_payload");
  const steps: Step[] = [];
  for (const e of series) {
    const at = Date.parse(e?.time);
    const c = e?.data?.instant?.details?.air_temperature;
    if (Number.isNaN(at) || typeof c !== "number" || at < now - MAX_AGE || at > now + KEEP_AHEAD) continue;
    const s = (e.data.next_1_hours ?? e.data.next_6_hours ?? e.data.next_12_hours)?.summary?.symbol_code;
    steps.push({ t: e.time, c, s: typeof s === "string" ? s : null });
  }
  if (!steps.length) throw new Error("bad_payload");
  return steps;
}

/** The weather now: the last step not after now, else a first step starting within the hour. */
export function weatherNow(steps: Step[], now: number): { condition: Condition; temp_c: number } | null {
  let step: Step | undefined;
  for (const x of steps) {
    if (Date.parse(x.t) > now) break;
    step = x;
  }
  if (!step && steps.length && Date.parse(steps[0].t) <= now + HOUR) step = steps[0];
  if (!step || now - Date.parse(step.t) > MAX_AGE) return null;
  return { condition: mapSymbol(step.s), temp_c: step.c };
}
