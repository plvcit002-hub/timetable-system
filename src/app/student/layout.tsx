import { requireRole } from "@/lib/auth";
import { AppShell } from "@/components/app/shell";
import { createClient } from "@/lib/supabase/server";
import { getAppSettings } from "@/lib/data/settings";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("student");
  const app = await getAppSettings(await createClient());
  return (
    <AppShell role="student" name={s.fullName ?? s.email ?? ""} institution={app.institutionName}>
      {children}
    </AppShell>
  );
}
