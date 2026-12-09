# Deploy ขึ้น Vercel

1. Push โฟลเดอร์โปรเจกต์ขึ้น GitHub (repository แบบ private ก็ได้) — `.env.local` ถูก ignore แล้ว
2. https://vercel.com/new → Import repository → Framework: **Next.js** (ตรวจพบอัตโนมัติ)
3. **Environment Variables** (Production + Preview):
   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon/publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role/secret key (**ไม่ใส่ NEXT_PUBLIC_**) |
4. **Deploy** → ได้ URL เช่น `https://timetable-xxx.vercel.app`
5. กลับไป Supabase → Authentication → URL Configuration → ตั้ง **Site URL** เป็น URL นี้
6. เปิด URL → เข้าสู่ระบบด้วยบัญชีผู้ดูแล

## หมายเหตุสำคัญ
- **เวลาประมวลผล:** API จัดตาราง (`/api/schedule/generate`) ตั้ง `maxDuration = 60` วินาที และอัลกอริทึมมีงบเวลา (ค่าเริ่มต้น 40 วินาที ปรับได้ในหน้า ตั้งค่าเงื่อนไข) ข้อมูลจริง 2/2569 ใช้ ~1 วินาที; ข้อมูลขนาด 4 เท่าใช้ ~2 วินาที/ตัวเลือก ถ้าสถานศึกษาใหญ่มากและใช้แผน Hobby ให้ลดจำนวนตัวเลือกหรือจัดทีละแผนก (หน้า Filter)
- **ฟอนต์ไทยใน PDF** อยู่ที่ `assets/fonts/` และถูกรวมเข้า function ด้วย `outputFileTracingIncludes` ใน `next.config.ts` ไม่ต้องตั้งค่าเพิ่ม
- Runtime ของ API ที่ใช้ PDF/Excel เป็น Node.js (ไม่ใช่ Edge)
- Region: ตั้ง Function Region ให้ใกล้ Supabase (Project Settings → Functions) เพื่อลดเวลาตอบสนอง

## ตรวจหลัง Deploy
```bash
E2E_BASE_URL=https://<your-app>.vercel.app E2E_PASSWORD=<DEMO_PASSWORD> npx playwright test
```
ชุด E2E จะ: ทดสอบสิทธิ์ → นำเข้า → จัดตาราง → เผยแพร่ → ส่งออก PDF/Excel/CSV → เข้าเป็นครูและนักเรียน (จะสร้างรอบจัดตารางใหม่และเผยแพร่ตัวเลือกที่ดีที่สุด)
