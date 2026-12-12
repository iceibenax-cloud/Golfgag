"use client";

import { useRef, useState, type FormEvent } from "react";
import { resetRequestMessage } from "@/lib/passwordRecovery";
import { supabase } from "@/lib/supabase";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<ReturnType<typeof resetRequestMessage> | null>(null);
  const pending = useRef(false);

  async function sendResetLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !email.trim()) return;
    pending.current = true;
    setLoading(true);
    setMessage(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: new URL("/reset-password", window.location.origin).href,
      });
      setMessage(resetRequestMessage(error));
    } catch {
      setMessage(resetRequestMessage({}));
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  return (
    <main lang="th" className="flex min-h-screen items-center justify-center bg-[#f5f7ef] p-4 text-[#24452f]">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-sm">
        <div className="text-center text-4xl" aria-hidden="true">⛳</div>
        <h1 className="mt-4 text-center text-2xl font-bold">ลืมรหัสผ่าน?</h1>
        <p className="mt-2 text-center text-sm text-gray-600">กรอกอีเมลที่ใช้สมัครสมาชิก แล้วเปิดอีเมลเพื่อตั้งรหัสผ่านใหม่</p>

        <form onSubmit={sendResetLink}>
          <label htmlFor="recovery-email" className="mb-2 mt-6 block text-sm font-medium">อีเมล</label>
          <input
            id="recovery-email" name="email" type="email" autoComplete="email" required
            value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="your@email.com" className="w-full rounded-xl border border-gray-200 px-4 py-3"
          />
          <button data-golf-button="primary" type="submit" disabled={loading} className="mt-5 w-full py-3">
            {loading ? "กำลังส่ง..." : "ส่งลิงก์ตั้งรหัสผ่านใหม่"}
          </button>
          {message && <p role={message.success ? "status" : "alert"} className="mt-4 text-center text-sm">{message.text}</p>}
        </form>

        <a href="/login" className="mt-6 block text-center text-sm font-medium text-[#2f7048] underline">กลับไปหน้าเข้าสู่ระบบ</a>
      </div>
    </main>
  );
}
