import type { SupabaseClient } from "@supabase/supabase-js";

/** PostgREST caps responses (default 1000 rows): page through everything. */
export async function fetchAll<T = Record<string, unknown>>(
  supabase: SupabaseClient,
  table: string,
  select: string,
  apply?: (q: any) => any, // eslint-disable-line @typescript-eslint/no-explicit-any
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    let q = supabase.from(table).select(select).range(from, from + pageSize - 1);
    if (apply) q = apply(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < pageSize) break;
  }
  return out;
}

export function chunk<T>(arr: T[], n = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
