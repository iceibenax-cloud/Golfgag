
"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setMessage(error.message);
    } else {
      const returnPath = new URLSearchParams(window.location.hash.slice(1)).get("return");
      // Only the tournament invite flow can set a post-login destination.
      const allowed = /^\/tournament\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?:#join=[0-9a-f]{12})?$/i;
      window.location.href = returnPath && allowed.test(returnPath) ? returnPath : "/";
    }

    setLoading(false);
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-10 text-[#24452f]">
      <div className="mx-auto max-w-lg rounded-3xl bg-white p-7 shadow-sm">
        <div className="mb-7 text-center">
          <div className="text-4xl">⛳</div>
          <h1 className="mt-3 text-2xl font-bold">เข้าสู่ระบบ</h1>
          <p className="mt-2 text-sm text-gray-500">
            ยินดีต้อนรับกลับสู่ กอล์ฟๆ แก๊กๆ
          </p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium">Email</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-gray-200 px-4 py-3"
              placeholder="กรอก Email"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium">Password</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-gray-200 px-4 py-3"
              placeholder="กรอก Password"
            />
          </div>

          {message && (
            <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
              {message}
            </div>
          )}

         <button data-golf-button="primary"
  disabled={loading}
  type="submit"
  className="w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white disabled:opacity-50"
>
  {loading ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}
</button>

<div className="mt-3 text-right">
  <a href="/forgot-password" className="text-sm font-medium text-[#2f7048] hover:underline">
    ลืมรหัสผ่าน?
  </a>
</div>
</form>

        <p className="mt-5 text-center text-sm text-gray-500">
          ยังไม่มีบัญชี?{" "}
          <a href="/register" className="font-semibold text-[#2f7048]">
            สมัครสมาชิก
          </a>
        </p>
      </div>
    </main>
  );
}
