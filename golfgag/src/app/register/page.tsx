
"use client";

import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

const MAX_EMAIL_BYTES = 254;

export default function RegisterPage() {
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    birth_date: "",
    email: "",
    phone: "",
    username: "",
    password: "",
    pin: "",
  });

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  function updateField(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");

    if (!/^\d{4}$/.test(form.pin)) {
      setMessage("PIN ต้องเป็นตัวเลข 4 หลัก");
      return;
    }

    if (form.password.length < 6) {
      setMessage("Password ต้องมีอย่างน้อย 6 ตัวอักษร");
      return;
    }

    const email = form.email.trim();
    if (new TextEncoder().encode(email).length > MAX_EMAIL_BYTES) {
      setMessage("อีเมลยาวเกินขนาดที่รองรับ (สูงสุด 254 ไบต์ หรือ 254 ตัวอักษรสำหรับอีเมลภาษาอังกฤษ)");
      return;
    }

    setLoading(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password: form.password,
        options: {
          data: {
            first_name: form.first_name,
            last_name: form.last_name,
            birth_date: form.birth_date,
            phone: form.phone,
            username: form.username,
          },
        },
      });

      if (error?.code === "over_email_send_rate_limit") {
        setMessage("ระบบส่งอีเมลยืนยันถึงขีดจำกัดชั่วคราว กรุณารอสักพักแล้วลองใหม่ ไม่ต้องเปลี่ยนอีเมล");
      } else if (error) {
        setMessage(error.message);
      } else if (data.user) {
        setMessage(
          data.session
            ? "สมัครสมาชิกสำเร็จ! สามารถเข้าสู่ระบบได้"
            : "สมัครสมาชิกสำเร็จ! กรุณาตรวจสอบ Email เพื่อยืนยันบัญชี"
        );
      }
    } catch {
      setMessage("ติดต่อระบบสมัครสมาชิกไม่ได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setLoading(false);
    }
  }

  const fields = [
    { name: "first_name", label: "ชื่อ", type: "text" },
    { name: "last_name", label: "นามสกุล", type: "text" },
    { name: "birth_date", label: "วันเกิด", type: "date" },
    { name: "email", label: "Email", type: "email" },
    { name: "phone", label: "เบอร์โทรศัพท์", type: "tel" },
    { name: "username", label: "Username", type: "text" },
    { name: "password", label: "Password", type: "password" },
    { name: "pin", label: "PIN 4 หลัก", type: "password" },
  ];

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-10 text-[#24452f]">
      <div className="mx-auto max-w-lg rounded-3xl bg-white p-7 shadow-sm">
        <div className="mb-7 text-center">
          <div className="text-4xl">⛳</div>
          <h1 className="mt-3 text-2xl font-bold">
            สมัครสมาชิก
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            กอล์ฟๆ แก๊กๆ ยินดีต้อนรับ!
          </p>
        </div>

        <form onSubmit={handleRegister} className="space-y-4">
          {fields.map((field) => (
            <div key={field.name}>
              <label htmlFor={field.name} className="mb-1 block text-sm font-medium">
                {field.label}
              </label>
              <input
                required
                name={field.name}
                type={field.type}
                value={form[field.name as keyof typeof form]}
                onChange={updateField}
                id={field.name}
                autoComplete={field.name === "email" ? "email" : undefined}
                autoCapitalize={field.name === "email" ? "none" : undefined}
                spellCheck={field.name === "email" ? false : undefined}
                maxLength={
                  field.name === "pin" ? 4 : undefined
                }
                inputMode={
                  field.name === "pin" ? "numeric" : field.name === "email" ? "email" : undefined
                }
                pattern={
                  field.name === "pin" ? "[0-9]{4}" : undefined
                }
                className="w-full rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-[#2f7048] focus:ring-2 focus:ring-green-100"
                placeholder={`กรอก${field.label}`}
              />
            </div>
          ))}

          <p className="text-xs text-gray-500">
            PIN ใช้สำหรับระบบความปลอดภัยภายในแอป
          </p>

          {message && (
            <div role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">
              {message}
            </div>
          )}

          <button data-golf-button="primary"
            disabled={loading}
            type="submit"
            className="w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white disabled:opacity-50"
          >
            {loading ? "กำลังสมัคร..." : "สมัครสมาชิก"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-gray-500">
          มีบัญชีแล้ว?{" "}
          <Link href="/login" className="font-semibold text-[#2f7048]">
            เข้าสู่ระบบ
          </Link>
        </p>
      </div>
    </main>
  );
}
