"use client";

import { useState } from "react";
import { MAX_GUEST_NAME, validateGuestName } from "@/lib/groupRoundGuests";

export function GroupRoundGuestEditor({ names, onChange, existing = [], disabled = false }: {
  names: string[];
  onChange: (names: string[]) => void;
  existing?: readonly string[];
  disabled?: boolean;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  function add() {
    try {
      const value = validateGuestName(name, [...existing, ...names]);
      onChange([...names, value]);
      setName("");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "เพิ่ม Guest ไม่สำเร็จ");
    }
  }
  return <section className="mt-3 rounded-xl border border-green-200 bg-green-50/60 p-3">
    <p className="text-sm font-bold text-green-900">Guest (ไม่ต้องสมัครสมาชิก)</p>
    <p className="mt-1 text-xs text-gray-600">ใช้ชื่อเล่น จดสกอร์ในรอบนี้ได้ ไม่รวม Ranking หรือสถิติสมาชิก</p>
    <div className="mt-2 flex gap-2">
      <input aria-label="ชื่อ Guest" placeholder="ชื่อเล่น Guest" maxLength={MAX_GUEST_NAME}
        value={name} disabled={disabled} onChange={e => { setName(e.target.value); setError(""); }}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        className="min-w-0 flex-1 rounded-lg border border-green-200 bg-white px-2 py-2 text-sm" />
      <button data-golf-button="secondary" type="button" onClick={add} disabled={disabled || !name.trim()}
        className="shrink-0 rounded-lg bg-green-100 px-3 py-2 text-sm font-bold text-green-900 disabled:opacity-50">+ เพิ่ม Guest</button>
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    {names.length > 0 && <ul className="mt-2 space-y-1">
      {names.map((value, index) => <li key={value} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1.5 text-sm">
        <span className="min-w-0 break-words">{value} <span className="text-xs text-gray-500">(Guest)</span></span>
        <button data-golf-button="icon" type="button" aria-label={`นำ ${value} ออก`} disabled={disabled}
          onClick={() => onChange(names.filter((_, i) => i !== index))}
          className="shrink-0 rounded px-2 py-1 text-red-700">×</button>
      </li>)}
    </ul>}
  </section>;
}
