"use client";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/input";

export function ScheduleSwitcher({ current, options }: { current: string; options: { id: string; label: string }[] }) {
  const router = useRouter();
  return (
    <Select className="w-80" value={current} onChange={(e) => router.push(`/admin/timetable?schedule=${e.target.value}`)}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}
