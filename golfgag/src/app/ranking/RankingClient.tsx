"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import ExperiencePanel, { RankingHeader } from "./ExperiencePanel";
import { HandicapBadge } from "./HandicapBadge";

type Group = { id: string; group_name: string };
type Membership = { golf_groups: Group | Group[] | null };
type Entry = {
  position: number;
  player_name: string;
  rounds_played: number;
  average_gross: number;
  best_gross: number;
  is_me: boolean;
  handicap: number | null;
};
type Load<T> = { state: "loading" | "login" | "error" } | { state: "ready"; data: T };

const periods = [
  { value: "all", label: "ตลอดเวลา" },
  { value: "month", label: "เดือนนี้" },
  { value: "year", label: "ปีนี้" },
] as const;
type Period = (typeof periods)[number]["value"];

function Standings({ groupId, holes, period }: { groupId: string; holes: 9 | 18; period: Period }) {
  const [result, setResult] = useState<Load<Entry[]>>({ state: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    async function fetchStandings() {
      try {
        const { data, error } = await supabase.rpc("get_golf_group_ranking_with_handicap", { p_group_id: groupId, p_holes: holes, p_period: period });
        if (!active) return;
        setResult(error ? { state: "error" } : { state: "ready", data: (data ?? []) as Entry[] });
      } catch {
        if (active) setResult({ state: "error" });
      }
    }
    void fetchStandings();
    return () => { active = false; };
  }, [groupId, holes, period, version]);

  return (
    <section aria-label={`อันดับ ${holes} หลุม`} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">อันดับ {holes} หลุม</h2>
        <button data-golf-button="text"
          type="button"
          disabled={result.state === "loading"}
          onClick={() => { setResult({ state: "loading" }); setVersion((v) => v + 1); }}
          className="min-h-11 rounded-xl px-2 text-sm font-semibold text-[#286040] underline underline-offset-4 disabled:opacity-50"
        >
          โหลดอันดับล่าสุด
        </button>
      </div>
      {result.state === "loading" && <p role="status" className="text-sm">กำลังโหลดอันดับ…</p>}
      {result.state === "error" && <p role="alert" className="text-sm text-red-700">โหลดอันดับไม่ได้ ลองกดโหลดอันดับล่าสุดอีกครั้ง</p>}
      {result.state === "ready" && (result.data.length === 0 ? (
        <p className="rounded-xl bg-[#eef5ea] p-4 text-sm">ยังไม่มีสกอร์ที่บันทึกครบ {holes} หลุม{period === "all" ? "ในก๊วนนี้" : "ในช่วงเวลาที่เลือก"}</p>
      ) : (
        <table className="w-full table-fixed text-left text-sm">
          <thead className="border-b border-[#dce9d9] text-[#45644d]">
            <tr>
              <th scope="col" className="w-9 py-2">ที่</th>
              <th scope="col">ผู้เล่น</th>
              <th scope="col" className="w-14 text-right">เฉลี่ย</th>
              <th scope="col" className="w-14 text-right">ดีที่สุด</th>
              <th scope="col" className="w-10 text-right">รอบ</th>
            </tr>
          </thead>
          <tbody>
            {result.data.map((entry, index) => (
              <tr key={index} className={`border-b border-[#e8efe6] ${entry.is_me ? "bg-[#eef5ea]" : ""}`}>
                <td className="py-3 tabular-nums">{entry.position}</td>
                <th scope="row" className="break-words py-3 pr-1 font-semibold">
                  {entry.player_name}{entry.is_me && <span className="ml-1 text-xs font-normal">(คุณ)</span>}
                  <HandicapBadge value={entry.handicap} />
                </th>
                <td className="text-right font-bold tabular-nums">{Number(entry.average_gross).toFixed(1)}</td>
                <td className="text-right tabular-nums">{entry.best_gross}</td>
                <td className="text-right tabular-nums">{entry.rounds_played}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  );
}

export default function RankingClient() {
  const [groups, setGroups] = useState<Load<Group[]>>({ state: "loading" });
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState<"score" | "exp">("exp");
  const [period, setPeriod] = useState<Period>("all");
  const [holes, setHoles] = useState<9 | 18>(18);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadGroups() {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!active) return;
        if ((!data.user && (!error || error.name === "AuthSessionMissingError")) || data.user?.is_anonymous) {
          setGroups({ state: "login" });
          return;
        }
        if (error || !data.user) throw error;
        const response = await supabase.from("golf_group_members")
          .select("golf_groups(id, group_name)").eq("user_id", data.user.id);
        if (!active) return;
        if (response.error) throw response.error;
        const myGroups = (response.data as Membership[]).flatMap((row) => row.golf_groups ?? [])
          .sort((a,b) => a.group_name.localeCompare(b.group_name, "th") || a.id.localeCompare(b.id));
        setSelected(myGroups[0]?.id ?? "");
        setGroups({ state: "ready", data: myGroups });
      } catch {
        if (active) setGroups({ state: "error" });
      }
    }
    void loadGroups();
    return () => { active = false; };
  }, [version]);

  if (groups.state !== "ready") return <>
    <RankingHeader />
    <div className="space-y-4 rounded-3xl bg-white p-4 shadow-sm sm:p-6">
      {groups.state === "loading" && <p role="status">กำลังโหลดก๊วน…</p>}
      {groups.state === "login" && <p><Link className="font-bold underline" href="/login">เข้าสู่ระบบ</Link> เพื่อดูอันดับในก๊วนของคุณ</p>}
      {groups.state === "error" && (
        <p role="alert">โหลดก๊วนไม่สำเร็จ <button data-golf-button="text" type="button" className="min-h-11 font-bold underline" onClick={() => { setGroups({ state: "loading" }); setVersion((v) => v+1); }}>ลองใหม่</button></p>
      )}
    </div>
  </>;

  return (
    <ExperiencePanel key={selected} groupId={selected} showMembers={mode==="exp" && groups.data.length>0} showDetails={mode==="exp"}>
          <div role="group" aria-label="ประเภทอันดับ" className="grid grid-cols-2 gap-2 rounded-2xl bg-[#eef5ea] p-2">
            {(["score","exp"] as const).map(type => <button key={type} type="button" data-golf-button="choice" aria-pressed={mode===type} onClick={()=>setMode(type)} className={`min-h-11 rounded-xl px-2 font-bold ${mode===type?"bg-[#2f7048] text-white":""}`}>{type==="score"?"อันดับสกอร์":"EXP / Level"}</button>)}
          </div>
          {groups.data.length>0 && <label className="block font-semibold">
            เลือกก๊วน
            <select className="mt-1 w-full min-h-11 rounded-xl border border-[#aabdab] px-3 text-base" value={selected} onChange={(e) => setSelected(e.target.value)}>
              {groups.data.map((group) => <option key={group.id} value={group.id}>{group.group_name}</option>)}
            </select>
          </label>}
          {mode==="exp" ? null : groups.data.length===0 ?
            <p>ยังไม่มีก๊วน <Link className="font-bold underline" href="/group">ไปที่ก๊วนของฉัน</Link></p> : <>
          <div role="group" aria-label="จำนวนหลุม" className="grid grid-cols-2 gap-2 rounded-2xl bg-[#eef5ea] p-2">
            {([18, 9] as const).map((size) => (
              <button data-golf-button="choice" key={size} type="button" aria-pressed={size === holes} onClick={() => setHoles(size)}
                className={`min-h-11 rounded-xl px-2 font-bold ${size === holes ? "bg-[#2f7048] text-white" : ""}`}>{size} หลุม</button>
            ))}
          </div>
          <div>
            <p id="rank-period-label" className="mb-1 text-sm font-semibold">ช่วงเวลา</p>
            <div role="group" aria-labelledby="rank-period-label" className="grid grid-cols-3 gap-1 rounded-2xl bg-[#eef5ea] p-2">
              {periods.map(({ value, label }) => (
                <button data-golf-button="choice" key={value} type="button" aria-pressed={value === period} onClick={() => setPeriod(value)}
                  className={`min-h-11 rounded-xl px-1 text-sm font-bold ${value === period ? "bg-[#2f7048] text-white" : ""}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <Standings key={`${selected}:${holes}:${period}`} groupId={selected} holes={holes} period={period} />
          <p className="text-xs leading-relaxed text-[#55745d]">นับเฉพาะสกอร์ของสมาชิกที่บันทึกครบทุกหลุมในรอบก๊วน ไม่รวมรอบเดี่ยวหรือทัวร์นาเมนต์ ช่วงเวลานับจากวันออกรอบตามเวลาไทย คะแนนเฉลี่ยเท่ากันได้อันดับร่วม · Handicap ปัจจุบัน (ประมาณการ) รวมรอบส่วนตัวและรอบก๊วน ไม่เปลี่ยนตามตัวกรอง</p>
        </>}
    </ExperiencePanel>
  );
}
