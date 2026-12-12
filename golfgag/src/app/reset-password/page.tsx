
"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function updatePassword() {
    if (password.length < 8) {
      setMessage("รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร");
      return;
    }

    if (password !== confirmPassword) {
      setMessage("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      return;
    }

    setLoading(true);
    setMessage("");

    const { error } = await supabase.auth.updateUser({
      password: password,
    });

    if (error) {
      setMessage("เปลี่ยนรหัสผ่านไม่สำเร็จ: " + error.message);
    } else {
      setMessage("เปลี่ยนรหัสผ่านเรียบร้อยแล้ว!");

      setTimeout(() => {
        window.location.href = "/login";
      }, 2000);
    }

    setLoading(false);
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] flex items-center justify-center p-4 text-[#24452f]">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-sm">
        <div className="text-center text-4xl">⛳</div>

        <h1 className="mt-4 text-center text-2xl font-bold">
          ตั้งรหัสผ่านใหม่
        </h1>

        <p className="mt-2 text-center text-sm text-gray-500">
          กำหนดรหัสผ่านใหม่สำหรับบัญชีของคุณ
        </p>

        <label className="mt-6 mb-2 block text-sm font-medium">
          รหัสผ่านใหม่
        </label>

        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="อย่างน้อย 8 ตัวอักษร"
          className="w-full rounded-xl border border-gray-200 px-4 py-3"
        />

        <label className="mt-4 mb-2 block text-sm font-medium">
          ยืนยันรหัสผ่านใหม่
        </label>

        <input
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="กรอกรหัสผ่านอีกครั้ง"
          className="w-full rounded-xl border border-gray-200 px-4 py-3"
        />

        <button data-golf-button="primary"
          onClick={updatePassword}
          disabled={loading}
          className="mt-5 w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white disabled:opacity-50"
        >
          {loading ? "กำลังบันทึก..." : "บันทึกรหัสผ่านใหม่"}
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
