import { generate } from "../../src/lib/scheduler";
import type { ProblemInput, Settings } from "../../src/lib/scheduler/types";
import { loadVocational } from "./vocational";

const cache = new Map<string, ReturnType<typeof generate>>();
/** Solve the real vocational dataset once per settings combination and share it across test files in a worker. */
export function solveVocational(overrides: Partial<Settings> = {}, scale = 1): { input: ProblemInput; result: ReturnType<typeof generate> } {
  const input = loadVocational(undefined, { candidates: 1, ...overrides }, scale);
  const key = JSON.stringify([overrides, scale]);
  if (!cache.has(key)) cache.set(key, generate(input));
  return { input, result: cache.get(key)! };
}
export const clone = <T,>(x: T): T => structuredClone(x);
