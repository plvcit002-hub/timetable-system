/** Deterministic PRNG (mulberry32). Same seed => same sequence. */
export function createRng(seed: number) {
  let a = seed >>> 0 || 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    pick: <T>(arr: T[]): T => arr[Math.floor(next() * arr.length)],
    shuffle: <T>(arr: T[]): T[] => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
  };
}
export type Rng = ReturnType<typeof createRng>;

export function toMinutes(t: string | number | null | undefined): number {
  if (t == null) return 0;
  if (typeof t === "number") return t;
  const [h, m] = t.split(":").map((x) => parseInt(x, 10));
  return (h || 0) * 60 + (m || 0);
}

export function fmtTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && bStart < aEnd;
}

/** Split weekly hours into consecutive blocks honouring min / preferred consecutive hours. */
export function splitBlocks(
  hoursPerWeek: number,
  opts: { requiresConsecutive: boolean; minConsecutive: number; preferredConsecutive: number; sessionsPerWeek: number; hoursPerSession: number; activity: boolean },
): number[] {
  const H = Math.max(0, Math.round(hoursPerWeek * 2) / 2);
  if (H <= 0) return [];
  if (opts.activity) return [H];
  if (opts.requiresConsecutive) {
    const pref = Math.max(opts.preferredConsecutive || opts.minConsecutive || H, opts.minConsecutive || 1);
    const min = Math.max(1, opts.minConsecutive || pref);
    if (H <= pref) return [H];
    let n = Math.max(1, Math.round(H / pref));
    while (n > 1 && H / n < min) n--;
    return distribute(H, n);
  }
  const hps = opts.hoursPerSession > 0 ? opts.hoursPerSession : 0;
  let n = opts.sessionsPerWeek > 0 ? opts.sessionsPerWeek : hps > 0 ? Math.ceil(H / hps) : Math.ceil(H / 2);
  n = Math.max(1, Math.min(n, Math.ceil(H)));
  return distribute(H, n);
}

function distribute(H: number, n: number): number[] {
  // whole hours where possible
  const base = Math.floor(H / n);
  let rest = H - base * n;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let v = base;
    if (rest >= 1) {
      v += 1;
      rest -= 1;
    } else if (rest > 0 && i === n - 1) {
      v += rest;
      rest = 0;
    }
    out.push(v);
  }
  if (rest > 0) out[out.length - 1] += rest;
  return out.filter((v) => v > 0).sort((a, b) => b - a);
}
