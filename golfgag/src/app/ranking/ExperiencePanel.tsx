"use client";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { experienceLevel, formatExp, stages, thresholds } from "@/lib/golfExperience";
import GolfMonster from "@/components/GolfMonster";
import { HandicapBadge } from "./HandicapBadge";

type Member = {position:number; player_name:string; exp:number; is_me:boolean; handicap?:number|null};
type Experience = {me:{exp:number;completed_rounds:number};members:Member[]};
type Result = {state:"loading"|"error"}|{state:"ready";data:Experience};
const awards = [
  ["ครบ 18 / 9 หลุม","+18 / +9"],["Hole in One","+50"],["Albatross","+25"],
  ["Eagle","+3"],["Birdie","+2"],["Par","+1"],["Bogey","+0.5"],["Double Bogey","0"],["Triple Bogey ขึ้นไป","−1"]
];
export function RankingHeader({children}:{children?:ReactNode}) {
  return <header className="rounded-3xl bg-[#244b35] p-5 text-white sm:p-6">
    <p className="text-sm font-semibold text-green-200">GOLFGAG RANKING</p>
    <h1 className="mt-1 text-2xl font-bold">🏆 อันดับในก๊วน</h1>
    <p className="mt-2 text-sm text-green-100">อันดับสกอร์จริง (Gross) และ EXP วิวัฒนาการมอนสเตอร์</p>
    {children}
  </header>;
}
export default function ExperiencePanel({groupId, showMembers, showDetails, children}: {groupId:string;showMembers:boolean;showDetails:boolean;children:ReactNode}) {
  const [result,setResult]=useState<Result>({state:"loading"});
  const [version,setVersion]=useState(0);
  const [page,setPage]=useState(0);
  useEffect(()=>{
    let alive=true;
    async function fetchExp() {
      try {
        const {data,error}=await supabase.rpc("get_golf_experience",{p_group_id:groupId||null});
        if (!alive) return;
        if (error || !data?.me || !Array.isArray(data.members)) throw error??new Error("Missing EXP");
        setResult({state:"ready",data:data as Experience});
      } catch {if(alive) setResult({state:"error"});}
    }
    void fetchExp(); return ()=>{alive=false;};
  },[groupId,version]);
  const reload=()=>{setPage(0);setResult({state:"loading"});setVersion(v=>v+1);};
  return <>
    <RankingHeader>
      <div className="mt-4 border-t border-white/20 pt-4">
        {result.state==="loading" && <p role="status" className="text-sm text-green-100">กำลังโหลด EXP…</p>}
        {result.state==="error" && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">โหลด EXP ไม่สำเร็จ ลองกดอัปเดต EXP อีกครั้ง</p>}
        {result.state==="ready" && <MyExperience data={result.data.me}/>}
        <div className="mt-2 flex justify-end">
          <button type="button" data-golf-button="inverse" className="min-h-11 rounded-xl border border-green-200/50 px-3 text-sm font-bold text-white hover:bg-white/10 disabled:opacity-50" disabled={result.state==="loading"} onClick={reload}>อัปเดต EXP</button>
        </div>
      </div>
    </RankingHeader>
    <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm sm:p-6" aria-label="Golf EXP">
    {children}
    {result.state==="ready" && showMembers && <>
      {result.data.members.some(m=>m.is_me) && <p className="rounded-xl bg-[#eef5ea] px-3 py-2 text-sm font-semibold">อันดับ EXP ของฉัน: {result.data.members.find(m=>m.is_me)?.position} / {result.data.members.length}</p>}
      <div className="rounded-2xl border border-[#dce9d9] p-3">
        <h3 className="mb-1 font-bold">อันดับ EXP ตลอดเวลา</h3>
        <p className="mb-2 text-xs text-[#55745d]">เฉพาะสมาชิกก๊วนที่เลือก • EXP รวมรอบเดี่ยวและรอบก๊วน • Handicap ปัจจุบัน (ประมาณการ)</p>
        {result.data.members.length===0?<p className="text-sm">ยังไม่มีสมาชิก</p>:<ol className="divide-y divide-[#e8efe6]">
          {result.data.members.slice(page*10,page*10+10).map((member,i)=>{
            const lv=experienceLevel(Number(member.exp));
            return <li key={i} className={`flex items-center gap-2 rounded-lg py-2 ${member.is_me?"bg-[#eef5ea]":""}`}>
              <span className="w-6 shrink-0 text-center text-sm font-bold tabular-nums">{member.position}</span>
              <GolfMonster exp={Number(member.exp)}/>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-bold">{member.player_name}{member.is_me?" (คุณ)":""}</p>
                <p className="text-xs text-[#55745d]">Lv.{lv.level} · {lv.stage} {lv.color}</p>
                <HandicapBadge value={member.handicap} />
              </div>
              <span className="shrink-0 text-right text-sm font-bold tabular-nums">{formatExp(Number(member.exp))}<span className="block text-[10px] font-normal">EXP</span></span>
            </li>;
          })}
        </ol>}
        {result.data.members.length>10 && <div className="mt-2 flex items-center justify-between gap-1 text-xs">
          <button type="button" data-golf-button="secondary" disabled={page===0} onClick={()=>setPage(p=>p-1)} className="min-h-11 rounded-xl px-2 disabled:opacity-40">ก่อนหน้า</button>
          <span>หน้า {page+1}/{Math.ceil(result.data.members.length/10)}</span>
          <button type="button" data-golf-button="secondary" disabled={(page+1)*10>=result.data.members.length} onClick={()=>setPage(p=>p+1)} className="min-h-11 rounded-xl px-2 disabled:opacity-40">ถัดไป</button>
        </div>}
      </div>
    </>}
    {showDetails && <details className="rounded-2xl border border-[#dce9d9] p-3 text-sm">
      <summary className="cursor-pointer font-bold">วิธีเก็บ EXP และทุกเลเวล</summary>
      <dl className="mt-3 space-y-1">
        {awards.map(([name,amount])=><div key={name} className="flex justify-between gap-2"><dt>{name}</dt><dd className="font-bold tabular-nums">{amount}</dd></div>)}
      </dl>
      <p className="my-3 text-xs leading-relaxed text-[#55745d]">นับสกอร์เดิมและใหม่ที่กรอกครบ 9 หรือ 18 หลุมของบัญชีนี้ในรอบเดี่ยวและรอบก๊วน ไม่รวมทัวร์นาเมนต์หรือสกอร์เพื่อนที่ไม่ได้ผูกบัญชี หลุมเดียวได้โบนัสอย่างเดียว ไม่มีพาร์จะนับเฉพาะโบนัสจบรอบหรือ Hole in One การแก้หรือลบสกอร์จะคำนวณ EXP ใหม่</p>
      <div className="space-y-2">
        {stages.map((name,row)=><div key={name} className="rounded-xl bg-[#f5f7ef] px-2 py-2">
          <h4 className="mb-1 font-bold">{name}</h4>
          <div className="grid grid-cols-5 gap-1 text-center">
            {thresholds.slice(row*5,row*5+5).map((xp,col)=><div key={xp} className="min-w-0">
              <GolfMonster exp={xp}/><p className="text-[10px]">Lv.{row*5+col+1}</p><p className="text-xs font-bold tabular-nums">{xp}</p>
            </div>)}
          </div>
        </div>)}
      </div>
    </details>}
  </section>
  </>;
}
function MyExperience({data}:{data:Experience["me"]}) {
  const lv=experienceLevel(Number(data.exp));
  return <div className="overflow-hidden text-white">
    <div className="flex items-center gap-3">
      <div className="rounded-2xl bg-[#f5f7ef] p-1"><GolfMonster exp={lv.exp} large/></div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-green-200">มอนสเตอร์ของฉัน</p>
        <h3 className="break-words text-lg font-bold leading-tight">Lv.{lv.level} {lv.stage}</h3>
        <p className="text-sm font-semibold text-green-100">{lv.color}</p>
        <p className="mt-1 text-xl font-bold tabular-nums">{formatExp(lv.exp)} <span className="text-xs">EXP</span></p>
        <p className="text-xs text-green-100">รอบที่ครบ {data.completed_rounds}</p>
      </div>
    </div>
    <div className="mt-3 h-3 overflow-hidden rounded-full bg-[#173e29]" role="progressbar" aria-label="ความคืบหน้าสู่เลเวลถัดไป" aria-valuenow={Math.round(lv.percent)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-[#b8eb72]" style={{width:`${lv.percent}%`}}/>
    </div>
    <p className="mt-1 text-xs text-green-100">{lv.next===null?"ถึงเลเวลสูงสุดแล้ว! EXP ยังสะสมต่อได้":`อีก ${formatExp(lv.remaining)} EXP ถึง Lv.${lv.level+1}`}</p>
  </div>;
}
