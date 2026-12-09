import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENTITIES, type EntityKey } from "../entities";
import { fetchAll, chunk } from "../data/fetch-all";
import { normKey, validateImport, type Lookups, type ValidationResult, type ValidatedRow } from "./validate";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function loadLookups(sb: SupabaseClient, termId: string | null): Promise<Lookups & { terms: Map<string, string> }> {
  const mk = (rows: Row[], nameCol = "name") => ({
    byCode: new Map(rows.filter((r) => r.code).map((r) => [normKey(r.code), r.id as string])),
    byName: new Map(rows.filter((r) => r[nameCol]).map((r) => [normKey(r[nameCol]), r.id as string])),
  });
  const [departments, buildings, classrooms, teachers, subjects, groups, students, terms] = await Promise.all([
    fetchAll<Row>(sb, "departments", "id, code, name"),
    fetchAll<Row>(sb, "buildings", "id, code, name"),
    fetchAll<Row>(sb, "classrooms", "id, code, name"),
    fetchAll<Row>(sb, "teachers", "id, code, full_name"),
    fetchAll<Row>(sb, "subjects", "id, code, name"),
    fetchAll<Row>(sb, "student_groups", "id, code, name, plan_code, activity_room_id, size"),
    fetchAll<Row>(sb, "students", "id, code, full_name"),
    fetchAll<Row>(sb, "academic_terms", "id, academic_year, semester"),
  ]);
  const sections = new Map<string, string>();
  if (termId) {
    const secs = await fetchAll<Row>(sb, "course_sections", "id, section_code, subjects(code), student_groups(code)", (q) => q.eq("term_id", termId));
    for (const s of secs) sections.set(`${normKey(s.subjects?.code)}|${normKey(s.student_groups?.code ?? "")}|${normKey(s.section_code)}`, s.id);
  }
  return {
    departments: mk(departments),
    buildings: mk(buildings),
    classrooms: mk(classrooms),
    teachers: mk(teachers, "full_name"),
    subjects: mk(subjects),
    student_groups: mk(groups),
    students: mk(students, "full_name"),
    sections,
    groupPlans: new Map(groups.map((g) => [normKey(g.code), { id: g.id, plan: g.plan_code, activityRoomId: g.activity_room_id, size: g.size }])),
    terms: new Map(terms.map((t) => [`${t.academic_year}|${t.semester}`, t.id])),
  };
}

export async function existingKeys(sb: SupabaseClient, entity: EntityKey, termId: string | null) {
  const def = ENTITIES[entity];
  const map = new Map<string, string>();
  if (!def.naturalKey.length) return map;
  const rows = await fetchAll<Row>(sb, def.table, ["id", ...def.naturalKey].join(", "), (q) => (def.termScoped && termId && entity !== "study_plan_items" ? q.eq("term_id", termId) : q));
  for (const r of rows) map.set(def.naturalKey.map((k) => normKey(r[k] ?? "")).join("|"), r.id);
  return map;
}

export async function runValidation(sb: SupabaseClient, entity: EntityKey, mapping: Record<string, string>, rows: Record<string, string>[], termId: string | null): Promise<ValidationResult> {
  const lookups = await loadLookups(sb, termId);
  const existing = await existingKeys(sb, entity, termId);
  return validateImport(entity, mapping, rows, lookups, existing, { termId, terms: lookups.terms });
}

export interface CommitResult {
  inserted: number;
  updated: number;
  skipped: number;
  created: string[];
  derived: string[];
  jobId?: string;
}

/** Commit validated rows. Rows with errors are never written; the caller must opt in to skipping them. */
export async function commitImport(
  sb: SupabaseClient,
  userId: string,
  entity: EntityKey,
  mapping: Record<string, string>,
  rows: Record<string, string>[],
  termId: string | null,
  opts: { skipInvalid: boolean; fileName?: string; storagePath?: string },
): Promise<{ validation: ValidationResult; result?: CommitResult; blocked?: string }> {
  const def = ENTITIES[entity];
  let validation = await runValidation(sb, entity, mapping, rows, termId);
  if (validation.missingRequiredColumns.length) return { validation, blocked: `ยังไม่ได้จับคู่คอลัมน์ที่จำเป็น: ${validation.missingRequiredColumns.join(", ")}` };
  const bad = validation.summary.errors + validation.summary.duplicates;
  if (bad && !opts.skipInvalid) return { validation, blocked: `มี ${bad} แถวที่ไม่ผ่านการตรวจสอบ กรุณาแก้ไขไฟล์ หรือยืนยันข้ามแถวที่ผิด` };
  const created: string[] = [];
  const derived: string[] = [];

  // 1) auto-create referenced departments / buildings / terms, then re-validate so ids resolve
  const needTerms = new Set(validation.rows.map((r) => r.extras.__create_term as string).filter(Boolean));
  if (validation.autoCreate.length || needTerms.size) {
    for (const ac of validation.autoCreate) {
      if (ac.entity === "departments") {
        const { error } = await sb.from("departments").upsert(ac.values.map((v) => ({ code: v, name: v })), { onConflict: "name", ignoreDuplicates: true });
        if (error) throw new Error("สร้างแผนกไม่สำเร็จ: " + error.message);
        created.push(`แผนก ${ac.values.length} รายการ (${ac.values.join(", ")})`);
      } else if (ac.entity === "buildings") {
        const { count } = await sb.from("buildings").select("id", { count: "exact", head: true });
        const base = count ?? 0;
        const rowsB = ac.values.map((v, i) => ({ code: `B${String(base + i + 1).padStart(2, "0")}`, name: v, pos_x: ((base + i) % 3) * 120, pos_y: Math.floor((base + i) / 3) * 120 }));
        const { error } = await sb.from("buildings").upsert(rowsB, { onConflict: "name", ignoreDuplicates: true });
        if (error) throw new Error("สร้างอาคารไม่สำเร็จ: " + error.message);
        created.push(`อาคาร ${ac.values.length} รายการ (ตั้งพิกัดเริ่มต้นห่างกัน 120 ม. แก้ไขได้ที่เมนูอาคาร)`);
      }
    }
    for (const t of needTerms) {
      const [y, s] = t.split("|").map(Number);
      const { error } = await sb.from("academic_terms").upsert({ academic_year: y, semester: s }, { onConflict: "academic_year,semester", ignoreDuplicates: true });
      if (error) throw new Error("สร้างภาคเรียนไม่สำเร็จ: " + error.message);
      created.push(`ภาคเรียน ${s}/${y}`);
    }
    validation = await runValidation(sb, entity, mapping, rows, termId);
  }

  const good = validation.rows.filter((r) => r.status === "new" || r.status === "update");
  const inserts = good.filter((r) => r.status === "new").map((r) => r.record);
  const updates = good.filter((r) => r.status === "update").map((r) => ({ ...r.record, id: r.existingId }));
  for (const part of chunk(inserts)) {
    const { error } = await sb.from(def.table).insert(part);
    if (error) throw new Error(`บันทึก${def.label}ไม่สำเร็จ: ${error.message}`);
  }
  for (const part of chunk(updates)) {
    const { error } = await sb.from(def.table).upsert(part, { onConflict: "id" });
    if (error) throw new Error(`อัปเดต${def.label}ไม่สำเร็จ: ${error.message}`);
  }

  // 2) post-processing that writes related tables
  await postProcess(sb, entity, good, termId, derived);

  const result: CommitResult = { inserted: inserts.length, updated: updates.length, skipped: validation.rows.length - good.length, created, derived };
  const { data: job } = await sb
    .from("import_jobs")
    .insert({
      entity,
      file_name: opts.fileName ?? null,
      storage_path: opts.storagePath ?? null,
      status: "committed",
      total_rows: validation.rows.length,
      inserted_rows: result.inserted,
      updated_rows: result.updated,
      skipped_rows: result.skipped,
      errors: validation.rows.filter((r) => r.errors.length).slice(0, 500).map((r) => ({ row: r.rowNo, errors: r.errors })),
      created_by: userId,
    })
    .select("id")
    .single();
  result.jobId = job?.id;
  await sb.from("audit_logs").insert({ actor_id: userId, action: "import", entity, details: { ...result, file: opts.fileName } });
  return { validation, result };
}

async function postProcess(sb: SupabaseClient, entity: EntityKey, rows: ValidatedRow[], termId: string | null, notes: string[]) {
  if (entity === "teachers") {
    const lk = await loadLookups(sb, termId);
    const ts: Row[] = [];
    const av: Row[] = [];
    for (const r of rows) {
      const tid = lk.teachers?.byCode.get(normKey(r.record.code));
      if (!tid) continue;
      for (const c of (r.extras.subject_codes as string[]) ?? []) {
        const sid = lk.subjects?.byCode.get(normKey(c));
        if (sid) ts.push({ teacher_id: tid, subject_id: sid });
      }
      for (const w of (r.extras.unavailable_windows as Row[]) ?? []) av.push({ teacher_id: tid, term_id: termId, day_of_week: w.day, start_time: w.start, end_time: w.end, reason: "นำเข้าจากไฟล์", status: "approved" });
    }
    if (ts.length) {
      const { error } = await sb.from("teacher_subjects").upsert(ts, { onConflict: "teacher_id,subject_id", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      notes.push(`บันทึกรายวิชาที่ครูสอนได้ ${ts.length} รายการ`);
    }
    if (av.length) {
      const { error } = await sb.from("teacher_availability").insert(av);
      if (error) throw new Error(error.message);
      notes.push(`บันทึกเวลาที่ครูไม่สะดวก ${av.length} ช่วง`);
    }
  }
  if (entity === "subjects") {
    const lk = await loadLookups(sb, termId);
    const sr: Row[] = [];
    for (const r of rows) {
      const sid = lk.subjects?.byCode.get(normKey(r.record.code));
      for (const c of (r.extras.room_codes as string[]) ?? []) {
        const rid = lk.classrooms?.byCode.get(normKey(c));
        if (sid && rid) sr.push({ subject_id: sid, classroom_id: rid });
      }
    }
    if (sr.length) {
      const { error } = await sb.from("subject_rooms").upsert(sr, { onConflict: "subject_id,classroom_id", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      notes.push(`บันทึกห้องที่ใช้ได้ของรายวิชา ${sr.length} รายการ`);
    }
  }
  if (entity === "teacher_subjects") {
    // infer the responsible department of subjects without one: majority department of qualified teachers
    const subjects = await fetchAll<Row>(sb, "subjects", "id, department_id");
    const missing = new Set(subjects.filter((s) => !s.department_id).map((s) => s.id));
    if (missing.size) {
      const quals = await fetchAll<Row>(sb, "teacher_subjects", "subject_id, teachers(department_id)");
      const votes = new Map<string, Map<string, number>>();
      for (const q of quals) {
        const d = q.teachers?.department_id;
        if (!missing.has(q.subject_id) || !d) continue;
        if (!votes.has(q.subject_id)) votes.set(q.subject_id, new Map());
        votes.get(q.subject_id)!.set(d, (votes.get(q.subject_id)!.get(d) ?? 0) + 1);
      }
      let n = 0;
      for (const [sid, v] of votes) {
        const dept = [...v].sort((a, b) => b[1] - a[1])[0][0];
        await sb.from("subjects").update({ department_id: dept }).eq("id", sid);
        n++;
      }
      if (n) notes.push(`กำหนดแผนกที่รับผิดชอบให้รายวิชา ${n} วิชา (อนุมานจากแผนกของครูที่สอนได้)`);
    }
  }
  if (entity === "study_plan_items") {
    const n = await generateSectionsFromPlans(sb);
    if (n) notes.push(`สร้างกลุ่มการสอนจากแผนการเรียน ${n} รายการ`);
  }
}

/** For every study-plan item, make sure each group on that plan has a course section in the term. */
export async function generateSectionsFromPlans(sb: SupabaseClient, onlyTermId?: string): Promise<number> {
  const plans = await fetchAll<Row>(sb, "study_plan_items", "plan_code, term_id, subject_id, subjects(learning_type)", (q) => (onlyTermId ? q.eq("term_id", onlyTermId) : q));
  const groups = await fetchAll<Row>(sb, "student_groups", "id, plan_code, activity_room_id");
  const existing = await fetchAll<Row>(sb, "course_sections", "term_id, subject_id, group_id, section_code");
  const have = new Set(existing.map((s) => `${s.term_id}|${s.subject_id}|${s.group_id}|${s.section_code}`));
  const ins: Row[] = [];
  for (const p of plans) {
    for (const g of groups.filter((x) => x.plan_code && x.plan_code === p.plan_code)) {
      const k = `${p.term_id}|${p.subject_id}|${g.id}|1`;
      if (have.has(k)) continue;
      have.add(k);
      ins.push({ term_id: p.term_id, subject_id: p.subject_id, group_id: g.id, section_code: "1", classroom_id: p.subjects?.learning_type === "activity" ? g.activity_room_id : null });
    }
  }
  for (const part of chunk(ins)) {
    const { error } = await sb.from("course_sections").insert(part);
    if (error) throw new Error("สร้างกลุ่มการสอนไม่สำเร็จ: " + error.message);
  }
  return ins.length;
}
