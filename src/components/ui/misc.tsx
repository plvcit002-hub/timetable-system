import { cn } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export function Progress({ value, className, tone = "primary" }: { value: number; className?: string; tone?: "primary" | "success" | "danger" }) {
  const color = tone === "success" ? "bg-success" : tone === "danger" ? "bg-danger" : "bg-primary";
  return (
    <div className={cn("h-3 w-full overflow-hidden rounded-full bg-slate-100", className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-all duration-300", color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Alert({ tone = "info", title, children, className }: { tone?: "info" | "success" | "warning" | "danger"; title?: string; children?: React.ReactNode; className?: string }) {
  const map = {
    info: { c: "border-blue-200 bg-blue-50 text-blue-900", I: Info },
    success: { c: "border-green-200 bg-green-50 text-green-900", I: CheckCircle2 },
    warning: { c: "border-yellow-200 bg-yellow-50 text-yellow-900", I: AlertTriangle },
    danger: { c: "border-red-200 bg-red-50 text-red-900", I: XCircle },
  }[tone];
  return (
    <div className={cn("flex gap-3 rounded-lg border p-3 text-sm", map.c, className)}>
      <map.I className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="mt-0.5 space-y-1">{children}</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, hint, icon: Icon, tone = "primary" }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; tone?: "primary" | "success" | "danger" | "warning" | "slate" }) {
  const toneMap = { primary: "bg-primary-100 text-primary-dark", success: "bg-green-100 text-green-700", danger: "bg-red-100 text-red-700", warning: "bg-yellow-100 text-yellow-700", slate: "bg-slate-100 text-slate-600" };
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-white p-4 shadow-sm">
      {Icon && (
        <div className={cn("rounded-lg p-2.5", toneMap[tone])}>
          <Icon className="h-5 w-5" />
        </div>
      )}
      <div className="min-w-0">
        <div className="text-sm text-muted">{label}</div>
        <div className="text-2xl font-bold text-slate-800">{value}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <div className="font-semibold text-slate-700">{title}</div>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ScoreRing({ value, size = 88, label }: { value: number; size?: number; label?: string }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const color = value >= 80 ? "#16a34a" : value >= 60 ? "#f97316" : "#dc2626";
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e2e8f0" strokeWidth="7" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="7" fill="none" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(100, value)) / 100)} strokeLinecap="round" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-xl font-bold" style={{ color }}>
        {value.toFixed(1)}
      </div>
      </div>
      {label && <div className="text-center text-xs text-muted">{label}</div>}
    </div>
  );
}
