"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import TournamentShareResults from "./TournamentShareResults";

const btn = "min-h-11 rounded-xl border border-green-300 px-3 py-2 text-sm font-semibold text-green-900 disabled:opacity-50";
const inputClass = "min-h-11 w-full rounded-xl border border-green-200 bg-white px-3 py-2 text-sm";
type Card = { id: string; name: string; revision: number; names: string[]; holes: Record<string,(number|null|"pickup")[]>;
  captain?: boolean; members?: (string|null)[]; handicaps?: number[]; submitted: boolean };
type Data = { owner: boolean; format: string; scoring: string; size: number; status: string; pars: number[]|null; players: {key:string; name:string}[]|null;
  teams: Card[]|null; card: Card|null; published:boolean; peoria_holes:number[]|null; results: {name:string; holes_played:number; place:number|null; gross:number|null; net:number|null; points:number|null}[]|null };
const errors: Record<string,string> = {
  NOT_AUTHORIZED: "บัญชีนี้ไม่มีสิทธิ์ทำรายการ", INVALID_ACTION: "ทำรายการนี้ไม่ได้", CHANGED: "ข้อมูลถูกเปลี่ยนจากอีกหน้าจอ กรุณากดอัปเดต",
  INVALID_ROSTER: "เช็กอิน จัดก๊วน และจัดผู้เล่นเข้าทีมให้ครบ ผู้เล่นแต่ละคนอยู่ได้ทีมเดียว",
  TEAM_LOCKED: "เริ่มแข่งขันแล้ว จึงแก้ทีมไม่ได้", INVALID_TEAM_NAME: "กรอกชื่อทีมที่ไม่ซ้ำ สูงสุด 60 ตัวอักษร",
  INVALID_HANDICAP: "กรอกแต้มต่อให้ครบเป็นจำนวนเต็ม −54 ถึง 108 (ไม่มีแต้มต่อใส่ 0)", INVALID_START: "ต้องเริ่มในวันแข่งขันหลังเปิดรับสมัคร",
  PUBLISH_PAIRINGS_FIRST: "กรุณาประกาศก๊วนออกรอบก่อน", INVALID_LAYOUT: "ข้อมูลพาร์ของสนามไม่ครบ",
  EIGHTEEN_REQUIRED: "รูปแบบนี้ต้องใช้สนาม 18 หลุม", DOUBLE_PEORIA_LAYOUT: "Double Peoria ต้องมีพาร์ 3, 4 และ 5 ทั้งช่วงหลุม 1–9 และ 10–18",
  INVALID_INDEXES: "กรอกลำดับ Stroke Index ครบทุกหลุม ใช้เลข 1 ถึงจำนวนหลุมไม่ซ้ำกัน", INVALID_SCORE: "กรอกสกอร์ 1 ถึง 30 ตามรูปแบบที่เลือก",
  ROUND_CLOSED: "รอบนี้ไม่เปิดให้จดสกอร์", NO_RESULTS: "ยังไม่มีทีมที่ส่งสกอร์ครบ", ROUND_OPEN: "ต้องปิดรอบก่อน",
  AMEND_LOCKED: "ปิดรอบและซ่อนผลก่อนแก้สกอร์", REASON_REQUIRED: "กรอกเหตุผลที่แก้สกอร์", CARD_SUBMITTED: "ทีมส่งสกอร์แล้ว ต้องยกเลิกส่งก่อนแก้",
  INCOMPLETE: "กรอกให้ครบทุกหลุมก่อนส่งสกอร์",
};

export default function TournamentTeamScoring({ id, refresh, onStatusChange }: {
  id: string; refresh: number; onStatusChange: (status:string) => void;
}) {
  const [data,setData] = useState<Data|null>(null);
  const [ready,setReady] = useState(false);
  const [busy,setBusy] = useState(false);
  const [revision,setRevision] = useState(0);
  const [error,setError] = useState("");
  const [team,setTeam] = useState<Card|null>(null);
  const [name,setName] = useState("");
  const [members,setMembers] = useState<string[]>([]);
  const [handicaps,setHandicaps] = useState<string[]>([]);
  const [indexes,setIndexes] = useState("");
  const [review,setReview] = useState("");
  const [hole,setHole] = useState(1);
  const [scoreDraft,setScoreDraft] = useState<{key:string; values:string[]}|null>(null);
  const [reason,setReason] = useState("");

  useEffect(() => {
    let valid = true;
    void Promise.resolve(supabase.rpc("team_scorecard_snapshot",{p_event:id})).then(({data:set,error:failed}) => {
      if (!valid) return;
      if (failed) { setError("โหลดทีมแข่งขันไม่สำเร็จ ลองกดอัปเดต"); setData(null); }
      else { setData(set as Data|null); setError(""); }
      setReady(true);
    }).catch(() => { if (valid) { setError("โหลดทีมแข่งขันไม่สำเร็จ ลองกดอัปเดต"); setReady(true); } });
    return () => { valid=false; };
  },[id,revision,refresh]);

  const editable = data?.status === "registration_open" || data?.status === "registration_closed";
  const playing = data?.status === "in_progress";
  const closed = data?.status === "completed";
  const manualNet = data?.scoring === "net";
  const peoria = data?.scoring === "double_peoria";
  const system36 = data?.scoring === "system_36";
  const net = manualNet || peoria || system36;
  const fourball = data?.format === "four_ball";
  const count = data?.format === "foursomes" || fourball ? 2 : data?.size ?? 2;
  const stableford = data?.format === "stableford";
  const personal = fourball || stableford || data?.format === "stroke_play";
  const reviewCard = data?.teams?.find(c => c.id === review);
  const card = closed && data?.owner && !data.published ? reviewCard : data?.card;
  const seen = new Set((data?.teams??[]).filter(c => c.id !== team?.id).flatMap(c => c.members??[]));
  const existing = card?.id && card.holes[String(hole)];
  const canScore = Boolean(playing && card?.captain && !card.submitted || closed && data?.owner && !data.published && reviewCard && existing);

  const scoreKey = card ? `${card.id}:${card.revision}:${hole}` : "";
  const scores = scoreDraft?.key===scoreKey
    ? scoreDraft.values : Array.isArray(existing) ? existing.map(x=>x===null?"":String(x)) : [];
  const setScores = (update:(old:string[])=>string[]) => {
    setScoreDraft(old=>({key:scoreKey,values:update(old?.key===scoreKey?old.values:scores)}));
  };

  async function act(operation:string,args:Record<string,unknown> = {}) {
    if (busy) return false;
    setBusy(true);setError("");
    try {
      const result = await supabase.rpc("team_scorecard_action",{p_event:id,p_operation:operation,p_args:args});
      if (result.error || !result.data) {
        const code = result.error?.message ?? "";
        setError(errors[code] ?? "บันทึกไม่สำเร็จ กรุณาอัปเดตแล้วลองใหม่");
        return false;
      }
      const next = result.data as Data;setData(next);
      if (next.status !== data?.status) onStatusChange(next.status);
      return true;
    } catch {
      setError("บันทึกไม่สำเร็จ กรุณาอัปเดตแล้วลองใหม่");return false;
    } finally {setBusy(false);}
  }

  function openTeam(t:Card|null) {
    setTeam(t);setName(t?.name??"");setMembers(t?.members?.map(x=>x??"")??[]);setHandicaps(t?.handicaps?.map(String)??[]);
  }

  function confirmAction(operation:string, text:string) {
    if (window.confirm(text)) void act(operation);
  }

  function fields(e:ChangeEvent<HTMLInputElement|HTMLSelectElement>,i:number, set:(fn:(v:string[])=>string[])=>void) {
    const value=e.target.value;
    set(old=>{ const copy=[...old];copy[i]=value;return copy; });
  }

  async function saveTeam(e:FormEvent) {
    e.preventDefault();
    const keys=Array.from({length:count},(_,i)=>members[i]??"");
    const hs=manualNet?Array.from({length:fourball?2:1},(_,i)=>handicaps[i]?.trim()??""):[];
    if (keys.some(x=>!x)||hs.some(x=>! /^-?\d+$/.test(x))) {setError("เลือกสมาชิกและกรอกแต้มต่อให้ครบ");return;}
    const ok=await act("save_team",{...(team ? {id:team.id,revision:team.revision}:{}),name,members:keys,handicaps:hs.map(Number)});
    if(ok) openTeam(null);
  }

  async function saveHole(e:FormEvent) {
    e.preventDefault();
    if(!card)return;
    const values=Array.from({length:personal?card.names.length:1},(_,i)=>scores[i]?.trim()??"");
    if ((!fourball&&values.some(x=>!x))||values.every(x=>!x)||values.some(x=>x&&!(stableford&&x==="pickup")&&!/^[0-9]{1,2}$/.test(x))) {
      setError("กรอกจำนวนตีจริง หรือเลือกเก็บลูกหากใช้ Stableford");return;
    }
    const ok=await act(closed?"amend":"hole",{id:card.id,revision:card.revision,hole,
      scores:values.map(x=>x==="pickup"?"pickup":x?Number(x):null),reason});
    if(ok) setReason("");
  }

  function download() {
    if (!data?.results || !data.owner || !closed) return;
    const cell=(v:string|number|null)=>'"'+(typeof v==="string"&&/^[\s\u200b]*[=+@-]/.test(v)?"'":"")+String(v??"").replaceAll('"','""')+'"';
    const csv="\uFEFF"+[["อันดับ","ทีม",...(stableford?["แต้ม Stableford"]:["Gross",...(net?["Net"]:[])]),"หลุมที่กรอก"], ...data.results.map(x=>[x.place,x.name,...(stableford?[x.points]:[x.gross,...(net?[x.net]:[])]),x.holes_played])]
      .map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n";
    const href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=href;a.download="Golfgag-Team.csv";a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
  }

  if(!data&&ready&&!error)return null;
  return <section id="tournament-team-scoring" tabIndex={-1} className="scroll-mt-4 space-y-4 rounded-3xl bg-white p-5 shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">ทีมแข่งขันและสกอร์ทีม</h2>
      <button data-golf-button="secondary" className={btn} type="button" disabled={busy} onClick={()=>{openTeam(null);setScoreDraft(null);setRevision(x=>x+1);}}>อัปเดตทีมและสกอร์</button>
    </header>
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    {!ready&&<p role="status">กำลังโหลดทีมแข่งขัน...</p>}
    {data&&<>
      <p className="text-sm text-gray-700">ทีมแข่งขันแยกจากก๊วนออกรอบ คนแรกของทีมเป็นผู้จดและยืนยันส่งสกอร์</p>
      <p className="text-sm text-gray-700">{data.format==="scramble"?"จดสกอร์รวมทีมหนึ่งค่าในแต่ละหลุม":data.format==="foursomes"?"สลับตีกันลูกเดียว และจดสกอร์ทีมหนึ่งค่าในแต่ละหลุม":
        fourball?"สมาชิกแต่ละคนเล่นลูกของตัวเอง ระบบนำสกอร์ที่ต่ำกว่ามานับทีละหลุม":stableford?"รวมแต้มของสมาชิกทุกคนในทุกหลุม เทียบพาร์จริง ไม่หักแต้มต่อ ทีมแต้มสูงสุดชนะ":"จดสกอร์แยกทุกคน ระบบรวมสกอร์ทุกคนเป็นคะแนนทีม"}</p>
      {manualNet&&<p className="text-sm text-gray-700">{fourball?"Net คิดแต้มต่อของแต่ละคนตาม Stroke Index แล้วเลือก Net ต่ำสุดในแต่ละหลุม":"Net = Gross ทีม − แต้มต่อทีมที่ผู้จัดกำหนด"}</p>}
      {(peoria||system36)&&<p className="text-sm text-gray-700">เล่น 18 หลุม ระบบคิดแต้มต่อ {peoria?"Double Peoria":"System 36"} จากบัตรของสมาชิกแต่ละคน แล้วรวม Net ทุกคนเป็นคะแนนทีม {peoria&&"เปิดเผยหลุมที่ใช้หลังปิดรอบและประกาศผล"}</p>}
      {data.peoria_holes&&<p className="text-sm text-gray-700">หลุมที่ใช้คำนวณ Double Peoria: {data.peoria_holes.join(", ")}</p>}
      {data.owner&&editable&&<>
        <form onSubmit={saveTeam} className="space-y-2 rounded-xl border border-green-200 p-3">
          <h3 className="font-semibold">{team?"แก้ทีม "+team.name:"เพิ่มทีมแข่งขัน"}</h3>
          <label className="block">ชื่อทีม<input className={inputClass} value={name} maxLength={60} required onChange={e=>setName(e.target.value)}/></label>
          {Array.from({length:count},(_,i)=><label key={i} className="block">{i===0?"ผู้จดสกอร์ทีม":"สมาชิก "+(i+1)}
            <select className={inputClass} value={members[i]??""} required onChange={e=>fields(e,i,setMembers)}>
              <option value="">เลือกผู้เล่นที่เช็กอิน</option>
              {(data.players??[]).filter(x=>!seen.has(x.key)).map(x=><option key={x.key} value={x.key}>{x.name}</option>)}
            </select>
          </label>)}
          {manualNet&&Array.from({length:fourball?2:1},(_,i)=><label className="block" key={i}>{fourball?"แต้มต่อผู้เล่น "+(i+1):"แต้มต่อทีม"}
            <input className={inputClass} type="number" required min={-54} max={108} value={handicaps[i]??""} onChange={e=>fields(e,i,setHandicaps)}/>
          </label>)}
          <button data-golf-button="primary" className={btn} disabled={busy}>บันทึกทีม</button>
          {team&&<button data-golf-button="secondary" className={btn} type="button" onClick={()=>openTeam(null)}>ยกเลิกแก้ทีม</button>}
        </form>
        <ul className="space-y-2">{data.teams?.map(t=><li key={t.id} className="rounded-xl border p-2">
          <strong>{t.name}</strong><p className="text-sm">{t.names.join(" · ")}</p>
          <button data-golf-button="secondary" type="button" className={btn} onClick={()=>openTeam(t)} disabled={busy}>แก้ทีม {t.name}</button>
          <button data-golf-button="danger-soft" type="button" className={btn} disabled={busy} onClick={()=>{if(window.confirm("ลบทีมนี้ก่อนเริ่มรอบ?")) void act("drop_team",{id:t.id,revision:t.revision}).then(ok=>{if(ok&&team?.id===t.id)openTeam(null);});}}>ลบทีม {t.name}</button>
        </li>)}</ul>
        {fourball&&net&&<label className="block">Stroke Index ตามลำดับหลุม (คั่นด้วยจุลภาค เช่น 7,3,5,…)
          <input className={inputClass} value={indexes} onChange={e=>setIndexes(e.target.value)}/>
        </label>}
        <button data-golf-button="primary" className={btn} type="button" disabled={busy||!data.teams?.length} onClick={()=>{
          const slots=indexes.split(",").map(x=>x.trim());if(fourball&&net&&slots.some(x=>!/^\d+$/.test(x))){setError(errors.INVALID_INDEXES);return;}
          if(window.confirm("เริ่มการแข่งขันและล็อกทีมกับแต้มต่อ?"))void act("start",{stroke_indexes:slots.map(Number)});
        }}>เริ่มการแข่งขันทีม</button>
      </>}
      {!data.owner&&editable&&<p className="text-sm">ทีมแข่งขันจะปรากฏเมื่อผู้จัดเริ่มรอบ</p>}
      {card&&data.pars&&<>
        <p className="font-semibold">{card.name} · {card.names.join(" · ")} · {Object.keys(card.holes).length}/{data.pars.length} หลุม {card.submitted&&"· ส่งสกอร์แล้ว"}</p>
        <label className="block">เลือกหลุม
          <select className={inputClass} value={hole} onChange={e=>{setHole(Number(e.target.value));setReason("");setScoreDraft(null);}}>
            {data.pars.map((par,i)=><option value={i+1} key={i}>{i+1} · พาร์ {par}{card.holes[String(i+1)]?" · บันทึกแล้ว":""}</option>)}
          </select>
        </label>
        {canScore ? <form onSubmit={saveHole} className="space-y-2">
          {(personal?card.names:["สกอร์ทีม"]).map((label,i)=><label key={i} className="block">{label}
            <input className={inputClass} type="number" inputMode="numeric" min={1} max={30} required={!fourball&&scores[i]!=="pickup"} value={scores[i]==="pickup"?"":scores[i]??""} onChange={e=>fields(e,i,setScores)}/>
            {stableford&&<button data-golf-button="choice" className={btn} type="button" aria-pressed={scores[i]==="pickup"} onClick={()=>{
              setScores(old=>{const next=[...old];next[i]=old[i]==="pickup"?"":"pickup";return next;});
            }}>{scores[i]==="pickup"?"เก็บลูกแล้ว · 0 แต้ม":"เก็บลูก (0 แต้ม)"}</button>}
          </label>)}
          {closed&&<label className="block">เหตุผลที่แก้<input className={inputClass} required maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
          <button data-golf-button="primary" className={btn} disabled={busy}>{closed?"บันทึกการแก้สกอร์ทีม":"บันทึกสกอร์ทีม"}</button>
        </form> : <p className="text-sm">สกอร์หลุมนี้: {Array.isArray(existing)?existing.map(x=>x==="pickup"?"เก็บลูก (0 แต้ม)":x??"–").join(" / "):"ยังไม่บันทึก"}</p>}
        {playing&&card.captain&&<button data-golf-button={card.submitted ? "secondary" : "primary"} type="button" className={btn}
          disabled={busy||!card.submitted&&Object.keys(card.holes).length!==data.pars.length}
          onClick={()=>void act(card.submitted?"reopen":"submit",{id:card.id,revision:card.revision})}>
          {card.submitted?"ยกเลิกส่งเพื่อแก้ทีม":"ยืนยันส่งสกอร์ทีม"}
        </button>}
      </>}
      {data.owner&&playing&&<button data-golf-button="danger-soft" type="button" className={btn} disabled={busy}
        onClick={()=>confirmAction("close","ปิดรอบทีมทันที? ทีมที่ยังไม่ยืนยันส่งจะไม่ถูกจัดอันดับ")}>ปิดการจดสกอร์ทีม</button>}
      {data.owner&&closed&&!data.published&&<label className="block">ตรวจสกอร์ก่อนประกาศ
        <select className={inputClass} value={review} onChange={e=>{setReview(e.target.value);setHole(1);setReason("");setScoreDraft(null);}}>
          <option value="">เลือกทีม</option>{data.teams?.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>}
      {data.results&&<>
        <h3 className="font-semibold">{data.published?"ผลการแข่งขันทีม":"อันดับทีม (ยังไม่ประกาศ)"}</h3>
        <ol className="space-y-2">{data.results.map(r=><li className="rounded-xl bg-green-50 p-2 text-sm" key={r.name}>
          {r.place??"–"}. {r.name} · {r.place===null?`${r.holes_played}/${data.pars?.length??0} หลุม · ยังไม่ส่ง`:stableford?`${r.points} แต้ม`:`Gross ${r.gross}${net?` · Net ${r.net}`:""}`}
        </li>)}</ol>
      </>}
      {!data.owner&&closed&&!data.published&&<p className="text-sm">ยังไม่ได้ประกาศผลการแข่งขันทีม</p>}
      {data.owner&&closed&&<>
        <button data-golf-button="secondary" className={btn} type="button" disabled={busy} onClick={()=>confirmAction(data.published?"hide":"publish",data.published?"ซ่อนผลการแข่งขันทีม?":"ประกาศผลให้ผู้เข้าร่วมทุกคน?")}>
          {data.published?"ซ่อนผลทีม":"ประกาศผลทีม"}
        </button>
        <button data-golf-button="secondary" className={btn} type="button" disabled={busy || !data.results?.length} onClick={download}>ดาวน์โหลด CSV ทีม</button>
        {data.published&&data.results&&<TournamentShareResults title="ผลการแข่งขันทีม"
          rows={data.results.filter(r=>r.place!==null).map(r=>`${r.place}. ${r.name} · ${stableford?`${r.points} แต้ม`:`Gross ${r.gross}${net?` · Net ${r.net}`:""}`}`)} />}
      </>}
    </>}
  </section>;
}
