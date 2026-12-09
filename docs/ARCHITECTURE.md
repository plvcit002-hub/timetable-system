# สถาปัตยกรรมระบบ

```
Browser (React 19, Tailwind)            Vercel (Next.js 16, Node runtime)                       Supabase
─────────────────────────────           ─────────────────────────────────────                    ─────────────────────
หน้า admin / teacher / student  ──►  Server Components (อ่านข้อมูลด้วย session ผู้ใช้) ──RLS──►  Postgres (23 ตาราง)
Import wizard / Generate wizard ──►  API routes /api/** (ตรวจสิทธิ์ทุกเส้น)          ──RLS──►  Auth (email/password)
                                      ├ schedule/generate  → scheduler (CSP+SA) + validator    Storage (bucket imports)
                                      ├ export/pdf|xlsx|csv → pdfkit + Sarabun / exceljs
                                      └ users             → Auth Admin API (service role, server only)
```

## หลักความปลอดภัย
- ไม่มี service role key ในฝั่ง browser: ใช้ใน `createAdminClient()` (ไฟล์ `server-only`) เฉพาะ `/api/users`
- ทุก API เรียก `apiRequire(role)` (401/403) และทุก query ใช้ session ของผู้ใช้ → RLS บังคับซ้ำที่ฐานข้อมูล
- บทบาทอยู่ใน `app_metadata` (ผู้ใช้แก้ไม่ได้) → `profiles.role`; ฟังก์ชัน `security definer`: `is_admin()`, `current_teacher_id()`, `current_student_id()`, `teacher_group_ids()`
- `src/proxy.ts` รีเฟรช session และส่งผู้ใช้ที่ไม่ได้เข้าสู่ระบบไปหน้า /login; layout ของแต่ละบทบาทเรียก `requireRole()`
- ข้อมูลสำคัญเก็บในฐานข้อมูลเท่านั้น (ไม่ใช้ localStorage)
- การเผยแพร่ป้องกัน 2 ชั้น: API ตรวจซ้ำกับข้อมูลปัจจุบัน + trigger `guard_schedule_publish`
- ทุกการแก้ไขข้อมูล/นำเข้า/เผยแพร่ บันทึก `audit_logs`

## ฐานข้อมูล (supabase/migrations)
| ตาราง | หน้าที่ |
|---|---|
| departments, buildings, classrooms | แผนก, อาคาร (พิกัด), ห้อง (ประเภท, ความจุ, อุปกรณ์) |
| teachers, teacher_subjects, teacher_availability | ครู, คุณสมบัติ (+แผนการเรียนที่สอนได้), เวลาไม่สะดวก (pending/approved/rejected) |
| subjects, subject_rooms | รายวิชา (ทฤษฎี/ปฏิบัติ, บล็อกต่อเนื่อง), ห้องที่ใช้ได้ |
| student_groups, students, enrollments | กลุ่มเรียน (แผนการเรียน, พื้นที่กิจกรรม), นักเรียน, ลงทะเบียนรายบุคคล |
| academic_terms, time_slots, study_plan_items, course_sections | ภาคเรียน, คาบเวลา, แผนการเรียน, กลุ่มการสอน |
| scheduling_constraints, app_settings | ทะเบียนเงื่อนไข (hard/soft, น้ำหนัก, พารามิเตอร์), ค่าระบบ |
| schedule_runs, schedules, schedule_items | รอบประมวลผล, ตัวเลือกตาราง (คะแนน, หลักฐาน, สถานะ draft/saved/published/archived), คาบเรียน |
| import_jobs, audit_logs, profiles | ประวัตินำเข้า, บันทึกการเปลี่ยนแปลง, ผู้ใช้/บทบาท |

## การไหลของข้อมูลเมื่อจัดตาราง
`loadRaw()` → `buildProblem(scope)` (แยกในขอบเขต/นอกขอบเขต; นอกขอบเขต = คาบล็อกจากตารางที่เผยแพร่) → `generate()` ส่ง progress เป็น NDJSON stream → `persistRun()` บันทึก run + ทุกตัวเลือก + หลักฐาน → ผู้ดูแลเปรียบเทียบและเผยแพร่

## ขยายระบบ
- ฟิลด์ใหม่: เพิ่มใน `src/lib/entities.ts` (ฟอร์ม ตาราง Template และการนำเข้าตามอัตโนมัติ) + migration
- เงื่อนไขใหม่: แถวใน `scheduling_constraints` + กฎใน `penalty.ts` (soft) หรือ `model.ts`/`state.ts` + `validator.ts` (hard)
- ภาคเรียนใหม่: เพิ่มใน จัดการข้อมูล → ภาคเรียน, สร้างคาบเวลา, นำเข้าแผนการเรียน แล้วจัดตาราง
