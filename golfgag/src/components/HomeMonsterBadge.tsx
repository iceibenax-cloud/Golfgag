"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { experienceLevel, formatExp } from "@/lib/golfExperience";
import { recoveryDestination } from "@/lib/passwordRecovery";
import GolfMonster from "./GolfMonster";

type Badge = {state:"loading"|"login"|"error"}|{state:"ready";exp:number};

export default function HomeMonsterBadge() {
  const [badge,setBadge]=useState<Badge>({state:"loading"});
  useEffect(()=>{
    // The homepage also receives password recovery callbacks; never start an XP
    // request or subscribe to auth during that isolated recovery handoff.
    if(recoveryDestination(window.location.hash)) return;
    let active=true, sequence=0;
    let userId:string|null=null;
    let timer:ReturnType<typeof setTimeout>|undefined;
    async function load() {
      const request=++sequence;
      try {
        const {data,error}=await supabase.auth.getUser();
        if(!active||request!==sequence)return;
        if(data.user?.is_anonymous || (!data.user&&(!error || error.name==="AuthSessionMissingError"))) {
          userId=null;setBadge({state:"login"});return;
        }
        if(error||!data.user)throw error;
        if(userId!==data.user.id) setBadge({state:"loading"});
        userId=data.user.id;
        // Personal-only RPC. No group roster or other players' stats are fetched.
        const result=await supabase.rpc("get_golf_experience",{p_group_id:null});
        if(!active||request!==sequence)return;
        const exp=Number(result.data?.me?.exp);
        if(result.error || result.data?.me?.exp==null || !Number.isFinite(exp)||exp<0)throw new Error("EXP unavailable");
        setBadge({state:"ready",exp});
      } catch {
        if(active&&request===sequence)setBadge({state:"error"});
      }
    }
    void load();
    const refresh=()=>{if(document.visibilityState==="visible")void load();};
    const onShow=(event:PageTransitionEvent)=>{if(event.persisted)void load();};
    window.addEventListener("pageshow",onShow);
    document.addEventListener("visibilitychange",refresh);
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(event==="SIGNED_OUT") {
        sequence++;userId=null;setBadge({state:"login"});
        if(timer)clearTimeout(timer);
      } else if(event==="SIGNED_IN"&&session?.user.id!==userId) {
        sequence++;userId=null;setBadge({state:"loading"});
        if(timer)clearTimeout(timer);
        // Auth event callbacks must not await further Supabase calls.
        timer=setTimeout(()=>{if(active)void load();},0);
      }
    });
    return ()=>{
      active=false;sequence++;
      if(timer)clearTimeout(timer);
      subscription.unsubscribe();
      window.removeEventListener("pageshow",onShow);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[]);

  if(badge.state==="ready") {
    const lv=experienceLevel(badge.exp);
    return <Link href="/ranking"
      aria-label={`มอนสเตอร์ของฉัน Lv.${lv.level} ${lv.stage} ${lv.color} ${formatExp(lv.exp)} EXP เปิด Ranking`}
      className="flex w-[78px] shrink-0 flex-col items-center rounded-2xl border border-white/15 bg-white/10 px-1 pb-1.5 text-center text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:w-24">
      <GolfMonster exp={lv.exp} home/>
      <span className="text-xs font-bold leading-tight">Lv.{lv.level} {lv.stage}</span>
    </Link>;
  }
  return <Link href={badge.state==="login"?"/login":"/ranking"}
    aria-label={badge.state==="login"?"เข้าสู่ระบบเพื่อดูมอนสเตอร์":"ดูมอนสเตอร์ใน Ranking"}
    className="flex min-h-20 w-[78px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-white/15 bg-white/10 px-1 text-center text-xs text-white sm:w-24">
    <span aria-hidden="true" className="text-2xl">{badge.state==="login"?"⛳":"✦"}</span>
    <span>{badge.state==="loading"?"กำลังโหลด…":badge.state==="login"?"เข้าสู่ระบบ":"ดู Level"}</span>
  </Link>;
}
