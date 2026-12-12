"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import TournamentShareResults from "./TournamentShareResults";
import { csvCell } from "./matchPlayCsv";

type Side = -1 | 0 | 1;
type Match = {
  id: string; a: string; b: string; first_hole: number; holes: number | null;
  allow_draw: boolean | null; outcomes: Side[]; pending: Side | null;
  proposed_by: Side | null; side: Side | null; winner: Side | null;
  captain: boolean; members_a?: string[] | null; members_b?: string[] | null; team_rule?: string | null;
  finish: "decided" | "draw" | "concession" | null; revision: number;
};
type Player = { key: string; name: string };
type MatchData = { owner: boolean; status: string; course_holes: number; team_size: number; players: Player[]; matches: Match[] };
type Args = Record<string, string | number | boolean | string[]>;

const button = "min-h-11 rounded-xl border border-green-200 px-3 py-2 text-sm font-semibold disabled:opacity-50";
const errors: Record<string,string> = {
  INVALID_TEAM_NAMES: "ตั้งชื่อทีมไม่ซ้ำ ชื่อละไม่เกิน 48 ตัวอักษร",
  INVALID_TEAM_SIZE: "รายการทีมต้องกำหนดสมาชิก 2–4 คนต่อทีม",
  MATCH_TERMS_REQUIRED: "โปรดเลือกกติกาดวลแต่ละหลุมให้ตรงกับขนาดทีม",
  MATCH_CHANGED: "ข้อมูลคู่นี้เปลี่ยนไปแล้ว กรุณากดอัปเดตแล้วลองใหม่",
  MATCH_SETUP_CLOSED: "จัดคู่และเริ่มได้เฉพาะวันแข่งขัน ก่อนเริ่มรอบ",
  MATCHES_NOT_FINAL: "ยังมีคู่ที่แข่งไม่จบ จึงประกาศผลไม่ได้",
  MATCH_CLOSED: "คู่นี้จบการแข่งขันแล้ว",
  INVALID_PAIR: "เลือกผู้เล่นคนละคน และตรวจว่าผู้เช็กอินทุกคนมีคู่และยังอยู่ในงาน",
  INVALID_LAYOUT: "หลุมเริ่มไม่ถูกต้อง หรือข้อมูลสนามไม่ครบ",
  INVALID_PROPOSAL: "ข้อมูลผลหลุมเปลี่ยนแล้ว กรุณาอัปเดต",
};
const teamRules: Record<string,string> = {
  aggregate: "รวมจำนวนตีของสมาชิกทั้งทีม",
  scramble: "Scramble: เลือกลูกที่ดีที่สุด แล้วเล่นต่อจากจุดนั้น",
  four_ball: "Four-Ball: ใช้จำนวนตีต่ำสุดของสมาชิกแต่ละคู่",
  foursomes: "Foursomes: คู่ละหนึ่งลูก ตีสลับกัน",
};
const name = (m: Match, side: Side) => side === 1 ? m.a : side === -1 ? m.b : "เสมอ";
const holeAt = (m: Match, index: number) => m.holes ? ((m.first_hole - 1 + index) % m.holes) + 1 : m.first_hole;

export function matchStatus(m: Match) {
  if (m.finish === "draw") return "เสมอ";
  if (m.finish === "concession" && m.winner) return name(m,m.winner) + " ชนะ (อีกฝ่ายยอมแพ้)";
  const lead = m.outcomes.reduce<number>((total, result) => total + result, 0);
  const left = Math.max(0,(m.holes ?? 0) - m.outcomes.length);
  if (m.finish === "decided" && m.winner) {
    const result = left ? `${Math.abs(lead)} & ${left}` : m.outcomes.length > (m.holes ?? 0) ? `${m.outcomes.length} หลุม` : `${Math.abs(lead)} up`;
    return `${name(m,m.winner)} ชนะ ${result}`;
  }
  if (!m.holes) return `เริ่มหลุม ${m.first_hole}`;
  if (!left) return "เสมอ — เล่นหลุมต่อเวลา";
  return lead ? `${name(m,lead > 0 ? 1 : -1)} นำ ${Math.abs(lead)} หลุม` : "เสมอ";
}

export default function TournamentMatchPlay({ id, refresh, onStatusChange }: {
  id: string; refresh: number; onStatusChange: (status: "in_progress" | "completed") => void;
}) {
  const [data,setData] = useState<MatchData | null>(null);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [a,setA] = useState("");
  const [b,setB] = useState("");
  const [teamA,setTeamA] = useState<string[]>([]);
  const [teamB,setTeamB] = useState<string[]>([]);
  const [nameA,setNameA] = useState("");
  const [nameB,setNameB] = useState("");
  const [teamRule,setTeamRule] = useState("aggregate");
  const [first,setFirst] = useState("1");
  const [draw,setDraw] = useState(false);
  const inFlight = useRef(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true); setError("");
    try {
      const { data, error } = await supabase.rpc("get_golf_tournament_matches",{p_tournament_id:id});
      if (request !== latest.current) return;
      if (error) { setError("โหลดคู่แข่งขันไม่สำเร็จ กรุณาลองใหม่"); return; }
      setData(data as MatchData | null);
    } catch {
      if (request === latest.current) setError("โหลดคู่แข่งขันไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      if (request === latest.current) setLoading(false);
    }
  },[id]);

  const invalidateLoads=useCallback(()=>{latest.current++;},[]);
  useEffect(() => {
    let active=true;
    void Promise.resolve().then(()=>{if(active) return load();});
    return ()=>{active=false;invalidateLoads();};
  },[load,refresh,invalidateLoads]);

  async function change(action: string, args: Args, confirmation?: string) {
    if (inFlight.current || loading || (confirmation && !window.confirm(confirmation))) return;
    inFlight.current = true;
    setBusy(true); setError("");
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_match",{p_tournament_id:id,p_action:action,p_args:args});
      if (error || data !== true) {
        setError(errors[error?.message ?? ""] ?? "บันทึกไม่สำเร็จ ลองอัปเดตข้อมูล");
        return;
      }
      if (action === "pair") { setA(""); setB(""); setTeamA([]); setTeamB([]); setNameA(""); setNameB(""); }
      if (action === "start") onStatusChange("in_progress");
      else if (action === "publish") onStatusChange("completed");
      await load();
    } catch {
      setError("บันทึกไม่สำเร็จ ลองอัปเดตข้อมูล");
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  function exportResults() {
    if (!data?.owner || data.status !== "completed") return;
    const lines = [[...(data.team_size>1?["ทีม A","ทีม B"]:["ผู้เล่น A","ผู้เล่น B"]),"ผล","หลุมที่ตัดสินแล้ว"],
      ...data.matches.map(m => [m.a,m.b,matchStatus(m),m.outcomes.length])];
    const href = URL.createObjectURL(new Blob(["\uFEFF",lines.map(line => line.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = href; link.download = "Match-Play.csv"; link.click();
    setTimeout(() => URL.revokeObjectURL(href),5000);
  }

  const setup = data?.owner && ["registration_open","registration_closed"].includes(data.status);
  const running = data?.status === "in_progress";
  const team = (data?.team_size ?? 0)>1;
  const size = data?.team_size ?? 1;
  const formValid = team ? !!nameA.trim() && !!nameB.trim() && new Set([...teamA,...teamB].filter(Boolean)).size === size*2
    : !!a && !!b && a!==b;
  const disabled = busy || loading;
  return <section id="tournament-match-play" tabIndex={-1} aria-label="Match Play" className="scroll-mt-4 space-y-3 rounded-3xl bg-white p-5 shadow-sm">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-bold">Match Play · {team ? "ทีม" : "บุคคล"} (Gross)</h2>
      <button data-golf-button="secondary" type="button" className={button} disabled={disabled} onClick={() => void load()}>อัปเดตผลคู่แข่ง</button>
    </div>
    <p className="text-xs text-gray-600">นับหลุมชนะ เสมอ หรือแพ้ ไม่รวมสโตรกทั้งรอบ จำนวนตีรวมลูกที่คู่แข่งยกให้และโทษตามกติกา</p>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {loading && !data && <p role="status" className="text-sm">กำลังโหลดคู่แข่งขัน...</p>}
    {setup && <div className="space-y-3 rounded-xl bg-green-50 p-3">
      <p className="text-sm">{team ? "เช็กอินก่อน ตั้งชื่อทีมและเลือกสมาชิกให้ครบ คนแรกเป็นกัปตัน การจัดทีมไม่อิงกับก๊วนออกรอบ" : "เช็กอินก่อน แล้วจับคู่ผู้เล่นให้ครบ คู่แข่งไม่ได้อิงกับการจัดก๊วนออกรอบ"}</p>
      {data.players.length >= size*2 && <form className="grid gap-2 sm:grid-cols-2" onSubmit={e => {
        e.preventDefault();
        void change("pair",team ? {members_a:teamA,members_b:teamB,name_a:nameA,name_b:nameB,first_hole:Number(first)}
          : {a,b,first_hole:Number(first)});
      }}>
        {team ? ([{label:"A",name:nameA,setName:setNameA,values:teamA,setValues:setTeamA},{label:"B",name:nameB,setName:setNameB,values:teamB,setValues:setTeamB}].map(side => (
          <fieldset key={side.label} className="space-y-2 rounded-lg border border-green-200 p-2">
            <legend className="px-1 text-sm font-semibold">ทีม {side.label}</legend>
            <label className="text-sm">ชื่อทีม {side.label}<input value={side.name} maxLength={48} required disabled={disabled}
              className="block min-h-11 w-full rounded-lg border bg-white px-2" onChange={e => side.setName(e.target.value)} /></label>
            {Array.from({length:size},(_,index)=> {
              const value = side.values[index] ?? "";
              return <label key={index} className="block text-sm">{index===0 ? "กัปตัน" : "สมาชิก " + (index+1)} ทีม {side.label}
                <select value={value} className="block min-h-11 w-full rounded-lg border bg-white px-2" required disabled={disabled}
                  onChange={e => side.setValues(prev => Array.from({length:size},(_,i)=>i===index ? e.target.value : prev[i] ?? ""))}>
                  <option value="">เลือกผู้เล่น</option>{data.players.map(p=><option key={p.key} value={p.key}
                    disabled={p.key!==value && (teamA.includes(p.key) || teamB.includes(p.key))}>{p.name}</option>)}
                </select>
              </label>;
            })}
          </fieldset>))) : <>
        <label className="text-sm">ผู้เล่น A<select className="block min-h-11 w-full rounded-lg border bg-white px-2" required value={a} disabled={disabled} onChange={e => setA(e.target.value)}>
          <option value="">เลือกผู้เล่น</option>{data.players.map(p => <option key={p.key} value={p.key} disabled={p.key===b}>{p.name}</option>)}
        </select></label>
        <label className="text-sm">ผู้เล่น B<select className="block min-h-11 w-full rounded-lg border bg-white px-2" required value={b} disabled={disabled} onChange={e => setB(e.target.value)}>
          <option value="">เลือกผู้เล่น</option>{data.players.map(p => <option key={p.key} value={p.key} disabled={p.key===a}>{p.name}</option>)}
        </select></label>
        </>}
        <label className="text-sm">หลุมเริ่ม<input className="block min-h-11 w-full rounded-lg border bg-white px-2" type="number" min={1} max={data.course_holes} step={1} required disabled={disabled} value={first} onChange={e => setFirst(e.target.value)} /></label>
        <button data-golf-button="primary" className={button} type="submit" disabled={disabled || !formValid}>บันทึกคู่แข่ง</button>
      </form>}
      <p className="text-sm">ยังไม่มีคู่ {data.players.length} คน</p>
      {team && <label className="block text-sm font-semibold">กติกาทีมในแต่ละหลุม
        <select value={teamRule} disabled={disabled} onChange={e=>setTeamRule(e.target.value)} className="block min-h-11 w-full rounded-lg border bg-white px-2">
          {Object.entries(teamRules).filter(([key])=>size===2 || !["four_ball","foursomes"].includes(key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draw} disabled={disabled} onChange={e=>setDraw(e.target.checked)} /> อนุญาตให้เสมอเมื่อครบหลุม (ถ้าไม่เลือก ให้เล่นต่อจนมีผู้ชนะ)</label>
      <button data-golf-button="primary" type="button" className={button} disabled={disabled || !data.matches.length || !!data.players.length} onClick={()=>void change("start",{allow_draw:draw,...(team ? {team_rule:teamRule} : {})},"เริ่ม Match Play และล็อกคู่แข่งกับกติกาเสมอหรือไม่?")}>เริ่ม Match Play</button>
    </div>}
    {!!data && !setup && !data.matches.length && <p className="text-sm">ยังไม่มีคู่แข่งขันที่เปิดให้คุณดู</p>}
    {data?.matches.map(m => {
      const args = {id:m.id,revision:m.revision};
      return <article key={m.id} className="space-y-2 rounded-xl border border-green-100 p-3">
        <h3 className="break-words font-semibold">{m.a} พบ {m.b}</h3>
        <p className="text-sm font-medium">{matchStatus(m)}</p>
        {team && m.members_a && m.members_b && <p className="break-words text-xs text-gray-600">{m.a}: {m.members_a.join(", ")} · {m.b}: {m.members_b.join(", ")} (ชื่อแรกคือกัปตัน)</p>}
        {m.team_rule && <p className="text-xs text-gray-600">{teamRules[m.team_rule]}</p>}
        {running && team && m.side && !m.captain && <p className="text-sm">คุณดูผลของทีมได้ กัปตันเป็นคนบันทึกและยืนยันผล</p>}
        {setup && <button data-golf-button="danger-soft" type="button" className={button} disabled={disabled} onClick={()=>void change("remove",args,"ยกเลิกการจับคู่นี้หรือไม่?")}>ลบคู่นี้</button>}
        {!!m.holes && <>
          <p className="text-xs text-gray-600">{m.allow_draw ? "เสมอได้เมื่อครบหลุม" : "ถ้าเสมอเมื่อครบหลุม ให้เล่นต่อจนมีผู้ชนะ"}</p>
          {!!m.outcomes.length && <details><summary className="cursor-pointer text-sm font-medium">ผลที่ยืนยันแล้ว {m.outcomes.length} หลุม</summary>
            <ol className="space-y-1 pt-2 text-sm">{m.outcomes.map((side,i) => <li key={i}>หลุม {holeAt(m,i)}{i >= m.holes! ? " (ต่อเวลา)" : ""}: {side ? name(m,side) + " ชนะ" : "เสมอ"}</li>)}</ol>
          </details>}
        </>}
        {running && !m.finish && !!m.side && m.captain && <div className="space-y-2">
          <p className="font-semibold">หลุม {holeAt(m,m.outcomes.length)} {m.holes && m.outcomes.length >= m.holes ? "(ต่อเวลา)" : ""}</p>
          {m.pending !== null ? <>
            <p className="text-sm">{m.pending ? name(m,m.pending) + " ชนะ" : "เสมอ"} {m.proposed_by===m.side ? "· รอคู่แข่งยืนยัน" : "· คู่แข่งขอยืนยัน"}</p>
            {m.proposed_by!==m.side && <button data-golf-button="primary" type="button" className={button} disabled={disabled} onClick={()=>void change("accept",args)}>ยืนยันผลหลุม</button>}
            <button data-golf-button="secondary" type="button" className={button} disabled={disabled} onClick={()=>void change("reject",args)}>{m.proposed_by===m.side ? "ถอนผลที่เสนอ" : "ไม่ตรงกับผลจริง"}</button>
          </> : <div className="flex flex-wrap gap-2">
            <button data-golf-button="secondary" type="button" className={button} disabled={disabled} onClick={()=>void change("propose",{...args,result:m.side!})}>{team ? "ทีมฉันชนะ" : "ฉันชนะ"}</button>
            <button data-golf-button="secondary" type="button" className={button} disabled={disabled} onClick={()=>void change("propose",{...args,result:-m.side!})}>คู่แข่งชนะ</button>
            <button data-golf-button="secondary" type="button" className={button} disabled={disabled} onClick={()=>void change("propose",{...args,result:0},"ยืนยันว่าทั้งคู่ตีเท่ากัน หรือเริ่มเล่นหลุมนี้แล้วและตกลงเสมอ?")}>เสมอหลุมนี้</button>
            <button data-golf-button="danger-soft" type="button" className={button} disabled={disabled} onClick={()=>void change("concede_hole",args,"ยกหลุมนี้ให้คู่แข่งหรือไม่? ย้อนกลับไม่ได้")}>ยกหลุมให้คู่แข่ง</button>
          </div>}
          <button data-golf-button="danger-soft" type="button" className={button+" text-red-800"} disabled={disabled} onClick={()=>void change("concede_match",args,"ยอมแพ้ทั้งแมตช์และให้คู่แข่งชนะหรือไม่? ย้อนกลับไม่ได้")}>ยอมแพ้ทั้งแมตช์</button>
        </div>}
      </article>;
    })}
    {running && data.owner && <button data-golf-button="primary" type="button" className={button} disabled={disabled || !data.matches.length || data.matches.some(m=>!m.finish)} onClick={()=>void change("publish",{},"ประกาศผลให้ผู้สมัครและปิดการแข่งขันหรือไม่?")}>ประกาศผล Match Play</button>}
    {data?.status === "completed" && data.owner && <>
      <button data-golf-button="secondary" type="button" className={button} onClick={exportResults}>ดาวน์โหลดผล Match Play (CSV)</button>
      <TournamentShareResults title="ผลการแข่งขัน Match Play" rows={data.matches.map(m=>`${m.a} พบ ${m.b} · ${matchStatus(m)}`)} />
    </>}
  </section>;
}
