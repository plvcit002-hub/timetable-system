# ตั้งค่า Supabase

## 1. สร้างโปรเจกต์
1. เข้า https://supabase.com → **New project** → ตั้งชื่อ, รหัสผ่านฐานข้อมูล, เลือก Region ใกล้ผู้ใช้ (เช่น Singapore)
2. รอสร้างเสร็จ (~2 นาที)

## 2. สร้างตารางและข้อมูลตั้งต้น
**วิธีที่ 1 (ง่ายที่สุด) – SQL Editor**
1. เมนู **SQL Editor** → **New query**
2. เปิดไฟล์ `supabase/setup_all.sql` คัดลอกทั้งหมดไปวาง → **Run**
   ไฟล์นี้รวม `migrations/20261209000001_schema.sql`, `migrations/20261209000002_security.sql` และ `seed.sql` (เงื่อนไขเริ่มต้น, ภาคเรียน 2/2569, คาบเวลา, ข้อมูลจริง 23 ครู / 62 วิชา / 11 กลุ่ม / 25 ห้อง / 144 นักเรียน)
3. รันซ้ำได้อย่างปลอดภัย (ทุกคำสั่งเป็น upsert/if not exists)

**วิธีที่ 2 – Supabase CLI**
```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push            # รัน migrations
psql "<connection string>" -f supabase/seed.sql
```

> ต้องการเริ่มจากฐานข้อมูลว่าง (นำเข้าข้อมูลเองผ่านหน้าเว็บ)? รันเฉพาะไฟล์ใน `supabase/migrations/` แล้วรันเฉพาะส่วน “constraint registry” ของ `seed.sql` (บรรทัดต้นไฟล์จนถึง `academic term`) หรือสร้างภาคเรียน/คาบเวลาในหน้า **ตั้งค่าเงื่อนไข**

## 3. คีย์ที่ต้องใช้
**Project Settings → API** (หรือ **API Keys**)
| ค่า | ใช้ที่ | หมายเหตุ |
|---|---|---|
| Project URL | `NEXT_PUBLIC_SUPABASE_URL` | เปิดเผยได้ |
| anon / publishable key | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | เปิดเผยได้ ทุกคำขอถูกจำกัดด้วย RLS |
| service_role / secret key | `SUPABASE_SERVICE_ROLE_KEY` | **ลับ** ใช้เฉพาะฝั่งเซิร์ฟเวอร์ (สร้างบัญชีผู้ใช้) ห้ามใส่ `NEXT_PUBLIC_` ห้าม commit |

## 4. บัญชี Demo
```bash
cp .env.example .env.local      # ใส่ 3 ค่าข้างบน + DEMO_PASSWORD
npm install
npm run seed:users
```
ได้บัญชี `admin@ / teacher@ / student@demo.timetable.local` (รายละเอียดใน README)
ทางเลือก: รัน `supabase/demo_users.sql` ใน SQL Editor (รหัสผ่าน `Demo@2569`) แล้วเปลี่ยนรหัสผ่านทันที

## 5. Auth
- **Authentication → Providers → Email**: เปิดใช้ (ค่าเริ่มต้น)
- **ปิดการสมัครเอง** (Authentication → Sign In / Providers → *Allow new users to sign up* = off) — บัญชีถูกสร้างโดยผู้ดูแลในหน้า **บัญชีผู้ใช้** เท่านั้น
- **URL Configuration → Site URL** = URL ของ Vercel
- บทบาท (admin/teacher/student) เก็บใน `app_metadata` ซึ่งผู้ใช้แก้เองไม่ได้ และ trigger `handle_new_user` สร้าง `profiles` ให้อัตโนมัติ

## 6. Storage
migration สร้าง bucket ส่วนตัว `imports` (เก็บไฟล์ต้นฉบับที่นำเข้า) พร้อม policy ให้เฉพาะ admin หากไม่เห็น bucket ให้สร้างเองชื่อ `imports` แบบ Private — ระบบยังนำเข้าได้แม้ไม่มี bucket

## 7. ความปลอดภัย (สรุป)
- เปิด RLS ทุกตาราง; anon ไม่มีสิทธิ์อ่านใด ๆ
- admin: ทุกอย่าง · ครู: อ่านข้อมูลอ้างอิง, ตารางที่เผยแพร่, นักเรียนในกลุ่มที่ตนสอน, ส่งคำขอเวลาไม่สะดวก (สถานะ pending) · นักเรียน: เฉพาะข้อมูลตนเองและตารางที่เผยแพร่
- trigger `guard_schedule_publish` ปฏิเสธการเผยแพร่ตารางที่ `feasible=false` หรือมี hard violation/คาบที่จัดไม่ได้ — แม้เรียกฐานข้อมูลตรง
- ทดสอบ RLS ในเครื่องได้ด้วย `supabase/tests/rls_check.sql` (ดู docs/TEST_RESULTS.md)

## 8. Backup / Restore
- แผน Pro ขึ้นไป: Daily backups / PITR ใน **Database → Backups**
- ทุกแผน: `pg_dump "<connection string>" -Fc -f timetable.dump` (ตั้ง cron รายวัน) และกู้คืนด้วย `pg_restore -d "<connection string>" --clean timetable.dump`
- ส่งออกข้อมูลรายตารางเป็น CSV ได้จาก Table Editor; ตารางสอนแต่ละรอบเก็บถาวรในตาราง `schedules`/`schedule_items` (สถานะ archived) ไม่ถูกลบ
