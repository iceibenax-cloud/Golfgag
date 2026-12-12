
"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function sendResetLink() {
    if (!email.trim()) {
      setMessage("กรุณากรอก Email");
      return;
    }

    setLoading(true);
    setMessage("");

    const { error } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      {
        redirectTo: `${window.location.origin}/reset-password`,
      }
    );

    if (error) {
      setMessage("ส่ง Email ไม่สำเร็จ: " + error.message);
    } else {
      setMessage("ส่งลิงก์ตั้งรหัสผ่านใหม่แล้ว กรุณาตรวจสอบ Email");
    }

    setLoading(false);
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] flex items-center justify-center p-4 text-[#24452f]">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-sm">
        <div className="text-center text-4xl">⛳</div>

        <h1 className="mt-4 text-center text-2xl font-bold">
          ลืมรหัสผ่าน?
        </h1>

        <p className="mt-2 text-center text-sm text-gray-500">
          กรอก Email ที่ใช้สมัครสมาชิก
          เราจะส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ให้คุณ
        </p>

        <label className="mt-6 mb-2 block text-sm font-medium">
          Email
        </label>

        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          className="w-full rounded-xl border border-gray-200 px-4 py-3"
        />

        <button data-golf-button="primary"
          onClick={sendResetLink}
          disabled={loading}
          className="mt-5 w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white disabled:opacity-50"
        >
          {loading ? "กำลังส่ง..." : "ส่งลิงก์ตั้งรหัสผ่านใหม่"}
        </button>

        {message && (
          <p className="mt-4 text-center text-sm">{message}</p>
        )}

        <a
          href="/login"
          className="mt-6 block text-center text-sm font-medium text-[#2f7048]"
        >
          กลับไปหน้าเข้าสู่ระบบ
        </a>
      </div>
    </main>
  );
}
