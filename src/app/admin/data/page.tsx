import Link from "next/link";
import * as Icons from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { ENTITIES, ENTITY_ORDER } from "@/lib/entities";
import { PageHeader } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";

export const metadata = { title: "จัดการข้อมูล" };

export default async function DataIndex() {
  const sb = await createClient();
  const counts = await Promise.all(ENTITY_ORDER.map(async (k) => (await sb.from(ENTITIES[k].table).select("id", { count: "exact", head: true })).count ?? 0));
  return (
    <div>
      <PageHeader title="จัดการข้อมูล" description="เพิ่ม แก้ไข ลบ ข้อมูลพื้นฐานที่ใช้จัดตาราง หรือใช้เมนูนำเข้าข้อมูลเพื่อเพิ่มทีละมาก ๆ" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {ENTITY_ORDER.map((k, i) => {
          const d = ENTITIES[k];
          const Icon = (Icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[d.icon] ?? Icons.Database;
          return (
            <Link key={k} href={`/admin/data/${k}`}>
              <Card className="flex h-full items-start gap-4 p-5 transition hover:border-primary hover:shadow-md">
                <div className="rounded-lg bg-primary-100 p-2.5 text-primary-dark">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-800">{d.label}</div>
                    <div className="text-xl font-bold text-primary-dark">{counts[i].toLocaleString()}</div>
                  </div>
                  <p className="mt-1 text-sm text-muted">{d.description}</p>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
