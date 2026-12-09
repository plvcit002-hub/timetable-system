/**
 * Entity registry: one definition drives the admin CRUD screens, the import wizard
 * (header aliases, validation, reference resolution) and the CSV templates.
 * Add a field here and it appears in the form, the table, the template and the importer.
 */
export type FieldType = "text" | "int" | "number" | "bool" | "enum" | "list" | "time" | "ref";

export interface FieldDef {
  key: string; // DB column (for refs: the FK column)
  label: string;
  type: FieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  ref?: { entity: EntityKey; by: ("code" | "name")[]; autoCreate?: boolean };
  aliases?: string[];
  help?: string;
  table?: boolean; // show in list table
  default?: unknown;
  min?: number;
  max?: number;
  /** import-only virtual column handled by entity hooks */
  virtual?: boolean;
  /** not editable in forms */
  readonly?: boolean;
}

export type EntityKey =
  | "departments"
  | "buildings"
  | "classrooms"
  | "teachers"
  | "subjects"
  | "student_groups"
  | "students"
  | "course_sections"
  | "enrollments"
  | "teacher_subjects"
  | "subject_rooms"
  | "study_plan_items"
  | "time_slots"
  | "teacher_availability"
  | "academic_terms";

export interface EntityDef {
  key: EntityKey;
  table: string;
  label: string;
  icon: string;
  description: string;
  /** natural key fields used for duplicate detection / upsert */
  naturalKey: string[];
  fields: FieldDef[];
  termScoped?: boolean;
  orderBy: string;
  importable: boolean;
  template?: string;
  sample?: Record<string, string>[];
  display: (r: Record<string, unknown>) => string;
}

const DAY_OPTIONS = [
  { value: "1", label: "จันทร์" },
  { value: "2", label: "อังคาร" },
  { value: "3", label: "พุธ" },
  { value: "4", label: "พฤหัสบดี" },
  { value: "5", label: "ศุกร์" },
  { value: "6", label: "เสาร์" },
  { value: "7", label: "อาทิตย์" },
];

export const LEARNING_TYPES = [
  { value: "theory", label: "ทฤษฎี" },
  { value: "practice", label: "ปฏิบัติ" },
  { value: "activity", label: "กิจกรรมเสริมหลักสูตร" },
];

const ref = (entity: EntityKey, by: ("code" | "name")[] = ["code", "name"], autoCreate = false) => ({ entity, by, autoCreate });

export const ENTITIES: Record<EntityKey, EntityDef> = {
  departments: {
    key: "departments",
    table: "departments",
    label: "แผนกวิชา",
    icon: "Building2",
    description: "แผนก/สาขาวิชาที่รับผิดชอบรายวิชา ครู และกลุ่มเรียน",
    naturalKey: ["name"],
    orderBy: "code",
    importable: true,
    template: "departments_template.csv",
    fields: [
      { key: "code", label: "รหัสแผนก", type: "text", aliases: ["department_code", "รหัส"], table: true },
      { key: "name", label: "ชื่อแผนก", type: "text", required: true, aliases: ["department", "แผนก", "แผนกวิชา", "ชื่อ"], table: true },
    ],
    sample: [{ code: "AUT", name: "ช่างยนต์" }],
    display: (r) => String(r.name ?? ""),
  },
  buildings: {
    key: "buildings",
    table: "buildings",
    label: "อาคาร",
    icon: "Landmark",
    description: "อาคาร/พื้นที่ พร้อมพิกัด (เมตร) สำหรับคำนวณระยะเดินระหว่างอาคาร",
    naturalKey: ["name"],
    orderBy: "code",
    importable: true,
    template: "buildings_template.csv",
    fields: [
      { key: "code", label: "รหัสอาคาร", type: "text", table: true, aliases: ["building_code"] },
      { key: "name", label: "ชื่ออาคาร", type: "text", required: true, table: true, aliases: ["building", "อาคาร", "อาคารหรือพื้นที่"] },
      { key: "pos_x", label: "พิกัด X (เมตร)", type: "number", default: 0, table: true, help: "ตำแหน่งบนแผนผังสถานศึกษา ใช้คำนวณระยะเดิน" },
      { key: "pos_y", label: "พิกัด Y (เมตร)", type: "number", default: 0, table: true },
      { key: "floors", label: "จำนวนชั้น", type: "int", default: 1, min: 1 },
    ],
    sample: [{ code: "B1", name: "อาคารเรียนรวม", pos_x: "0", pos_y: "0", floors: "4" }],
    display: (r) => String(r.name ?? ""),
  },
  classrooms: {
    key: "classrooms",
    table: "classrooms",
    label: "ห้องเรียน",
    icon: "DoorOpen",
    description: "ห้องเรียน ห้องปฏิบัติการ โรงฝึกงาน และพื้นที่กิจกรรม",
    naturalKey: ["code"],
    orderBy: "code",
    importable: true,
    template: "classrooms_template.csv",
    fields: [
      { key: "code", label: "รหัสห้อง", type: "text", required: true, table: true, aliases: ["room_code", "รหัสห้อง"] },
      { key: "name", label: "ชื่อห้อง", type: "text", required: true, table: true, aliases: ["room_name", "ชื่อห้องหรือพื้นที่"] },
      { key: "building_id", label: "อาคาร", type: "ref", ref: ref("buildings", ["name", "code"], true), table: true, aliases: ["building", "อาคารหรือพื้นที่", "อาคาร"] },
      { key: "department_id", label: "แผนกผู้ดูแล", type: "ref", ref: ref("departments", ["name", "code"], true), aliases: ["department", "แผนกผู้ดูแล", "แผนก"] },
      { key: "floor", label: "ชั้น", type: "int", aliases: ["ชั้น"] },
      { key: "room_type", label: "ประเภทห้อง", type: "text", required: true, table: true, default: "ห้องทฤษฎี", aliases: ["type", "ประเภทห้อง"], help: "เช่น ห้องทฤษฎี ห้องปฏิบัติการ โรงฝึกงาน ห้องคอมพิวเตอร์ ลานกิจกรรม" },
      { key: "capacity", label: "ความจุสูงสุด (คน)", type: "int", required: true, min: 1, table: true, aliases: ["ความจุ", "ความจุ (คน)", "max_capacity"] },
      { key: "seats", label: "จำนวนที่นั่ง", type: "int", min: 0, aliases: ["ที่นั่ง", "จำนวนที่นั่ง"] },
      { key: "equipment", label: "อุปกรณ์ประจำห้อง", type: "list", aliases: ["อุปกรณ์", "อุปกรณ์และลักษณะห้อง"] },
      { key: "is_lab", label: "เป็นห้องปฏิบัติการ", type: "bool", aliases: ["lab", "ห้องปฏิบัติการ"] },
      { key: "allowed_subject_codes", label: "วิชาที่จัดในห้องนี้ได้ (เว้นว่าง = ทุกวิชา)", type: "list", aliases: ["allowed_subjects"] },
      { key: "is_active", label: "ใช้งาน", type: "bool", default: true },
    ],
    sample: [{ code: "GEN-01", name: "ห้องเรียนรวม 1", building_id: "อาคารเรียนรวม", department_id: "สามัญสัมพันธ์", floor: "1", room_type: "ห้องทฤษฎี", capacity: "40", seats: "40", equipment: "โปรเจกเตอร์|กระดาน", is_lab: "false", allowed_subject_codes: "", is_active: "true" }],
    display: (r) => `${r.code ?? ""} ${r.name ?? ""}`,
  },
  teachers: {
    key: "teachers",
    table: "teachers",
    label: "ครู",
    icon: "UserRound",
    description: "ครูผู้สอน ชั่วโมงสอนขั้นต่ำ/สูงสุด/เป้าหมาย และสถานะการทำงาน",
    naturalKey: ["code"],
    orderBy: "code",
    importable: true,
    template: "teachers_template.csv",
    fields: [
      { key: "code", label: "รหัสครู", type: "text", required: true, table: true, aliases: ["teacher_code", "รหัสครู"] },
      { key: "full_name", label: "ชื่อ-นามสกุล", type: "text", required: true, table: true, aliases: ["name", "ชื่อ", "ชื่อ–นามสกุลครู (สมมติ)", "ชื่อ-นามสกุลครู", "ชื่อ-นามสกุล"] },
      { key: "department_id", label: "แผนก", type: "ref", ref: ref("departments", ["name", "code"], true), table: true, aliases: ["department", "แผนกวิชา", "แผนก"] },
      { key: "subject_area", label: "กลุ่มสาระ/สาขาวิชา", type: "text", aliases: ["กลุ่มวิชาหลัก / วิชาเฉพาะ", "กลุ่มสาระ"] },
      { key: "min_hours", label: "ชั่วโมงสอนขั้นต่ำ/สัปดาห์", type: "number", default: 0, min: 0, table: true },
      { key: "max_hours", label: "ชั่วโมงสอนสูงสุด/สัปดาห์", type: "number", default: 30, min: 0, table: true },
      { key: "target_hours", label: "ชั่วโมงสอนเป้าหมาย (0 = เฉลี่ยแผนก)", type: "number", default: 0, min: 0 },
      { key: "fte", label: "สัดส่วนเวลาทำงาน (0–1)", type: "number", default: 1, min: 0.1, max: 1 },
      { key: "status", label: "สถานะ", type: "enum", default: "active", options: [{ value: "active", label: "ปฏิบัติงาน" }, { value: "leave", label: "ลา" }, { value: "inactive", label: "ไม่ปฏิบัติงาน" }], table: true },
      { key: "email", label: "อีเมล", type: "text" },
      { key: "subject_codes", label: "รายวิชาที่สอนได้", type: "list", virtual: true, help: "รหัสวิชาคั่นด้วย | (นำเข้าเป็นข้อมูลคุณสมบัติครู)" },
      { key: "unavailable_times", label: "เวลาที่ไม่สะดวก", type: "text", virtual: true, help: "เช่น จ 08:00-10:00 | ศ 13:00-17:00" },
    ],
    sample: [{ code: "GEN-01", full_name: "ภัทรดนัย วงศ์คำแก้ว", department_id: "สามัญสัมพันธ์", subject_area: "คณิตศาสตร์", min_hours: "10", max_hours: "24", target_hours: "0", fte: "1", status: "active", email: "", subject_codes: "20000-1401|20000-1402", unavailable_times: "ศ 13:00-17:00" }],
    display: (r) => `${r.code ?? ""} ${r.full_name ?? ""}`,
  },
  subjects: {
    key: "subjects",
    table: "subjects",
    label: "รายวิชา",
    icon: "BookOpen",
    description: "รายวิชา ชั่วโมงทฤษฎี/ปฏิบัติ เงื่อนไขเรียนต่อเนื่อง และห้องที่ต้องใช้",
    naturalKey: ["code"],
    orderBy: "code",
    importable: true,
    template: "subjects_template.csv",
    fields: [
      { key: "code", label: "รหัสวิชา", type: "text", required: true, table: true, aliases: ["subject_code", "คีย์รายวิชา", "รหัสวิชา"] },
      { key: "plan_code", label: "รหัสวิชาตามแผน", type: "text", aliases: ["รหัสวิชาตามแผน"] },
      { key: "source_code", label: "รหัสวิชาเดิม", type: "text", aliases: ["รหัสวิชาเดิมในไฟล์ต้นทาง"] },
      { key: "name", label: "ชื่อวิชา", type: "text", required: true, table: true, aliases: ["subject_name", "รายวิชา", "ชื่อวิชา"] },
      { key: "category", label: "ประเภท/หมวดวิชา", type: "text", table: true, aliases: ["หมวดวิชา", "ประเภทวิชา"] },
      { key: "credits", label: "หน่วยกิต", type: "number", default: 0, min: 0, aliases: ["หน่วยกิต"] },
      { key: "theory_hours", label: "ทฤษฎี (ชม./สัปดาห์)", type: "number", default: 0, min: 0, aliases: ["ทฤษฎี (ชม./สัปดาห์)", "ทฤษฎี"] },
      { key: "practice_hours", label: "ปฏิบัติ (ชม./สัปดาห์)", type: "number", default: 0, min: 0, aliases: ["ปฏิบัติ (ชม./สัปดาห์)", "ปฏิบัติ"] },
      { key: "hours_per_week", label: "ชั่วโมงเรียน/สัปดาห์", type: "number", min: 0.5, max: 40, table: true, help: "เว้นว่างได้ ระบบคำนวณจากทฤษฎี+ปฏิบัติ" },
      { key: "learning_type", label: "ประเภทการเรียน", type: "enum", options: LEARNING_TYPES, table: true, help: "เว้นว่างได้ ระบบกำหนดจากหมวดวิชาและชั่วโมงปฏิบัติ" },
      { key: "sessions_per_week", label: "จำนวนครั้ง/สัปดาห์", type: "int", min: 1 },
      { key: "hours_per_session", label: "ชั่วโมง/ครั้ง", type: "number", min: 0.5 },
      { key: "requires_consecutive", label: "ต้องเรียนต่อเนื่อง", type: "bool", table: true },
      { key: "min_consecutive_hours", label: "ชม.ต่อเนื่องขั้นต่ำ", type: "number", min: 0 },
      { key: "preferred_consecutive_hours", label: "ชม.ต่อเนื่องที่ต้องการ", type: "number", min: 0 },
      { key: "department_id", label: "แผนกที่รับผิดชอบ", type: "ref", ref: ref("departments", ["name", "code"], true), aliases: ["department", "แผนก"] },
      { key: "required_room_type", label: "ประเภทห้องที่ต้องใช้", type: "text" },
      { key: "required_equipment", label: "อุปกรณ์ที่ต้องใช้", type: "list" },
      { key: "requires_room", label: "ต้องใช้ห้อง", type: "bool", default: true },
      { key: "special_conditions", label: "เงื่อนไขพิเศษ", type: "text", aliases: ["แผ่นงานต้นทาง"] },
      { key: "room_codes", label: "ห้องที่ใช้ได้", type: "list", virtual: true, help: "รหัสห้องคั่นด้วย | (บันทึกเป็นรายการห้องของวิชา)" },
    ],
    sample: [{ code: "20101-2004", plan_code: "20101-2004", source_code: "", name: "งานส่งกำลังรถยนต์", category: "สมรรถนะวิชาชีพเฉพาะ", credits: "2", theory_hours: "1", practice_hours: "3", hours_per_week: "", learning_type: "", sessions_per_week: "", hours_per_session: "", requires_consecutive: "", min_consecutive_hours: "", preferred_consecutive_hours: "", department_id: "ช่างยนต์", required_room_type: "", required_equipment: "", requires_room: "true", special_conditions: "", room_codes: "AUT-02" }],
    display: (r) => `${r.code ?? ""} ${r.name ?? ""}`,
  },
  student_groups: {
    key: "student_groups",
    table: "student_groups",
    label: "กลุ่มเรียน",
    icon: "Users",
    description: "กลุ่มเรียน จำนวนผู้เรียน แผนการเรียน และพื้นที่กิจกรรม",
    naturalKey: ["code"],
    orderBy: "code",
    importable: true,
    template: "student_groups_template.csv",
    fields: [
      { key: "code", label: "รหัสกลุ่ม", type: "text", required: true, table: true, aliases: ["group_code", "รหัสกลุ่มเรียน"] },
      { key: "name", label: "ชื่อกลุ่ม", type: "text", table: true, aliases: ["group_name", "ชื่อกลุ่มเรียน"], help: "เว้นว่างได้ ระบบตั้งชื่อจากสาขา/ชั้นปี/กลุ่ม" },
      { key: "department_id", label: "แผนก/สาขาวิชา", type: "ref", ref: ref("departments", ["name", "code"], true), table: true, aliases: ["สาขาวิชา", "department", "แผนก"] },
      { key: "level", label: "ระดับชั้น", type: "text", table: true, aliases: ["ชั้นปี ปวช.", "ชั้นปี", "ระดับชั้น"] },
      { key: "group_no", label: "กลุ่มที่", type: "int", aliases: ["กลุ่มที่"] },
      { key: "size", label: "จำนวนสมาชิก", type: "int", required: true, min: 0, table: true, aliases: ["จำนวนผู้เรียน (คน)", "จำนวนผู้เรียน", "จำนวนสมาชิก"] },
      { key: "plan_code", label: "แผนการเรียน", type: "text", table: true, aliases: ["แผ่นงานแผนการเรียน", "แผนการเรียน"] },
      { key: "activity_room_id", label: "พื้นที่กิจกรรม", type: "ref", ref: ref("classrooms", ["code"]), aliases: ["รหัสพื้นที่กิจกรรม", "activity_room"] },
      { key: "advisor_teacher_id", label: "ครูที่ปรึกษา", type: "ref", ref: ref("teachers", ["code"]), aliases: ["advisor", "ครูที่ปรึกษา"] },
    ],
    sample: [{ code: "692010101", name: "", department_id: "ช่างยนต์", level: "1", group_no: "1", size: "18", plan_code: "ชย.1", activity_room_id: "ACT-01", advisor_teacher_id: "" }],
    display: (r) => `${r.code ?? ""} ${r.name ?? ""}`,
  },
  students: {
    key: "students",
    table: "students",
    label: "นักเรียน",
    icon: "GraduationCap",
    description: "นักเรียนรายบุคคลและกลุ่มเรียน (ใช้สร้างบัญชีเข้าระบบ)",
    naturalKey: ["code"],
    orderBy: "code",
    importable: true,
    template: "students_template.csv",
    fields: [
      { key: "code", label: "รหัสนักเรียน", type: "text", required: true, table: true, aliases: ["student_code", "รหัสนักเรียน", "รหัสนักศึกษา"] },
      { key: "full_name", label: "ชื่อ-นามสกุล", type: "text", required: true, table: true, aliases: ["name", "ชื่อ-นามสกุล", "ชื่อ"] },
      { key: "department_id", label: "แผนก", type: "ref", ref: ref("departments", ["name", "code"], true), aliases: ["department", "แผนก", "สาขาวิชา"] },
      { key: "level", label: "ระดับชั้น", type: "text", table: true, aliases: ["ระดับชั้น", "ชั้นปี"] },
      { key: "group_id", label: "กลุ่มเรียน", type: "ref", ref: ref("student_groups", ["code"]), table: true, aliases: ["group_code", "กลุ่มเรียน", "รหัสกลุ่มเรียน"] },
      { key: "academic_year", label: "ปีการศึกษา", type: "int", aliases: ["ปีการศึกษา"] },
      { key: "semester", label: "ภาคเรียน", type: "int", min: 1, max: 3, aliases: ["ภาคเรียน"] },
      { key: "email", label: "อีเมล", type: "text" },
    ],
    sample: [{ code: "6920101001", full_name: "ด.ช. ตัวอย่าง ใจดี", department_id: "ช่างยนต์", level: "ปวช.1", group_id: "692010101", academic_year: "2569", semester: "2", email: "" }],
    display: (r) => `${r.code ?? ""} ${r.full_name ?? ""}`,
  },
  course_sections: {
    key: "course_sections",
    table: "course_sections",
    label: "กลุ่มการสอน",
    icon: "Layers",
    description: "รายวิชาที่เปิดสอนให้แต่ละกลุ่มเรียนในภาคเรียน (หน่วยที่นำไปจัดตาราง)",
    naturalKey: ["term_id", "subject_id", "group_id", "section_code"],
    orderBy: "section_code",
    termScoped: true,
    importable: true,
    template: "course_sections_template.csv",
    fields: [
      { key: "subject_id", label: "รายวิชา", type: "ref", ref: ref("subjects", ["code"]), required: true, table: true, aliases: ["subject_code", "รหัสวิชา", "คีย์รายวิชา"] },
      { key: "group_id", label: "กลุ่มเรียน", type: "ref", ref: ref("student_groups", ["code"]), table: true, aliases: ["group_code", "รหัสกลุ่มเรียน", "กลุ่มเรียน"] },
      { key: "section_code", label: "ตอนเรียน", type: "text", default: "1", table: true, aliases: ["section"] },
      { key: "teacher_id", label: "ครูผู้สอน (กำหนดตายตัว)", type: "ref", ref: ref("teachers", ["code"]), table: true, aliases: ["teacher_code", "รหัสครู"], help: "เว้นว่างให้ระบบเลือกครูที่มีคุณสมบัติและสมดุลภาระงาน" },
      { key: "classroom_id", label: "ห้อง (กำหนดตายตัว)", type: "ref", ref: ref("classrooms", ["code"]), aliases: ["room_code", "รหัสห้อง"] },
      { key: "expected_size", label: "จำนวนผู้เรียน", type: "int", min: 0 },
      { key: "notes", label: "หมายเหตุ", type: "text" },
    ],
    sample: [{ subject_id: "20101-2004", group_id: "692010101", section_code: "1", teacher_id: "", classroom_id: "", expected_size: "", notes: "" }],
    display: (r) => String(r.section_code ?? ""),
  },
  enrollments: {
    key: "enrollments",
    table: "enrollments",
    label: "การลงทะเบียน",
    icon: "ClipboardList",
    description: "การลงทะเบียนรายบุคคลเพิ่มเติม (เช่น วิชาเลือก/เรียนซ้ำ) ใช้ตรวจการชนรายนักเรียน",
    naturalKey: ["student_id", "section_id"],
    orderBy: "created_at",
    importable: true,
    template: "enrollments_template.csv",
    fields: [
      { key: "student_id", label: "นักเรียน", type: "ref", ref: ref("students", ["code"]), required: true, table: true, aliases: ["student_code", "รหัสนักเรียน"] },
      { key: "section_id", label: "กลุ่มการสอน", type: "ref", ref: ref("course_sections", ["code"]), required: true, table: true, help: "นำเข้าด้วย subject_code + group_code (+ section_code)" },
      { key: "subject_code", label: "รหัสวิชา", type: "text", virtual: true, aliases: ["รหัสวิชา", "คีย์รายวิชา"] },
      { key: "group_code", label: "กลุ่มเรียนของรายวิชา", type: "text", virtual: true, aliases: ["รหัสกลุ่มเรียน"] },
      { key: "section_code", label: "ตอนเรียน", type: "text", virtual: true, aliases: ["section"] },
    ],
    sample: [{ student_id: "6920101001", subject_code: "20000-1102", group_code: "692010102", section_code: "1" }],
    display: (r) => String(r.id ?? ""),
  },
  teacher_subjects: {
    key: "teacher_subjects",
    table: "teacher_subjects",
    label: "รายวิชาที่ครูสอนได้",
    icon: "BadgeCheck",
    description: "คุณสมบัติการสอน: ครูคนใดสอนวิชาใดได้ (และสำหรับแผนการเรียนใด)",
    naturalKey: ["teacher_id", "subject_id"],
    orderBy: "teacher_id",
    importable: true,
    template: "teacher_subjects_template.csv",
    fields: [
      { key: "teacher_id", label: "ครู", type: "ref", ref: ref("teachers", ["code"]), required: true, table: true, aliases: ["teacher_code", "รหัสครู"] },
      { key: "subject_id", label: "รายวิชา", type: "ref", ref: ref("subjects", ["code"]), required: true, table: true, aliases: ["subject_code", "คีย์รายวิชา", "รหัสวิชา"] },
      { key: "plan_codes", label: "แผนการเรียนที่สอนได้ (ว่าง = ทุกแผน)", type: "list", table: true, aliases: ["แผนที่สอนได้", "plans"] },
      { key: "preference", label: "ความถนัด (1–5)", type: "int", default: 3, min: 1, max: 5 },
    ],
    sample: [{ teacher_id: "GEN-01", subject_id: "20000-1401", plan_codes: "ชย.1", preference: "3" }],
    display: (r) => String(r.id ?? ""),
  },
  subject_rooms: {
    key: "subject_rooms",
    table: "subject_rooms",
    label: "ห้องที่ใช้ได้ของรายวิชา",
    icon: "MapPin",
    description: "รายการห้อง/พื้นที่ที่แต่ละวิชาใช้ได้ (ว่าง = ใช้ห้องใดก็ได้ที่ตรงเงื่อนไข)",
    naturalKey: ["subject_id", "classroom_id"],
    orderBy: "subject_id",
    importable: true,
    template: "subject_rooms_template.csv",
    fields: [
      { key: "subject_id", label: "รายวิชา", type: "ref", ref: ref("subjects", ["code"]), required: true, table: true, aliases: ["subject_code", "คีย์รายวิชา"] },
      { key: "classroom_id", label: "ห้อง", type: "ref", ref: ref("classrooms", ["code"]), required: true, table: true, aliases: ["room_code", "รหัสห้อง"] },
    ],
    sample: [{ subject_id: "20000-1102", classroom_id: "GEN-01" }],
    display: (r) => String(r.id ?? ""),
  },
  study_plan_items: {
    key: "study_plan_items",
    table: "study_plan_items",
    label: "แผนการเรียน",
    icon: "ListChecks",
    description: "รายวิชาตามแผนการเรียนในแต่ละภาคเรียน ระบบใช้สร้างกลุ่มการสอนให้ทุกกลุ่มเรียนที่ใช้แผนนั้น",
    naturalKey: ["plan_code", "term_id", "subject_id"],
    orderBy: "plan_code",
    termScoped: true,
    importable: true,
    template: "study_plans_template.csv",
    fields: [
      { key: "plan_code", label: "แผนการเรียน", type: "text", required: true, table: true, aliases: ["แผ่นงานแผนการเรียน"] },
      { key: "subject_id", label: "รายวิชา", type: "ref", ref: ref("subjects", ["code"]), required: true, table: true, aliases: ["คีย์รายวิชา", "subject_code"] },
      { key: "department_id", label: "สาขาวิชา", type: "ref", ref: ref("departments", ["name", "code"], true), table: true, aliases: ["สาขาวิชา"] },
      { key: "level", label: "ชั้นปี", type: "text", table: true, aliases: ["ชั้นปี ปวช."] },
      { key: "semester", label: "ภาคเรียน", type: "int", virtual: true, aliases: ["ภาคเรียน"] },
      { key: "academic_year", label: "ปีการศึกษา", type: "int", virtual: true, aliases: ["ปีการศึกษา"] },
    ],
    sample: [{ plan_code: "ชย.1", subject_id: "20000-1102", department_id: "ช่างยนต์", level: "1", semester: "2", academic_year: "2569" }],
    display: (r) => String(r.plan_code ?? ""),
  },
  time_slots: {
    key: "time_slots",
    table: "time_slots",
    label: "คาบเวลา",
    icon: "Clock",
    description: "คาบเรียน ช่วงพัก และช่วงเวลาห้ามจัดของแต่ละวัน (ความยาวคาบต่างกันได้)",
    naturalKey: ["term_id", "day_of_week", "period_no"],
    orderBy: "day_of_week",
    termScoped: true,
    importable: true,
    template: "time_slots_template.csv",
    fields: [
      { key: "day_of_week", label: "วัน", type: "enum", options: DAY_OPTIONS, required: true, table: true, aliases: ["day", "วัน"] },
      { key: "period_no", label: "คาบที่", type: "int", required: true, table: true, aliases: ["period", "คาบ"] },
      { key: "start_time", label: "เวลาเริ่ม", type: "time", required: true, table: true, aliases: ["start", "เริ่ม"] },
      { key: "end_time", label: "เวลาสิ้นสุด", type: "time", required: true, table: true, aliases: ["end", "สิ้นสุด"] },
      { key: "kind", label: "ประเภท", type: "enum", default: "teach", table: true, options: [{ value: "teach", label: "คาบเรียน" }, { value: "break", label: "พัก" }, { value: "blocked", label: "ห้ามจัด" }, { value: "special", label: "ช่วงพิเศษ" }] },
      { key: "label", label: "ป้ายกำกับ", type: "text", table: true },
    ],
    sample: [{ day_of_week: "1", period_no: "1", start_time: "08:00", end_time: "09:00", kind: "teach", label: "" }],
    display: (r) => `${r.day_of_week}-${r.period_no}`,
  },
  teacher_availability: {
    key: "teacher_availability",
    table: "teacher_availability",
    label: "เวลาไม่สะดวกของครู",
    icon: "CalendarX",
    description: "ช่วงเวลาที่ครูไม่สะดวกสอน (คำขอจากครูต้องอนุมัติก่อนใช้)",
    naturalKey: [],
    orderBy: "created_at",
    importable: true,
    template: "teacher_availability_template.csv",
    fields: [
      { key: "teacher_id", label: "ครู", type: "ref", ref: ref("teachers", ["code"]), required: true, table: true, aliases: ["teacher_code", "รหัสครู"] },
      { key: "day_of_week", label: "วัน", type: "enum", options: DAY_OPTIONS, required: true, table: true },
      { key: "start_time", label: "ตั้งแต่", type: "time", required: true, table: true },
      { key: "end_time", label: "ถึง", type: "time", required: true, table: true },
      { key: "reason", label: "เหตุผล", type: "text", table: true },
      { key: "status", label: "สถานะ", type: "enum", default: "approved", table: true, options: [{ value: "pending", label: "รออนุมัติ" }, { value: "approved", label: "อนุมัติ" }, { value: "rejected", label: "ไม่อนุมัติ" }] },
    ],
    sample: [{ teacher_id: "GEN-01", day_of_week: "5", start_time: "13:00", end_time: "17:00", reason: "ประชุม", status: "approved" }],
    display: (r) => String(r.id ?? ""),
  },
  academic_terms: {
    key: "academic_terms",
    table: "academic_terms",
    label: "ภาคเรียน",
    icon: "CalendarDays",
    description: "ปีการศึกษาและภาคเรียน (เลือกภาคเรียนปัจจุบันได้หนึ่งภาค)",
    naturalKey: ["academic_year", "semester"],
    orderBy: "academic_year",
    importable: false,
    fields: [
      { key: "academic_year", label: "ปีการศึกษา", type: "int", required: true, min: 2400, max: 2700, table: true },
      { key: "semester", label: "ภาคเรียน", type: "int", required: true, min: 1, max: 3, table: true },
      { key: "start_date", label: "วันเริ่ม", type: "text", table: true, help: "YYYY-MM-DD" },
      { key: "end_date", label: "วันสิ้นสุด", type: "text", table: true },
      { key: "is_current", label: "ภาคเรียนปัจจุบัน", type: "bool", default: false, table: true },
    ],
    display: (r) => `${r.semester}/${r.academic_year}`,
  },
};

export const ENTITY_ORDER: EntityKey[] = [
  "departments",
  "buildings",
  "classrooms",
  "teachers",
  "subjects",
  "teacher_subjects",
  "subject_rooms",
  "student_groups",
  "students",
  "study_plan_items",
  "course_sections",
  "enrollments",
  "time_slots",
  "teacher_availability",
  "academic_terms",
];

/** Import order for multi-file packages (references first). */
export const IMPORT_ORDER: EntityKey[] = ["departments", "buildings", "classrooms", "teachers", "subjects", "teacher_subjects", "subject_rooms", "student_groups", "students", "study_plan_items", "course_sections", "enrollments", "time_slots", "teacher_availability"];

export function getEntity(key: string): EntityDef | null {
  return (ENTITIES as Record<string, EntityDef>)[key] ?? null;
}

const norm = (s: string) => s.replace(/^﻿/, "").trim().toLowerCase().replace(/\s+/g, " ");

/** Auto-map file headers to entity fields using keys, labels and aliases. */
export function autoMap(def: EntityDef, headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  for (const f of def.fields) {
    const names = [f.key, f.label, ...(f.aliases ?? [])].map(norm);
    const h = headers.find((x) => !used.has(x) && names.includes(norm(x)));
    if (h) {
      mapping[f.key] = h;
      used.add(h);
    }
  }
  return mapping;
}

/** Guess which entity a file is for, by header overlap. */
export function detectEntity(headers: string[], fileName = ""): EntityKey | null {
  const fn = fileName.toLowerCase();
  const byName: [RegExp, EntityKey][] = [
    [/teacher_courses|teacher_subjects/, "teacher_subjects"],
    [/course_rooms|subject_rooms/, "subject_rooms"],
    [/study_plan/, "study_plan_items"],
    [/teacher_availability/, "teacher_availability"],
    [/teachers?[_.]/, "teachers"],
    [/courses|subjects/, "subjects"],
    [/student_groups|groups/, "student_groups"],
    [/students/, "students"],
    [/rooms|classrooms/, "classrooms"],
    [/enrollments/, "enrollments"],
    [/course_sections|sections/, "course_sections"],
    [/time_slots/, "time_slots"],
    [/buildings/, "buildings"],
    [/departments/, "departments"],
  ];
  for (const [re, k] of byName) if (re.test(fn)) return k;
  // By headers alone: every required column must be present; then prefer the entity that explains most headers,
  // and among equals the most specific one (fewest fields). Subjects additionally need an hours column.
  let best: EntityKey | null = null;
  let bestScore = -Infinity;
  for (const k of IMPORT_ORDER) {
    const def = ENTITIES[k];
    const m = autoMap(def, headers);
    const required = def.fields.filter((f) => f.required && !(k === "enrollments" && f.key === "section_id") && !(k === "subjects" && f.key === "hours_per_week"));
    const missing = required.filter((f) => !m[f.key]).length;
    if (k === "subjects" && !m.theory_hours && !m.practice_hours && !m.hours_per_week) continue;
    const matched = Object.keys(m).length;
    if (!matched) continue;
    // a study-plan sheet repeats the subject columns; its plan + term columns decide it
    const signature = k === "study_plan_items" && m.plan_code && (m.semester || m.academic_year) ? 3 : 0;
    const score = (missing ? -10 * missing : 0) + matched / Math.max(1, headers.length) * 5 + (required.length ? 1 : 0) + signature - def.fields.length / 100;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}
