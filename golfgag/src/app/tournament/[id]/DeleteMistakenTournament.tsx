"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function DeleteMistakenTournament({ id, title }: { id: string; title: string }) {
  const router=useRouter();
  const dialog=useRef<HTMLDialogElement>(null);
  const lock=useRef(false);
  const [pin,setPin]=useState("");
  const [error,setError]=useState("");
  const [deleting,setDeleting]=useState(false);
  function open() {
    setPin("");setError("");
    dialog.current?.showModal();
  }
  async function confirm() {
    if (lock.current || !/^[0-9]{4}$/.test(pin)) return;
    lock.current=true;setDeleting(true);setError("");
    let deleted=false;
    try {
      const {error}=await supabase.rpc("delete_golf_tournament",{p_tournament_id:id,p_pin:pin});
      if(error){setError(error.code==="PGRST202"?"ยังไม่สามารถลบจากหน้านี้ได้":error.message||"ลบรายการไม่สำเร็จ");return;}
      deleted=true;
      dialog.current?.close();
      router.replace("/tournament");
    } catch {setError("ลบรายการไม่สำเร็จ ลองใหม่อีกครั้ง");}
    finally {
      setPin("");
      if(!deleted){lock.current=false;setDeleting(false);}
    }
  }
  return <section className="space-y-2 rounded-3xl bg-white p-5 shadow-sm">
    <h2 className="font-bold">จัดการรายการนี้</h2>
    <p className="text-sm text-gray-700">สร้างผิดหรือซ้ำ? ลบได้ถ้ายังไม่มีผู้สมัครและยังไม่ได้เริ่มจัดการแข่งขัน</p>
    <button data-golf-button="danger-soft" type="button" onClick={open} className="min-h-11 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-800 hover:bg-red-50">ลบรายการแข่ง</button>
    <dialog ref={dialog} aria-labelledby="delete-mistake-title" className="m-auto w-[min(90vw,25rem)] rounded-2xl p-5 shadow-xl backdrop:bg-black/50"
      onCancel={e=>{if(lock.current)e.preventDefault();else{setPin("");setError("");}}}>
      <form className="space-y-3" onSubmit={e=>{e.preventDefault();void confirm();}}>
        <h3 id="delete-mistake-title" className="text-lg font-bold">ลบการแข่งขันนี้ถาวร?</h3>
        <p className="break-words text-sm font-semibold">{title}</p>
        <p className="text-sm text-gray-700">กู้คืนไม่ได้ และลิงก์สมัครเดิมจะเปิดไม่ได้</p>
        <label className="block text-sm font-semibold">PIN 4 หลัก
          <input autoFocus type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} disabled={deleting}
            onChange={e=>{setPin(e.target.value.replace(/[^0-9]/g,"").slice(0,4));setError("");}}
            className="mt-1 block w-full rounded-xl border border-red-200 p-3 text-center text-lg tracking-widest" />
        </label>
        {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button data-golf-button="secondary" type="button" disabled={deleting} onClick={()=>{dialog.current?.close();setPin("");setError("");}}
            className="min-h-11 rounded-xl border border-gray-200 text-sm font-bold disabled:opacity-50">ยกเลิก</button>
          <button data-golf-button="danger" type="submit" disabled={deleting||pin.length!==4}
            className="min-h-11 rounded-xl bg-red-800 px-2 text-sm font-bold text-white disabled:opacity-50">{deleting?"กำลังลบ…":"ยืนยันลบรายการ"}</button>
        </div>
      </form>
    </dialog>
  </section>;
}
