"use client";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";

export function WorkloadChart({ data }: { data: { name: string; full: string; dept: string; before: number; after: number; max?: number }[] }) {
  if (!data.length) return <div className="py-10 text-center text-sm text-muted">ไม่มีข้อมูล</div>;
  const avg = data.reduce((a, d) => a + d.after, 0) / data.length;
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 10, right: 10, left: -10, bottom: 30 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="name" angle={-45} textAnchor="end" interval={0} fontSize={11} height={50} />
          <YAxis fontSize={11} unit=" ชม." width={60} />
          <Tooltip formatter={(v, n) => [`${v} ชม.`, n === "before" ? "ก่อนปรับสมดุล" : "หลังจัดตาราง"]} labelFormatter={(l, p) => `${l} ${p?.[0]?.payload?.full ?? ""} (${p?.[0]?.payload?.dept ?? ""})`} />
          <Legend formatter={(v) => (v === "before" ? "ก่อนปรับสมดุล" : "หลังจัดตาราง")} />
          <ReferenceLine y={avg} stroke="#16a34a" strokeDasharray="4 4" label={{ value: `เฉลี่ย ${avg.toFixed(1)}`, fontSize: 11, fill: "#16a34a", position: "right" }} />
          <Bar dataKey="before" fill="#cbd5e1" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="after" fill="#f97316" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleBar({ data, dataKey, nameKey, color = "#f97316", unit = "", height = 280 }: { data: Record<string, unknown>[]; dataKey: string; nameKey: string; color?: string; unit?: string; height?: number }) {
  if (!data.length) return <div className="py-10 text-center text-sm text-muted">ไม่มีข้อมูล</div>;
  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 10, right: 10, left: -10, bottom: 30 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey={nameKey} angle={-45} textAnchor="end" interval={0} fontSize={11} height={50} />
          <YAxis fontSize={11} unit={unit} width={55} />
          <Tooltip />
          <Bar dataKey={dataKey} fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
