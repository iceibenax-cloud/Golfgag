"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { recoveryDestination } from "@/lib/passwordRecovery";
import { bangkokToday, collectRoundShortcuts, groupStartPath, type RoundListRow, type RoundShortcut, type ShortcutGroup } from "@/lib/homeRoundShortcuts";

type State = { status:"loading"|"login"|"error"|"ready"; groups:ShortcutGroup[]; rounds:RoundShortcut[]; groupError?:boolean; roundError?:boolean };
const empty = (status:State["status"]):State => ({status,groups:[],rounds:[]});
const roundFields="id,round_name,course_name,play_date,created_at,closed_at";

export default function HomeRoundQuickStart({onNavigate}:{onNavigate:(path:string)=>void}) {
  const [state,setState]=useState<State>(()=>empty("loading"));
  const [retry,setRetry]=useState(0);
  const [sheet,setSheet]=useState<"groups"|"rounds"|null>(null);
  const [selected,setSelected]=useState("");
  const [search,setSearch]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(recoveryDestination(window.location.hash)) return;
    let active=true,seq=0,userId:string|null=null,timer:ReturnType<typeof setTimeout>|undefined;
    async function load(){
      const request=++seq;
      try {
        const {data,error}=await supabase.auth.getUser();
        if(!active||request!==seq) return;
        if(data.user?.is_anonymous || (!data.user&&(!error||error.name==="AuthSessionMissingError"))) {
          userId=null;setState(empty("login"));setSheet(null);return;
        }
        if(error||!data.user) throw error || new Error("No account");
        const uid=data.user.id;
        if(userId!==uid){setState(empty("loading"));setSheet(null);}
        userId=uid;
        const today=bangkokToday();
        const [membership,personal,group]=await Promise.all([
          supabase.from("golf_group_members").select("group_id,golf_groups(id,group_name)").eq("user_id",uid),
          supabase.from("casual_rounds").select(roundFields).eq("user_id",uid).is("closed_at",null).lte("play_date",today)
            .order("play_date",{ascending:false}).order("created_at",{ascending:false}).limit(6),
          supabase.from("golf_rounds").select(`${roundFields},group_id,golf_round_players!inner(user_id)`)
            .eq("golf_round_players.user_id",uid).is("closed_at",null).lte("play_date",today)
            .order("play_date",{ascending:false}).order("created_at",{ascending:false}).limit(6),
        ]);
        if(!active||request!==seq)return;
        const groups:ShortcutGroup[]=[];
        if(!membership.error) for(const item of membership.data??[]){
          const g=Array.isArray(item.golf_groups)?item.golf_groups[0]:item.golf_groups;
          if(g?.id&&typeof g.group_name==="string"&&!groups.some(x=>x.id===g.id))groups.push(g);
        }
        groups.sort((a,b)=>a.group_name.localeCompare(b.group_name,"th"));
        const rounds=collectRoundShortcuts((personal.error?[]:personal.data??[]) as RoundListRow[],
          (group.error?[]:group.data??[]) as RoundListRow[],groups,today);
        setState({status:"ready",groups,rounds,groupError:!!membership.error,roundError:!!personal.error||!!group.error||!!membership.error});
      } catch {
        if(active&&request===seq){setState(empty("error"));setSheet(null);}
      }
    }
    void load();
    const onShow=()=>{void load();};
    const onVisible=()=>{if(document.visibilityState==="visible")void load();};
    window.addEventListener("pageshow",onShow);
    document.addEventListener("visibilitychange",onVisible);
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(event==="SIGNED_OUT"){seq++;userId=null;setState(empty("login"));setSheet(null);}
      else if(event==="SIGNED_IN" && session?.user.id!==userId){
        seq++;userId=null;setState(empty("loading"));setSheet(null);
        if(timer)clearTimeout(timer);
        timer=setTimeout(()=>{if(active)void load();},0);
      }
    });
    return()=>{active=false;seq++;subscription.unsubscribe();if(timer)clearTimeout(timer);window.removeEventListener("pageshow",onShow);document.removeEventListener("visibilitychange",onVisible);};
  },[retry]);

  useEffect(()=>{
    const el=dialog.current;
    if(sheet && el && !el.open)el.showModal();
    else if(!sheet && el?.open)el.close();
  },[sheet]);

  function openGroups(){
    if(state.status==="login"){onNavigate("/login");return;}
    if(state.status==="error" || state.groupError){setRetry(r=>r+1);return;}
    if(state.status!=="ready")return;
    if(state.groups.length===1){onNavigate(groupStartPath(state.groups[0].id));return;}
    setSelected(state.groups[0]?.id??"");setSearch("");setSheet("groups");
  }

  const latest=state.rounds[0];
  const visibleGroups=state.groups.filter(g=>g.group_name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const selectedGroup=state.groups.find(g=>g.id===selected);
  return <section className="rounded-3xl border border-green-100 bg-white p-4 shadow-sm sm:p-6" aria-labelledby="start-round-shortcut">
    <h2 id="start-round-shortcut" className="text-xl font-bold">เริ่มออกรอบ</h2>
    <p className="mt-1 text-sm text-gray-500">เลือกเล่นแบบที่ต้องการ</p>
    <div className="mt-3 grid grid-cols-2 gap-2 sm:gap-3">
      <button data-golf-button="choice" data-home-menu="tile" type="button" onClick={()=>onNavigate("/start-round")}
        className="min-w-0 rounded-2xl border border-green-200 bg-[#e9f3e7] p-3 text-left text-[#24452f] transition active:scale-95">
        <span className="block text-2xl" aria-hidden="true">🏌️</span><span className="mt-1 block font-bold">ส่วนตัว</span>
        <span className="mt-1 block text-xs">จดของฉันและ Guest</span>
      </button>
      <button data-golf-button="primary" data-home-menu="hero" type="button" onClick={openGroups} disabled={state.status==="loading"}
        className="min-w-0 rounded-2xl bg-[#2f7048] p-3 text-left text-white transition active:scale-95 disabled:opacity-70">
        <span className="block text-2xl" aria-hidden="true">👥</span><span className="mt-1 block font-bold">เป็นก๊วน</span>
        <span className="mt-1 block text-xs">{state.status==="loading"?"กำลังโหลดก๊วน...":state.status==="error"||state.groupError?"แตะลองใหม่":"เลือกก๊วนและผู้เล่น"}</span>
      </button>
    </div>
    {latest && <div className="mt-3 border-t border-green-100 pt-3">
      <div className="flex items-center gap-2">
        <span className="shrink-0 rounded-xl bg-green-50 p-2 text-xl" aria-hidden="true">⛳</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">รอบที่ยังเล่นอยู่</p>
          <p className="truncate text-xs text-gray-600">{latest.groupName?latest.groupName+" · ":"ส่วนตัว · "}{latest.round_name}</p>
          <p className="truncate text-xs text-gray-500">{latest.course_name}</p>
        </div>
        <button data-golf-button="primary" type="button" onClick={()=>onNavigate(latest.path)}
          className="shrink-0 rounded-xl bg-[#2f7048] px-3 py-2 text-sm font-bold text-white">เล่นต่อ</button>
      </div>
      {state.rounds.length>1 && <button data-golf-button="text" type="button" onClick={()=>setSheet("rounds")} className="mt-1 w-full rounded-lg py-2 text-xs font-bold text-green-800">ดูรอบที่ยังไม่จบอื่น ๆ</button>}
    </div>}
    {state.status==="ready"&&state.roundError&&<p className="mt-2 text-xs text-gray-500">โหลดรอบบางส่วนไม่สำเร็จ <button data-golf-button="text" type="button" onClick={()=>setRetry(r=>r+1)} className="underline">ลองใหม่</button></p>}
    <dialog ref={dialog} aria-labelledby="quick-round-sheet-title" onClose={()=>setSheet(null)}
      onClick={e=>{if(e.target===e.currentTarget){const rect=e.currentTarget.getBoundingClientRect();if(e.clientY<rect.top||e.clientX<rect.left||e.clientX>rect.right||e.clientY>rect.bottom)dialog.current?.close();}}}
      className="fixed inset-x-0 bottom-0 top-auto mx-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 text-[#24452f] shadow-xl backdrop:bg-[#173928]/60">
      <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-gray-300" aria-hidden="true"/>
      <div className="flex items-center justify-between gap-2"><h2 id="quick-round-sheet-title" className="text-lg font-bold">{sheet==="rounds"?"เลือกรอบที่จะเล่นต่อ":"เลือกก๊วนที่จะออกรอบ"}</h2>
        <button data-golf-button="icon" aria-label="ปิด" type="button" onClick={()=>dialog.current?.close()} className="rounded-lg px-3 py-1 text-lg text-gray-600">×</button></div>
      {sheet==="groups"&&<>
        <p className="mt-1 text-sm text-gray-500">เลือกจากก๊วนที่คุณเป็นสมาชิก</p>
        {state.groups.length===0?<div className="mt-4 rounded-xl bg-green-50 p-4 text-sm">คุณยังไม่ได้เข้าก๊วน
          <button data-golf-button="primary" type="button" onClick={()=>{dialog.current?.close();onNavigate("/group");}} className="mt-3 block w-full rounded-xl bg-green-700 px-3 py-3 text-white font-bold">ไปก๊วนของฉัน</button></div>:<>
          {state.groups.length>6&&<input aria-label="ค้นหาก๊วน" placeholder="ค้นหาก๊วน" value={search} onChange={e=>setSearch(e.target.value)} className="mt-3 w-full rounded-xl border border-green-200 px-3 py-2 text-sm"/>}
          <div className="mt-3 max-h-[45dvh] space-y-2 overflow-y-auto" role="radiogroup" aria-label="เลือกก๊วน">
            {visibleGroups.map(g=><label key={g.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 ${selected===g.id?"border-green-600 bg-green-50":"border-green-100 bg-white"}`}>
              <span className="min-w-0 break-words font-bold">👥 {g.group_name}</span>
              <input type="radio" name="quick-start-group" checked={selected===g.id} onChange={()=>setSelected(g.id)} className="h-5 w-5 shrink-0 accent-green-700"/>
            </label>)}
            {!visibleGroups.length&&<p className="p-3 text-sm text-gray-500">ไม่พบก๊วน</p>}
          </div>
          <button data-golf-button="primary" type="button" disabled={!selectedGroup} onClick={()=>{if(selectedGroup){dialog.current?.close();onNavigate(groupStartPath(selectedGroup.id));}}}
            className="mt-4 w-full rounded-xl bg-green-700 px-3 py-3 font-bold text-white disabled:opacity-50">สร้างรอบก๊วน</button>
          <p className="mt-2 text-center text-xs text-gray-500">ไปยังแบบฟอร์มเลือกสนาม ผู้เล่น และ Guest โดยตรง</p>
        </>}
      </>}
      {sheet==="rounds"&&<div className="mt-3 max-h-[55dvh] space-y-2 overflow-y-auto">
        {state.rounds.map(r=><button data-golf-button="secondary" type="button" key={r.path} onClick={()=>{dialog.current?.close();onNavigate(r.path);}}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-green-100 p-3 text-left">
          <span className="min-w-0"><span className="block break-words text-sm font-bold">{r.round_name}</span><span className="block break-words text-xs text-gray-500">{r.groupName||"ส่วนตัว"} · {r.course_name}</span></span>
          <span className="shrink-0 text-xs font-bold text-green-800">เล่นต่อ</span>
        </button>)}
      </div>}
    </dialog>
  </section>;
}
