"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import TournamentShareResults from "./TournamentShareResults";

type Row = { key: string | null; player_key: string | null; name: string; score: number; place: number };
type Results = { team: boolean; rules: string | null; high_wins: boolean; version: number | null; published: boolean; can_enter: boolean; roster: { key: string; name: string }[]; rows: Row[] };
const button = "min-h-11 rounded-xl border border-green-200 px-3 py-2 text-sm font-semibold text-green-900 disabled:opacity-60";
const primary = "min-h-11 rounded-xl bg-green-800 px-3 py-2 text-sm font-bold text-white disabled:opacity-60";
const field = "mt-1 w-full rounded-xl border border-green-200 p-2 text-sm";
const messages: Record<string, string> = {
  STALE_CUSTOM_RESULTS: "รายการเปลี่ยนจากอีกเครื่อง กดอัปเดตก่อนบันทึก",
  CUSTOM_RESULTS_PUBLISHED: "ต้องซ่อนผลก่อนแก้ไข",
  INVALID_CUSTOM_RULES: "กรุณากรอกกติกา 1–600 ตัวอักษร",
  INVALID_CUSTOM_ENTRY: "ตรวจผู้เล่นหรือชื่อทีมและกรอกคะแนนเป็นจำนวนเต็ม",
  INVALID_CUSTOM_STATE: "ยังไม่ถึงวันแข่งขัน หรือรายการนี้ไม่อยู่ในสถานะลงผล",
  CUSTOM_PLAYER_NOT_CHECKED_IN: "มีผลของผู้เล่นที่ไม่ได้เช็กอิน ให้เช็กอินหรือลบผลคนนั้นก่อนประกาศ",
  CUSTOM_RESULT_REQUIRED: "ต้องมีผลอย่างน้อยหนึ่งรายการก่อนประกาศ",
  DUPLICATE_CUSTOM_ENTRY: "ผู้เล่นหรือชื่อทีมนี้มีผลอยู่แล้ว ให้เลือกแก้ไขรายการเดิม",
};
function csvCell(v: string | number) {
  let text = String(v);
  if (typeof v === "string") {
    text = text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
    if (/^[\s\u200b-\u200f\uFEFF]*[=+\x2d@＝＋－＠]/u.test(text)) text = "'" + text;
  }
  return '"' + text.replaceAll('"','""') + '"';
}
export default function TournamentCustomResults({ id, owner, refresh, onChange }: { id: string; owner: boolean; refresh: number; onChange: () => void }) {
  const [data,setData]=useState<Results|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const actionLock=useRef(false);
  const sequence=useRef(0);
  const [rules,setRules]=useState("");
  const [high,setHigh]=useState(true);
  const [player,setPlayer]=useState("");
  const [team,setTeam]=useState("");
  const [score,setScore]=useState("");
  const [editKey,setEditKey]=useState<string|null>(null);
  const [confirm,setConfirm]=useState<"publish"|"hide"|null>(null);
  const [notice,setNotice]=useState("");
  const resetEntry=()=>{setPlayer("");setTeam("");setScore("");setEditKey(null);};
  const load=useCallback(async ()=>{
    const current=++sequence.current;
    setLoading(true);setError("");
    try {
      const {data,error}=await supabase.rpc("get_golf_tournament_custom_results",{p_event:id});
      if(current!==sequence.current)return;
      if(error)throw error;
      const result=data as Results|null;
      setData(result);setRules(result?.rules??"");setHigh(result?.high_wins??true);
    } catch {if(current===sequence.current){setData(null);setError("โหลดผลไม่สำเร็จ ลองอัปเดตอีกครั้ง");}}
    finally {if(current===sequence.current)setLoading(false);}
  },[id]);
  const invalidateLoads=useCallback(()=>{sequence.current++;},[]);
  useEffect(() => {
    let active=true;
    void Promise.resolve().then(()=>{if(active) return load();});
    return ()=>{active=false;invalidateLoads();};
  },[load,refresh,invalidateLoads]);
  async function mutate(action:string,key=editKey){
    if(!owner||data?.version==null||loading||actionLock.current)return;
    if(action==="score"&&(!/^-?\d+$/.test(score.trim())||Math.abs(Number(score))>100000)){setError(messages.INVALID_CUSTOM_ENTRY);return;}
    actionLock.current=true;
    const current=++sequence.current;
    setBusy(true);setError("");setNotice("");
    try {
      const {data:result,error}=await supabase.rpc("set_golf_tournament_custom_results",{
        p_event:id,p_expected:data.version,p_action:action,p_rules:action==="rules"?rules:null,
        p_high_wins:action==="rules"?high:null,p_key:action==="score"||action==="delete"?key:null,
        p_player:action==="score"&&!data.team?player||null:null,p_team:action==="score"&&data.team?team:null,
        p_score:action==="score"?Number(score):null,
      });
      if(current!==sequence.current)return;
      if(error){setError(messages[error.message]??"บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง");return;}
      setData(result as Results);setConfirm(null);
      if(action==="score"||action==="delete")resetEntry();
      setNotice(action==="publish"?"ประกาศผลให้ผู้สมัครแล้ว":action==="hide"?"ซ่อนผลแล้ว":"บันทึกแล้ว");
      if(action==="publish"||action==="hide")onChange();
    } catch {if(current===sequence.current)setError("บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง");}
    finally {actionLock.current=false;setBusy(false);}
  }
  function download(){
    if(!owner||!data?.published)return;
    const lines=[["อันดับ",data.team?"ทีม":"ชื่อเล่น","คะแนน"],...data.rows.map(x=>[x.place,x.name,x.score])];
    const url=URL.createObjectURL(new Blob(["\uFEFF",lines.map(x=>x.map(csvCell).join(",")).join("\r\n"),"\r\n"],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="Custom-results.csv";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  if(!loading&&!data&&!error)return null;
  return <section id="tournament-custom-results" tabIndex={-1} className="scroll-mt-4 space-y-4 rounded-3xl bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">กติกาและผลแบบ Custom</h2>
      <button data-golf-button="secondary" type="button" className={button} disabled={loading||busy} onClick={()=>{resetEntry();void load();}}>อัปเดตผล</button>
    </div>
    {loading&&<p role="status" className="text-sm">กำลังโหลด…</p>}
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    {notice&&<p role="status" className="text-sm text-green-800">{notice}</p>}
    {data&&<div className="space-y-4">
      <p className="text-sm text-gray-700">ผู้จัดบันทึกคะแนนรวมตามกติกาของรายการ ไม่ใช้สกอร์การ์ดรายหลุม</p>
      {owner&&!data.published ? <form className="space-y-2" onSubmit={(event:FormEvent)=>{event.preventDefault();void mutate("rules");}}>
        <label className="block text-sm font-semibold">กติกาการคิดคะแนน
          <textarea className={field} rows={3} required maxLength={600} disabled={busy||loading} value={rules} onChange={e=>setRules(e.target.value)}/>
        </label>
        <label className="block text-sm font-semibold">วิธีจัดอันดับ
          <select className={field} disabled={busy||loading} value={high?"high":"low"} onChange={e=>setHigh(e.target.value==="high")}>
            <option value="high">คะแนนมากที่สุดชนะ</option><option value="low">คะแนนน้อยที่สุดชนะ</option>
          </select>
        </label>
        <button data-golf-button="primary" className={button} disabled={busy||loading}>บันทึกกติกา</button>
      </form> : data.rules&&<p className="whitespace-pre-wrap break-words text-sm">{data.rules}</p>}
      {owner&&!data.published&&data.can_enter&&data.rules&&<form className="space-y-2 rounded-xl bg-green-50 p-3" onSubmit={e=>{e.preventDefault();void mutate("score");}}>
        {data.team ? <label className="block text-sm font-semibold">ชื่อทีม <span className="font-normal">(ผู้สมัครจะเห็นเมื่อประกาศ)</span>
          <input className={field} required maxLength={60} disabled={busy||loading} value={team} onChange={e=>setTeam(e.target.value)}/>
        </label> : <label className="block text-sm font-semibold">ผู้เล่นที่เช็กอิน
          <select className={field} required value={player} disabled={busy||loading||Boolean(editKey)} onChange={e=>setPlayer(e.target.value)}>
            <option value="">เลือกผู้เล่น</option>
            {data.roster.filter(x=>x.key===player||!data.rows.some(row=>row.player_key===x.key)).map(x=><option key={x.key} value={x.key}>{x.name}</option>)}
          </select>
        </label>}
        <label className="block text-sm font-semibold">คะแนนรวม
          <input className={field} type="number" min={-100000} max={100000} step={1} required disabled={busy||loading} value={score} onChange={e=>setScore(e.target.value)}/>
        </label>
        <div className="flex flex-wrap gap-2"><button data-golf-button="primary" className={primary} disabled={busy||loading}>บันทึกคะแนนรวม</button>
          {editKey&&<button data-golf-button="secondary" type="button" className={button} disabled={busy} onClick={resetEntry}>ยกเลิกแก้ไข</button>}</div>
      </form>}
      {data.rows.length>0&&<ol className="divide-y divide-green-100">
        {data.rows.map((r,i)=><li key={r.key??i} className="flex flex-wrap items-center gap-2 py-2 text-sm">
          <span className="flex-1 break-words">{r.place}. {r.name}</span><strong>{r.score}</strong>
          {owner&&!data.published&&data.can_enter&&r.key&&<><button data-golf-button="secondary" type="button" className={button} disabled={busy||loading} onClick={()=>{setEditKey(r.key);setPlayer(r.player_key??"");setTeam(data.team?r.name:"");setScore(String(r.score));}}>แก้ไข</button>
          <button data-golf-button="danger-soft" type="button" className={button} disabled={busy||loading} onClick={()=>{if(window.confirm("ลบคะแนนนี้หรือไม่?"))void mutate("delete",r.key);}}>ลบ</button></>}
        </li>)}
      </ol>}
      {owner&&data.published&&<TournamentShareResults title="ผลการแข่งขัน Custom" rows={data.rows.map(r=>`${r.place}. ${r.name} · ${r.score}`)} />}
      {!owner&&!data.published&&<p className="text-sm">ผู้จัดยังไม่ประกาศผล</p>}
      {owner&&(data.published||(data.can_enter&&data.rows.length>0))&&<div className="flex flex-wrap gap-2">
        {data.published&&<button data-golf-button="secondary" type="button" className={button} onClick={download}>ดาวน์โหลด CSV</button>}
        {confirm ? <><p className="w-full text-sm">{confirm==="publish"?"เมื่อประกาศ ผู้สมัครจะเห็นอันดับและระบบจะปิดการแข่งขัน":"ระบบจะซ่อนอันดับจากผู้สมัคร แต่จะไม่เปิดรับสมัครใหม่"}</p>
          <button data-golf-button="primary" type="button" className={primary} disabled={busy||loading} onClick={()=>void mutate(confirm)}>ยืนยัน{confirm==="publish"?"ประกาศผล":"ซ่อนผล"}</button>
          <button data-golf-button="secondary" type="button" className={button} disabled={busy} onClick={()=>setConfirm(null)}>ยกเลิก</button>
        </> : <button data-golf-button="primary" type="button" className={primary} disabled={busy||loading} onClick={()=>setConfirm(data.published?"hide":"publish")}>{data.published?"ซ่อนผลเพื่อแก้ไข":"ประกาศผลให้ผู้เล่น"}</button>}
      </div>}
    </div>}
  </section>;
}
