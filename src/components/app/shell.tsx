"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  LayoutDashboard, Database, Upload, SlidersHorizontal, Wand2, CalendarRange, BarChart3, Users, Settings, LogOut, Menu, X, CalendarClock, GraduationCap, BookOpen, CalendarX, Scale, ListChecks,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";

type Item = { href: string; label: string; icon: React.ComponentType<{ className?: string }> };
const NAV: Record<string, Item[]> = {
  admin: [
    { href: "/admin", label: "แดชบอร์ด", icon: LayoutDashboard },
    { href: "/admin/data", label: "จัดการข้อมูล", icon: Database },
    { href: "/admin/import", label: "นำเข้าข้อมูล", icon: Upload },
    { href: "/admin/settings", label: "ตั้งค่าเงื่อนไข", icon: SlidersHorizontal },
    { href: "/admin/generate", label: "จัดตารางอัตโนมัติ", icon: Wand2 },
    { href: "/admin/schedules", label: "ผลการจัดตาราง", icon: ListChecks },
    { href: "/admin/timetable", label: "ดูตาราง / ส่งออก", icon: CalendarRange },
    { href: "/admin/reports", label: "รายงานและวิเคราะห์", icon: BarChart3 },
    { href: "/admin/users", label: "บัญชีผู้ใช้", icon: Users },
  ],
  teacher: [
    { href: "/teacher", label: "ตารางสอนของฉัน", icon: CalendarClock },
    { href: "/teacher/subjects", label: "รายวิชาและภาระงาน", icon: BookOpen },
    { href: "/teacher/availability", label: "แจ้งเวลาไม่สะดวก", icon: CalendarX },
    { href: "/teacher/workload", label: "ภาระงานในแผนก", icon: Scale },
  ],
  student: [
    { href: "/student", label: "ตารางเรียนของฉัน", icon: GraduationCap },
    { href: "/student/group", label: "ตารางกลุ่มเรียน", icon: Users },
  ],
};
const ROLE_TH: Record<string, string> = { admin: "ผู้ดูแลระบบ", teacher: "ครูผู้สอน", student: "นักเรียน" };

export function AppShell({ role, name, institution, children }: { role: "admin" | "teacher" | "student"; name: string; institution: string; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const items = NAV[role];
  const active = (href: string) => (href === `/${role}` ? path === href : path.startsWith(href));
  const logout = async () => {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  };
  const nav = (
    <nav className="flex flex-col gap-1 p-3">
      {items.map((it) => (
        <Link key={it.href} href={it.href} onClick={() => setOpen(false)} className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors", active(it.href) ? "bg-primary text-white shadow-sm" : "text-slate-600 hover:bg-primary-50 hover:text-primary-dark")}>
          <it.icon className="h-4 w-4" />
          {it.label}
        </Link>
      ))}
    </nav>
  );
  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-border bg-white lg:flex">
        <Brand institution={institution} />
        <div className="flex-1 overflow-y-auto">{nav}</div>
        {role === "admin" && (
          <div className="border-t p-3 text-xs text-muted">
            <Link href="/admin/settings" className="flex items-center gap-2 hover:text-primary-dark">
              <Settings className="h-3.5 w-3.5" /> ตั้งค่าสถานศึกษา
            </Link>
          </div>
        )}
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">
            <div className="flex items-center justify-between pr-3">
              <Brand institution={institution} />
              <button onClick={() => setOpen(false)} aria-label="ปิดเมนู" className="rounded p-1 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-white/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="เปิดเมนู">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 truncate text-sm text-muted">{institution}</div>
          <div className="text-right">
            <div className="text-sm font-semibold text-slate-800">{name}</div>
            <div className="text-xs text-primary-dark">{ROLE_TH[role]}</div>
          </div>
          <button onClick={logout} className="flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50" title="ออกจากระบบ">
            <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">ออกจากระบบ</span>
          </button>
        </header>
        <main className="mx-auto max-w-[1400px] p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

function Brand({ institution }: { institution: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-border px-5 py-4">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white">
        <CalendarRange className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <div className="text-sm font-bold leading-tight text-slate-800">ระบบจัดตารางสอน</div>
        <div className="truncate text-xs text-muted">{institution}</div>
      </div>
    </div>
  );
}
