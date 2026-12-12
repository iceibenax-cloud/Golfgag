"use client";

import { useRef, useState } from "react";

const button = "min-h-11 rounded-xl border border-green-200 px-3 py-2 text-sm font-semibold text-green-900";

export default function TournamentShareResults({ title, rows }: { title: string; rows: string[] }) {
  const [shown,setShown]=useState(false);
  const [notice,setNotice]=useState("");
  const preview=useRef<HTMLTextAreaElement>(null);
  const clean=(value:string)=>value.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/gu," ").replace(/\s+/gu," ").trim();
  const text = ["🏆 "+clean(title), ...rows.slice(0,20).map(clean), ...(rows.length>20?[ "ดูผลทั้งหมดใน Golfgag" ]:[])].join("\n");
  if(!rows.length)return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("คัดลอกแล้ว เปิด LINE แล้ววางข้อความได้เลย");
    } catch {
      preview.current?.focus();
      preview.current?.select();
      setNotice("เลือกข้อความให้แล้ว กดคัดลอกจากเมนูของเครื่อง");
    }
  }
  return <div className="space-y-2">
    <button data-golf-button="secondary" className={button} type="button" aria-expanded={shown} onClick={()=>{setNotice("");setShown(v=>!v);}}>
      {shown?"ปิดข้อความสรุป":"เตรียมสรุปส่ง LINE"}
    </button>
    {shown&&<>
      <textarea className="block w-full rounded-xl border border-green-200 p-2 text-sm" aria-label="ข้อความสรุปผลสำหรับ LINE" readOnly ref={preview} rows={6} value={text}/>
      <button data-golf-button="secondary" className={button} type="button" onClick={()=>void copy()}>คัดลอกข้อความ</button>
    </>}
    {notice&&<p role="status" className="text-sm text-green-800">{notice}</p>}
  </div>;
}
