# ระบบจัดตารางสอนอัตโนมัติ (Automated Timetable Scheduling System)

ระบบจัดตารางสอนสำหรับสถานศึกษาอาชีวะ/มัธยม ที่ใช้งานได้จริง: นำเข้าข้อมูลจาก CSV/Excel → ตรวจสอบทุกแถว → จัดตารางอัตโนมัติด้วย **CSP + Simulated Annealing** บนเซิร์ฟเวอร์ → ตรวจข้อบังคับซ้ำโดยตัวตรวจอิสระ → เปรียบเทียบตัวเลือก → เผยแพร่ → ครู/นักเรียนดูตารางของตนและดาวน์โหลด PDF ภาษาไทย **1 หน้าต่อ 1 ตาราง**

- **Stack:** Next.js 16 (App Router) · TypeScript · React 19 · Tailwind CSS v4 · shadcn/ui-style components · Lucide · Supabase (Postgres, Auth, RLS, Storage) · Vercel
- **ข้อมูลตัวอย่าง:** ชุดข้อมูลจริงอาชีวศึกษา ภาคเรียน 2/2569 (ครู 23, รายวิชา 62, กลุ่มเรียน 11, ห้อง 25, 342 ชม./สัปดาห์) อยู่ใน `samples/vocational/` และถูกแปลงเป็น `supabase/seed.sql` แล้ว

## เริ่มต้นอย่างเร็ว (Deploy เอง ~20 นาที)

1. สร้างโปรเจกต์ Supabase → เปิด **SQL Editor** → วางและรันไฟล์ `supabase/setup_all.sql` (รวม migrations + ข้อมูลตั้งต้น) → ดู [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)
2. สร้างบัญชี Demo: `npm run seed:users` (หรือรัน `supabase/demo_users.sql` ใน SQL Editor)
3. Deploy ขึ้น Vercel พร้อม Environment Variables 3 ตัว → ดู [docs/VERCEL_DEPLOY.md](docs/VERCEL_DEPLOY.md)
4. เข้าสู่ระบบด้วยบัญชีผู้ดูแล → **จัดตารางอัตโนมัติ** → Generate → เผยแพร่

## บัญชีทดสอบ (สร้างโดย `npm run seed:users`)

| บทบาท | อีเมล | ผูกกับข้อมูล |
|---|---|---|
| ผู้ดูแลระบบ | `admin@demo.timetable.local` | – |
| ครู | `teacher@demo.timetable.local` | AUT-01 วรเชษฐ์ พูนทรัพย์ (แผนกช่างยนต์) |
| นักเรียน | `student@demo.timetable.local` | 69201010101 (กลุ่ม 692010101 ช่างยนต์ ปวช.1/1) |

รหัสผ่าน = ค่า `DEMO_PASSWORD` ที่คุณตั้งใน `.env.local` (ค่าเริ่มต้นในตัวอย่างคือ `Demo@2569` — **ควรเปลี่ยนก่อนใช้งานจริง**)

## รันบนเครื่อง

```bash
npm install
cp .env.example .env.local      # ใส่ค่าจาก Supabase → Project Settings → API
npm run dev                     # http://localhost:3000
```

| คำสั่ง | ทำอะไร |
|---|---|
| `npm run dev` / `build` / `start` | รัน/บิลด์ Next.js |
| `npm run typecheck` | ตรวจ TypeScript |
| `npm test` | ชุดทดสอบ 48 รายการ (constraint, optimization, import, PDF) |
| `npx playwright test` | ทดสอบ E2E กับระบบที่รันอยู่ (`E2E_BASE_URL`) |
| `npm run build:seed [โฟลเดอร์CSV]` | สร้าง `supabase/seed.sql` ใหม่จากไฟล์ CSV รูปแบบเดียวกับชุดข้อมูลจริง |
| `npm run build:samples` | สร้างชุดตัวอย่าง small/medium/large และ Template ใน `public/` |
| `npm run seed:users` | สร้าง/อัปเดตบัญชี Demo ผ่าน Supabase Admin API |

## เอกสาร

| เอกสาร | เนื้อหา |
|---|---|
| [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) | ตั้งค่า Supabase, SQL, RLS, Storage, บัญชี Demo, Backup |
| [docs/VERCEL_DEPLOY.md](docs/VERCEL_DEPLOY.md) | Deploy ขึ้น Vercel และ Environment Variables |
| [docs/IMPORT_GUIDE.md](docs/IMPORT_GUIDE.md) | รูปแบบไฟล์, Template, ลำดับการนำเข้า, การแก้ข้อผิดพลาด |
| [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) | คู่มือผู้ดูแลระบบ (ข้อมูล → เงื่อนไข → จัดตาราง → เผยแพร่ → รายงาน) |
| [docs/TEACHER_GUIDE.md](docs/TEACHER_GUIDE.md) | คู่มือครู |
| [docs/STUDENT_GUIDE.md](docs/STUDENT_GUIDE.md) | คู่มือนักเรียน |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | สถาปัตยกรรม, ฐานข้อมูล, ความปลอดภัย, โครงสร้างโปรเจกต์ |
| [docs/ALGORITHM.md](docs/ALGORITHM.md) | แบบจำลองข้อจำกัด ลำดับความสำคัญ สูตรคะแนน และอัลกอริทึม |
| [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) | ผลการทดสอบล่าสุด |

## โครงสร้างโปรเจกต์ (ย่อ)

```
src/
  app/                 หน้าเว็บ (admin / teacher / student / login) และ API routes (src/app/api/**)
  components/          UI (ui/), ตาราง (timetable/), กราฟ, เมนู
  lib/scheduler/       อัลกอริทึมจัดตาราง: model, state, penalty, engine, validator (รันบนเซิร์ฟเวอร์เท่านั้น)
  lib/import/          อ่านไฟล์ CSV/XLSX/JSON, ตรวจสอบทุกแถว, บันทึก
  lib/pdf/, lib/export PDF ภาษาไทย 1 หน้า/ตาราง, Excel, CSV
  lib/data/            โหลดข้อมูล, สร้างโจทย์, บันทึกผล, วิเคราะห์
  lib/entities.ts      ทะเบียนข้อมูลทุกประเภท (ฟิลด์, ชื่อคอลัมน์ไทย, Template)
  proxy.ts             รีเฟรช session และบังคับเข้าสู่ระบบ
supabase/
  migrations/          schema + security (RLS, triggers)
  seed.sql             ข้อมูลจริง 2/2569 + เงื่อนไขเริ่มต้น + คาบเวลา
  setup_all.sql        migrations + seed รวมไฟล์เดียวสำหรับ SQL Editor
  demo_users.sql       ทางเลือกสร้างบัญชี Demo ผ่าน SQL
  tests/               สคริปต์ทดสอบ RLS บน Postgres ในเครื่อง
samples/vocational/    ชุดข้อมูลจริงที่ได้รับ (7 ไฟล์)
public/samples/        ชุดตัวอย่าง small / medium / large (8 ไฟล์ต่อชุด)
public/templates/      Template CSV 14 ประเภท
scripts/               build-seed, build-samples, seed-users
tests/                 vitest (หน่วย/ข้อจำกัด/ประสิทธิภาพ/นำเข้า/PDF) และ e2e/ (Playwright)
```
