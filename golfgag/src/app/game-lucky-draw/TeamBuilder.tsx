"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { MAX_PLAYERS, MAX_TEAMS, MAX_INPUT_LENGTH, parseNames, autoSizes, average, divideTeams, hcpText, parseHandicap, spread, swapPlayers, teamName, teamSummary, type TeamMode, type TeamPlayer } from "./draw";

type Group={id:string;group_name:string};
type Draft={id:string;name:string;hcp:string;selected:boolean;guest:boolean};
type Row={user_id:string;player_name:string;handicap:number|null};
const field="w-full min-h-11 rounded-xl border border-[#9bad9e] bg-white px-3 py-2 text-base";
const secondary="min-h-11 rounded-xl border border-[#9bad9e] px-3 py-2 text-sm font-bold disabled:opacity-40";
const primary="min-h-11 rounded-xl bg-[#2f7048] px-3 py-2 font-bold text-white disabled:opacity-40";
const newGuest=(name:string,hcp=""):Draft=>({id:"guest:"+crypto.randomUUID(),name,hcp,guest:true,selected:true});
const asPlayers=(list:Draft[]):TeamPlayer[]=>list.filter(p=>p.selected).map(p=>({id:p.id,name:p.name,handicap:parseHandicap(p.hcp)}));

export function TeamBuilder(){
 const [userId,setUserId]=useState<string|null>(null);
 const [authReady,setAuthReady]=useState(false);
 const [groups,setGroups]=useState<Group[]>([]);
 const [group,setGroup]=useState("");
 const [groupError,setGroupError]=useState("");
 const [loading,setLoading]=useState(false);
 const [mode,setMode]=useState<TeamMode>("random");
 const [draft,setDraft]=useState<Draft[]>([]);
 const [count,setCount]=useState(2);
 const [custom,setCustom]=useState(false);
 const [customSizes,setCustomSizes]=useState<number[]>([]);
 const [query,setQuery]=useState("");
 const [page,setPage]=useState(0);
 const [name,setName]=useState("");
 const [guestHcp,setGuestHcp]=useState("");
 const [bulk,setBulk]=useState("");
 const [teams,setTeams]=useState<TeamPlayer[][]>([]);
 const [locked,setLocked]=useState<boolean[]>([]);
 const [swapOpen,setSwapOpen]=useState(false);
 const [first,setFirst]=useState("");
 const [second,setSecond]=useState("");
 const [error,setError]=useState("");
 const [status,setStatus]=useState("");

 function clearResult(){setTeams([]);setLocked([]);setSwapOpen(false);setFirst("");setSecond("");setError("");setStatus("");}
 useEffect(()=>{
  let alive=true;
  void supabase.auth.getUser().then(({data})=>{if(alive){setUserId(data.user?.id??null);setAuthReady(true);}}).catch(()=>{if(alive)setAuthReady(true);});
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{if(alive){setUserId(session?.user?.id??null);setAuthReady(true);}});
  return()=>{alive=false;subscription.unsubscribe();};
 },[]);
 // No prior account's roster/result survives an account switch.
 useEffect(()=>{
  let alive=true;
  setGroup("");setGroups([]);setDraft([]);setQuery("");setPage(0);clearResult();setGroupError("");
  if(!userId)return;
  void (async()=>{
   try{
    const {data,error}=await supabase.from("golf_group_members").select("golf_groups(id,group_name)").eq("user_id",userId);
    if(error)throw error;
    if(alive)setGroups((data??[]).flatMap(row=>((row.golf_groups??[]) as unknown as Group|Group[])).sort((a,b)=>a.group_name.localeCompare(b.group_name,"th")));
   }catch{if(alive)setGroupError("โหลดก๊วนไม่ได้ ยังเพิ่มรายชื่อเองได้");}
  })();
  return()=>{alive=false;};
 },[userId]);
 useEffect(()=>{
  let alive=true;
  setDraft([]);setPage(0);setQuery("");clearResult();setGroupError("");
  if(!group||!userId){setLoading(false);return;}
  setLoading(true);
  void(async()=>{
   try{
    const {data,error}=await supabase.rpc("get_golf_team_roster",{p_group_id:group});
    if(error)throw error;
    if(alive)setDraft(((data??[]) as Row[]).map(p=>({id:p.user_id,name:p.player_name,hcp:p.handicap==null?"":String(p.handicap),selected:false,guest:false})));
   }catch{if(alive)setGroupError("โหลดรายชื่อก๊วนไม่สำเร็จ ลองเลือกก๊วนใหม่");}
   finally{if(alive)setLoading(false);}
  })();
  return()=>{alive=false;};
 },[group,userId]);
 const selected=draft.filter(p=>p.selected);
 const sizes=custom?customSizes:autoSizes(selected.length,count);
 const matched=useMemo(()=>draft.filter(p=>p.name.toLocaleLowerCase("th").includes(query.trim().toLocaleLowerCase("th"))),[draft,query]);
 const pageSize=10, shown=matched.slice(page*pageSize,(page+1)*pageSize);
 const gap=spread(teams);
 const unlocked=teams.flatMap((t,i)=>locked[i]?[]:t.map(p=>({p,i})));
 const lineText=teamSummary(teams,mode);
 function setPlayer(id:string,patch:Partial<Draft>){setDraft(d=>d.map(p=>p.id===id?{...p,...patch}:p));clearResult();}
 function addGuest(){
  try{
   const n=name.trim().replace(/\s+/g," ").normalize("NFC");
   if(!n||n.length>60)throw new Error("ใส่ชื่อผู้เล่น 1–60 ตัวอักษร");
   if(draft.length>=MAX_PLAYERS)throw new Error("เพิ่มผู้เล่นได้ไม่เกิน 200 คน");
   if(draft.some(p=>p.name.toLowerCase()===n.toLowerCase()))throw new Error("ชื่อซ้ำ ให้ใส่ชื่อเล่นหรือหมายเลขต่อท้าย");
   parseHandicap(guestHcp);setDraft(d=>[...d,newGuest(n,guestHcp)]);setName("");setGuestHcp("");setQuery("");setPage(Math.floor(draft.length/pageSize));clearResult();
  }catch(e){setError(e instanceof Error?e.message:"เพิ่มรายชื่อไม่ได้");}
 }
 function addBulk(){
  try{
   const names=parseNames(bulk);if(draft.length+names.length>MAX_PLAYERS)throw new Error("เพิ่มผู้เล่นได้ไม่เกิน 200 คน");
   if(names.some(n=>draft.some(p=>p.name.toLowerCase()===n.toLowerCase())))throw new Error("มีชื่อซ้ำกับผู้เล่นเดิม");
   setDraft(d=>[...d,...names.map(n=>newGuest(n))]);setBulk("");setPage(0);setQuery("");clearResult();
  }catch(e){setError(e instanceof Error?e.message:"เพิ่มรายชื่อไม่ได้");}
 }
 function chooseMode(next:TeamMode){if(mode===next)return;setMode(next);clearResult();}
 function chooseCount(n:number){setCount(n);setCustomSizes(autoSizes(selected.length,n).length?autoSizes(selected.length,n):Array(n).fill(1));clearResult();}
 function allocate(){
  try{
   const next=divideTeams(asPlayers(draft),sizes,mode,teams,locked);
   setTeams(next);setLocked(locked.length===next.length?locked:Array(next.length).fill(false));setSwapOpen(false);setFirst("");setSecond("");setError("");setStatus("");
  }catch(e){setError(e instanceof Error?e.message:"แบ่งทีมไม่สำเร็จ");}
 }
 function exchange(){try{setTeams(swapPlayers(teams,first,second,locked));setFirst("");setSecond("");setSwapOpen(false);setError("");}catch(e){setError(e instanceof Error?e.message:"สลับไม่ได้");}}
 function saveResult(){
  const file=new Blob(["\ufeff",lineText],{type:"text/plain;charset=utf-8"});
  const url=URL.createObjectURL(file),a=document.createElement("a");a.href=url;a.download=`Golfgag-teams-${new Date().toISOString().slice(0,10)}.txt`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  setStatus("บันทึกเป็นไฟล์ข้อความบนอุปกรณ์แล้ว");
 }
 return <section id="game-teams" aria-labelledby="teams-title" className="space-y-3">
  <h2 id="teams-title" className="text-xl font-bold">{teams.length?"ผลแบ่งทีม":"ตั้งค่าแบ่งทีม"}</h2>
  <div role="group" aria-label="วิธีแบ่งทีม" className="grid grid-cols-2 gap-2 rounded-2xl bg-[#eef5ea] p-2">
   {([["random","🎲 สุ่มทีม"],["balanced","⚖ ทีมสมดุล HCP"]] as const).map(([v,label])=><button key={v} data-golf-button="choice" type="button" aria-pressed={mode===v} onClick={()=>chooseMode(v)} className={`min-h-11 rounded-xl px-1 text-sm font-bold ${mode===v?"bg-[#2f7048] text-white":""}`}>{label}</button>)}
  </div>
  {!teams.length?<div className="space-y-3">
   <p className="text-sm text-[#55745d]">{mode==="balanced"?"กระจายผู้เล่นให้ Handicap เฉลี่ยของแต่ละทีมใกล้กันที่สุดที่หาได้":"สุ่มผู้เล่นโดยไม่ใช้ Handicap"}</p>
   <label className="block text-sm font-bold">เลือกรายชื่อจากก๊วน
    <select className={`${field} mt-1`} value={group} onChange={e=>setGroup(e.target.value)} disabled={!authReady}><option value="">ใส่รายชื่อเอง</option>{groups.map(g=><option key={g.id} value={g.id}>{g.group_name}</option>)}</select>
   </label>
   {groupError&&<p role="alert" className="text-sm text-red-700">{groupError}</p>}
   {loading&&<p role="status" className="text-sm">กำลังโหลดสมาชิกและ Handicap…</p>}
   <div className="grid grid-cols-2 gap-2">
    <label className="text-sm font-bold">จำนวนทีม<select className={`${field} mt-1`} value={count} onChange={e=>chooseCount(Number(e.target.value))}>{Array.from({length:MAX_TEAMS-1},(_,i)=><option key={i+2} value={i+2}>{i+2} ทีม</option>)}</select></label>
    <label className="text-sm font-bold">จำนวนคนต่อทีม<select className={`${field} mt-1`} value={custom?"custom":"auto"} onChange={e=>{setCustom(e.target.value==="custom");setCustomSizes(autoSizes(selected.length,count).length?autoSizes(selected.length,count):Array(count).fill(1));clearResult();}}><option value="auto">อัตโนมัติ</option><option value="custom">กำหนดเอง</option></select></label>
   </div>
   {custom?<div className="grid grid-cols-2 gap-2">{customSizes.map((n,i)=><label key={i} className="text-xs font-bold">{teamName(i)} (คน)<input className={field} aria-label={`จำนวนคน ${teamName(i)}`} type="number" min={1} max={MAX_PLAYERS} value={n||""} onChange={e=>{setCustomSizes(a=>a.map((x,j)=>i===j?Number(e.target.value):x));clearResult();}}/></label>)}</div>:sizes.length>0&&<p className="text-xs text-[#55745d]">{sizes.map((n,i)=>`${teamName(i)} ${n} คน`).join(" · ")}</p>}
   <div className="flex items-center justify-between gap-1"><h3 className="font-bold">ผู้เล่นที่เลือก ({selected.length} คน)</h3>{draft.length>0&&<div className="flex gap-2 text-xs"><button data-golf-button="text" type="button" className="font-bold underline" onClick={()=>{setDraft(d=>d.map(p=>({...p,selected:true})));clearResult();}}>เลือกทั้งหมด</button><button data-golf-button="text" type="button" className="underline" onClick={()=>{setDraft(d=>d.map(p=>({...p,selected:false})));clearResult();}}>ล้าง</button></div>}</div>
   {draft.length>10&&<input type="search" className={field} placeholder="ค้นหาชื่อผู้เล่น" aria-label="ค้นหาผู้เล่น" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>}
   {draft.length===0&&!loading?<p className="rounded-xl bg-[#eef5ea] p-3 text-sm">เลือกก๊วนหรือเพิ่มรายชื่อผู้เล่นด้านล่าง</p>:<div className="divide-y divide-[#e8efe6] rounded-xl border border-[#dce9d9] px-2">
    {shown.map(p=><div key={p.id} className="flex items-center gap-2 py-2">
     <label className="flex min-w-0 flex-1 items-center gap-2 text-sm"><input type="checkbox" checked={p.selected} onChange={e=>setPlayer(p.id,{selected:e.target.checked})} className="size-5 shrink-0 accent-[#2f7048]"/><span className="min-w-0 break-words">{p.name}{p.guest&&<span className="ml-1 text-[10px] text-[#765731]">Guest</span>}</span></label>
     <label className="flex shrink-0 items-center gap-1 text-[11px]">HCP <input aria-label={`HCP ${p.name}`} type="number" inputMode="decimal" step="0.1" min="-100" max="999" value={p.hcp} placeholder="–" onChange={e=>setPlayer(p.id,{hcp:e.target.value})} className="w-16 rounded-lg border border-[#a9bea8] px-1 py-2 text-right text-sm font-bold tabular-nums"/></label>
     {p.guest&&<button data-golf-button="text" type="button" aria-label={`ลบ ${p.name}`} className="text-sm text-red-700" onClick={()=>{setDraft(d=>d.filter(x=>x.id!==p.id));setPage(0);clearResult();}}>×</button>}
    </div>)}
    {shown.length===0&&<p className="p-3 text-sm">ไม่พบรายชื่อ</p>}
   </div>}
   {matched.length>pageSize&&<div className="flex items-center justify-between text-xs"><button data-golf-button="secondary" type="button" className={secondary} disabled={page===0} onClick={()=>setPage(p=>p-1)}>ก่อนหน้า</button><span>หน้า {page+1}/{Math.ceil(matched.length/pageSize)}</span><button data-golf-button="secondary" type="button" className={secondary} disabled={(page+1)*pageSize>=matched.length} onClick={()=>setPage(p=>p+1)}>ถัดไป</button></div>}
   <details className="rounded-xl border border-[#dce9d9] p-3"><summary className="cursor-pointer text-sm font-bold">＋ เพิ่ม Guest / ใส่ HCP เอง</summary>
    <div className="mt-3 grid grid-cols-[1fr_90px] gap-2"><label className="text-xs">ชื่อผู้เล่น<input value={name} onChange={e=>setName(e.target.value)} maxLength={60} placeholder="ชื่อเล่น" className={field}/></label><label className="text-xs">HCP<input type="number" step=".1" value={guestHcp} onChange={e=>setGuestHcp(e.target.value)} placeholder="–" className={field}/></label></div>
    <button data-golf-button="secondary" className={`${secondary} mt-2 w-full`} type="button" onClick={addGuest}>เพิ่มผู้เล่น</button>
    <label className="mt-3 block text-xs">หรือวางหลายชื่อ (คนละบรรทัด)<textarea className={field} rows={3} maxLength={MAX_INPUT_LENGTH} value={bulk} onChange={e=>setBulk(e.target.value)} placeholder={"ไอซ์\nอาร์ต"}/></label>
    <button data-golf-button="secondary" type="button" className={`${secondary} w-full`} onClick={addBulk}>เพิ่มหลายชื่อ</button>
   </details>
   <p className="text-xs text-[#55745d]">HCP ดึงจากสถิติปัจจุบัน (ประมาณการ) แก้เฉพาะการแบ่งทีมครั้งนี้ได้ ไม่แก้โปรไฟล์ · โหมดสมดุลต้องมี HCP ครบทุกคน</p>
   <button data-golf-button="primary" type="button" disabled={loading} className={`${primary} w-full`} onClick={allocate}>{mode==="random"?"🎲 สุ่มแบ่งทีม":"⚖ แบ่งทีมสมดุล"}</button>
  </div>:<div className="space-y-3">
   <div className="flex items-center justify-between text-sm"><span>ผู้เล่น {teams.flat().length} คน · {teams.length} ทีม</span><button data-golf-button="text" className="font-bold underline" type="button" onClick={clearResult}>แก้ไขรายชื่อ</button></div>
   <div className={`rounded-xl p-3 text-center ${mode==="random"?"bg-amber-50":"bg-[#eef5ea]"}`}><p className="text-xs">ส่วนต่าง HCP เฉลี่ย</p><p className="text-2xl font-bold tabular-nums">{hcpText(gap)}</p><p className="text-xs">{gap===null?"มีผู้เล่นที่ยังไม่มี HCP":mode==="random"?"สุ่มโดยไม่ใช้ Handicap":"ทีมสมดุลตาม HCP (ค่าประมาณ)"}</p></div>
   {teams.map((team,i)=><article key={i} className={`rounded-2xl border p-3 ${i%2?"border-blue-100 bg-blue-50/50":"border-[#dce9d9] bg-[#f5f9f3]"}`}>
    <div className="flex items-center justify-between gap-1"><h3 className="font-bold">{teamName(i)} · {team.length} คน</h3><button data-golf-button="choice" className="rounded-lg border border-[#a9bea8] bg-white px-2 py-2 text-xs font-bold" aria-pressed={locked[i]} onClick={()=>{setLocked(l=>l.map((x,j)=>i===j?!x:x));setSwapOpen(false);setFirst("");setSecond("");}} type="button">{locked[i]?"🔒 ปลดล็อก":"🔓 ล็อกทีม"}</button></div>
    <p className="my-2 text-xs text-[#55745d]">HCP เฉลี่ย <strong className="text-xl tabular-nums">{hcpText(average(team))}</strong></p>
    <ul>{team.map(p=><li key={p.id} className="flex justify-between gap-2 border-t border-[#dce9d9] py-2 text-sm"><span className="min-w-0 break-words">{p.name}</span><strong className="shrink-0 tabular-nums">{hcpText(p.handicap)}</strong></li>)}</ul>
   </article>)}
   <div className="grid grid-cols-2 gap-2"><button data-golf-button="secondary" type="button" className={secondary} onClick={allocate} disabled={locked.filter(x=>!x).length<2}>↻ แบ่งใหม่</button><button data-golf-button="secondary" type="button" className={secondary} disabled={locked.filter(x=>!x).length<2} onClick={()=>setSwapOpen(v=>!v)}>⇄ สลับผู้เล่น</button></div>
   {swapOpen&&<div className="space-y-2 rounded-xl border p-3"><label className="block text-xs">ผู้เล่นคนที่ 1<select aria-label="ผู้เล่นคนที่ 1" className={field} value={first} onChange={e=>{setFirst(e.target.value);setSecond("");}}><option value="">เลือกคนแรก</option>{unlocked.map(({p,i})=><option key={p.id} value={p.id}>{teamName(i)} · {p.name}</option>)}</select></label><label className="block text-xs">ผู้เล่นคนที่ 2<select aria-label="ผู้เล่นคนที่ 2" className={field} value={second} onChange={e=>setSecond(e.target.value)}><option value="">เลือกคนที่สอง</option>{unlocked.filter(({i})=>!teams[i].some(p=>p.id===first)).map(({p,i})=><option key={p.id} value={p.id}>{teamName(i)} · {p.name}</option>)}</select></label><button data-golf-button="primary" className={`${primary} w-full`} disabled={!first||!second} type="button" onClick={exchange}>ยืนยันสลับผู้เล่น</button></div>}
   <div className="grid grid-cols-2 gap-2"><button data-golf-button="secondary" type="button" className={secondary} onClick={saveResult}>บันทึกผล (.txt)</button><a className={`${primary} flex items-center justify-center bg-[#169e48]`} href={`https://line.me/R/msg/text/?${encodeURIComponent(lineText)}`} target="_blank" rel="noopener noreferrer">แชร์ LINE</a></div>
   {status&&<p role="status" className="text-xs">{status}</p>}
  </div>}
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
 </section>;
}
