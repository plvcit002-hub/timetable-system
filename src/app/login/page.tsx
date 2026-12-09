import { redirect } from "next/navigation";
import { getSession, homeFor } from "@/lib/auth";
import { LoginForm } from "./form";

export const metadata = { title: "เข้าสู่ระบบ" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const s = await getSession().catch(() => null);
  if (s) redirect(homeFor(s.role));
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-primary to-primary-dark p-12 text-white lg:flex">
        <div className="text-lg font-semibold">ระบบจัดตารางสอนอัตโนมัติ</div>
        <div>
          <h1 className="text-4xl font-bold leading-tight">จัดตารางสอนที่ไม่ชนกัน<br />และสมดุลภาระงานครู</h1>
          <p className="mt-4 max-w-md text-white/85">ระบบใช้ Constraint Satisfaction ร่วมกับ Simulated Annealing ตรวจสอบข้อบังคับทุกข้อก่อนเผยแพร่ ลดคาบว่าง ลดการเปลี่ยนอาคาร และส่งออก PDF ภาษาไทยหนึ่งหน้าต่อตาราง</p>
        </div>
        <div className="text-sm text-white/70">สำหรับผู้ดูแลระบบ • ครูผู้สอน • นักเรียน</div>
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10" />
        <div className="absolute -bottom-32 right-10 h-72 w-72 rounded-full bg-white/10" />
      </div>
      <div className="flex items-center justify-center p-6">
        <LoginForm />
      </div>
    </div>
  );
}
