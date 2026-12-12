"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readRecoveryLink } from "@/lib/passwordRecovery";

type Verification =
  | { state: "ready"; client: SupabaseClient }
  | { state: "expired" | "invalid" | "offline" };
type Status = "checking" | "ready" | "expired" | "invalid" | "offline" | "done";

async function verifyRecovery(): Promise<Verification> {
  const link = readRecoveryLink(window.location.search, window.location.hash);
  if (window.location.hash || window.location.search) {
    // Remove sensitive callback parameters before any asynchronous work.
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }
  if (link.state !== "ready") return link;

  // Keep recovery credentials separate from the normal app session. A user
  // with an open Golfgag session still needs to follow their recovery email.
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { detectSessionInUrl: false, persistSession: false, autoRefreshToken: false, storageKey: `golfgag-password-recovery-${crypto.randomUUID()}` } },
  );
  try {
    const { data, error } = await client.auth.setSession({
      access_token: link.access_token, refresh_token: link.refresh_token,
    });
    if ((error?.status && error.status >= 500) || error?.name === "AuthRetryableFetchError") return { state: "offline" };
    if (error || !data.session || !data.user || data.user.is_anonymous) return { state: "expired" };
    return { state: "ready", client };
  } catch {
    return { state: "offline" };
  }
}

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState<Status>("checking");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const verification = useRef<Promise<Verification> | null>(null);
  const sessionClient = useRef<SupabaseClient | null>(null);
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    function watch(task: Promise<Verification>) {
      void task.then((result) => {
        if (!active || verification.current !== task) return;
        if (result.state === "ready") sessionClient.current = result.client;
        setStatus(result.state);
      }, () => { if (active && verification.current === task) setStatus("offline"); });
    }
    verification.current ??= verifyRecovery();
    watch(verification.current);

    function openNewLink() {
      if (!window.location.hash || pending.current) return;
      sessionClient.current = null;
      setPassword("");
      setConfirmPassword("");
      setMessage("");
      setStatus("checking");
      verification.current = verifyRecovery();
      watch(verification.current);
    }
    // Browsers can open another email link in the same tab as a hash-only
    // navigation, so the recovery page may not remount.
    window.addEventListener("hashchange", openNewLink);
    return () => {
      active = false;
      window.removeEventListener("hashchange", openNewLink);
    };
  }, []);

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = sessionClient.current;
    if (status !== "ready" || !client || pending.current) return;

    if (password.length < 8) {
      setMessage("รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร");
      return;
    }
    if (password !== confirmPassword) {
      setMessage("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      return;
    }

    pending.current = true;
    setLoading(true);
    setMessage("");
    try {
      const { error } = await client.auth.updateUser({ password });
      if (!error) {
        sessionClient.current = null;
        setPassword("");
        setConfirmPassword("");
        setStatus("done");
        // End only the temporary recovery session, not other signed-in devices.
        void client.auth.signOut({ scope: "local" }).catch(() => {});
      } else if (error.code === "same_password") {
        setMessage("รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม");
      } else if (error.code === "weak_password") {
        setMessage("รหัสผ่านนี้ยังไม่รัดกุมพอ ลองใช้รหัสผ่านที่ยาวขึ้นและผสมตัวอักษรกับตัวเลข");
      } else if (error.status === 401 || error.status === 403 || error.code === "session_not_found") {
        sessionClient.current = null;
        setPassword("");
        setConfirmPassword("");
        setStatus("expired");
      } else {
        setMessage("บันทึกรหัสผ่านไม่ได้ในตอนนี้ กรุณาลองอีกครั้ง");
      }
    } catch {
      setMessage("เชื่อมต่อไม่ได้ กรุณาลองบันทึกอีกครั้ง");
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  return (
    <main lang="th" className="flex min-h-screen items-center justify-center bg-[#f5f7ef] p-4 text-[#24452f]">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-sm">
        <div className="text-center text-4xl" aria-hidden="true">⛳</div>
        <h1 className="mt-4 text-center text-2xl font-bold">ตั้งรหัสผ่านใหม่</h1>

        {status === "checking" && <p role="status" className="mt-4 text-center text-sm">กำลังตรวจสอบลิงก์…</p>}
        {status === "done" && <p role="status" className="mt-4 text-center text-sm font-bold">เปลี่ยนรหัสผ่านเรียบร้อยแล้ว ใช้รหัสใหม่เข้าสู่ระบบได้เลย</p>}
        {status !== "checking" && status !== "ready" && status !== "done" && (
          <div className="mt-4 space-y-4 text-center text-sm">
            <p role="alert">
              {status === "expired" ? "ลิงก์หมดอายุหรือใช้ไม่ได้แล้ว กรุณาขอลิงก์ใหม่"
                : status === "offline" ? "ตรวจสอบลิงก์ไม่ได้ตอนนี้ ลองเปิดลิงก์ล่าสุดจากอีเมลอีกครั้ง"
                : "ให้เปิดลิงก์ล่าสุดจากอีเมลเพื่อยืนยันก่อนตั้งรหัสผ่านใหม่"}
            </p>
            <a href="/forgot-password" data-golf-button="secondary" className="px-3">ขอลิงก์ใหม่</a>
          </div>
        )}

        {status === "ready" && (
          <form onSubmit={updatePassword}>
            <label htmlFor="new-password" className="mb-2 mt-6 block text-sm font-medium">รหัสผ่านใหม่</label>
            <input
              id="new-password" name="new-password" type="password" autoComplete="new-password"
              value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder="อย่างน้อย 8 ตัวอักษร" required className="w-full rounded-xl border border-gray-200 px-4 py-3"
            />
            <label htmlFor="confirm-password" className="mb-2 mt-4 block text-sm font-medium">ยืนยันรหัสผ่านใหม่</label>
            <input
              id="confirm-password" name="confirm-password" type="password" autoComplete="new-password"
              value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="กรอกรหัสผ่านอีกครั้ง" required className="w-full rounded-xl border border-gray-200 px-4 py-3"
            />
            <button data-golf-button="primary" type="submit" disabled={loading} className="mt-5 w-full py-3">
              {loading ? "กำลังบันทึก..." : "บันทึกรหัสผ่านใหม่"}
            </button>
            {message && <p role="alert" className="mt-4 text-center text-sm">{message}</p>}
          </form>
        )}

        <a href="/login" className="mt-6 block text-center text-sm font-medium text-[#2f7048] underline">กลับไปหน้าเข้าสู่ระบบ</a>
      </div>
    </main>
  );
}
