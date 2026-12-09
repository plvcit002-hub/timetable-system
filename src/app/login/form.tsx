"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogIn } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const sb = createClient();
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(/invalid/i.test(error.message) ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง" : error.message);
      setLoading(false);
      return;
    }
    router.replace("/");
    router.refresh();
  };
  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-slate-800">เข้าสู่ระบบ</h2>
        <p className="mt-1 text-sm text-muted">ใช้อีเมลและรหัสผ่านที่ได้รับจากผู้ดูแลระบบ</p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="space-y-1.5">
        <Label htmlFor="email">อีเมล</Label>
        <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@school.ac.th" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">รหัสผ่าน</Label>
        <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <Button type="submit" className="w-full" size="lg" disabled={loading}>
        {loading ? <Loader2 className="animate-spin" /> : <LogIn />} เข้าสู่ระบบ
      </Button>
      <p className="text-center text-xs text-muted">ระบบตรวจสิทธิ์ทุกคำขอที่ฝั่งเซิร์ฟเวอร์และฐานข้อมูล (Row Level Security)</p>
    </form>
  );
}
