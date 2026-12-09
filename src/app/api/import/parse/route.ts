import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { parseFile } from "@/lib/import/parse";
import { autoMap, detectEntity, ENTITIES } from "@/lib/entities";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const s = await apiRequire("admin");
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ error: "ไม่พบไฟล์" }, { status: 400 });
    if (file.size > 10 * 1024 * 1024) return Response.json({ error: "ไฟล์ใหญ่เกิน 10 MB" }, { status: 400 });
    const buf = await file.arrayBuffer();
    const parsed = await parseFile(file.name, buf);
    if (!parsed.headers.length) return Response.json({ error: "ไม่พบหัวคอลัมน์ในไฟล์ (แถวแรกต้องเป็นชื่อคอลัมน์)" }, { status: 400 });
    const entity = (form.get("entity") as string) || detectEntity(parsed.headers, file.name);
    // keep the original upload in Supabase Storage for audit / re-import
    let storagePath: string | null = null;
    try {
      const sb = await createClient();
      const path = `${s.userId}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, "_")}`;
      const { error } = await sb.storage.from("imports").upload(path, new Uint8Array(buf), { contentType: file.type || "application/octet-stream" });
      if (!error) storagePath = path;
    } catch {
      /* storage optional */
    }
    return Response.json({
      fileName: file.name,
      storagePath,
      headers: parsed.headers,
      rows: parsed.rows,
      entity,
      mapping: entity && ENTITIES[entity as keyof typeof ENTITIES] ? autoMap(ENTITIES[entity as keyof typeof ENTITIES], parsed.headers) : {},
    });
  } catch (e) {
    return apiError(e);
  }
}
