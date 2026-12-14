"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isRankSchedule, isTurboHole, parseBaht, parseRankUnit, MAX_RANK_CAP_SATANG, RANK_UNIT_SATANG, settleRankedRound, type GameHole, type GamePlayer, type GameScores } from "@/lib/roundGameTotals";

import { formatRoundGameShare } from "@/lib/roundGameShare";
import { RoundGameShareButton } from "@/components/RoundGameShareButton";

const formatter = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });
const signed = (value: number) => (value > 0 ? "+" : "") + formatter.format(value || 0);
function presets(size: number) {
  const firstLast = Array.from({ length: size }, (_, index) => index === 0 ? 1 : index === size - 1 ? -1 : 0);
  return size === 5 ? [[2, 1, 0, -1, -2], [1, 1, 0, -1, -1], firstLast]
    : size === 4 ? [[1, 1, -1, -1], firstLast] : [firstLast];
}

type CapConfig = { cap_satang: number; can_edit: boolean };

export function RankedRoundGame({ players, holes, scores, roundId, scope }: {
  players: GamePlayer[];
  holes: GameHole[];
  scores: GameScores;
  roundId: string;
  scope: "group" | "casual";
}) {
  const examples = presets(players.length);
  const [rulesBySize, setRulesBySize] = useState<Record<number, string[]>>({});
  const entered = rulesBySize[players.length] ?? examples[0].map(String);
  function setEntered(next: string[]) {
    setRulesBySize((previous) => ({ ...previous, [players.length]: next }));
  }
  const [cap, setCap] = useState<CapConfig | null>(null);
  const [draftCap, setDraftCap] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [savingCap, setSavingCap] = useState(false);
  const [capMessage, setCapMessage] = useState("");
  const [turbo, setTurbo] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc("get_ranked_round_cap", { p_round_id: roundId, p_scope: scope }).single<CapConfig>();
        if (!active) return;
        if (error || !data) throw error ?? new Error("Missing ranked round");
        setCap(data);
        setDraftCap(String(data.cap_satang / 100));
      } catch {
        if (active) setLoadError(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [roundId, scope, attempt]);

  const draftSatang = parseBaht(draftCap);
  const validDraft = draftSatang !== null && draftSatang <= MAX_RANK_CAP_SATANG;
  async function saveCap() {
    if (!cap?.can_edit || !validDraft || draftSatang === cap.cap_satang || savingCap) return;
    setSavingCap(true);
    setCapMessage("");
    try {
      const { data, error } = await supabase.rpc("set_ranked_round_cap", { p_round_id: roundId, p_scope: scope, p_cap_satang: draftSatang });
      if (error || data !== draftSatang) throw error ?? new Error("Cap save did not confirm");
      setCap({ ...cap, cap_satang: draftSatang });
      setDraftCap(String(draftSatang / 100));
      setCapMessage("บันทึกเพดานของรอบแล้ว");
    } catch {
      setCapMessage("บันทึกไม่สำเร็จ ยังใช้เพดานที่บันทึกไว้เดิม");
    } finally {
      setSavingCap(false);
    }
  }
  const turboInRound = turbo && holes.some(({ number }) => isTurboHole(number));
  const units = entered.map(parseRankUnit);
  const valid = isRankSchedule(units);
  const rows = valid && cap ? settleRankedRound(players, holes, scores, units, { turbo: turboInRound, capSatang: cap.cap_satang }) : [];
  const settled = rows.filter(({ status }) => status === "counted" || status === "partial");
  const holesWith = (test: (row: typeof rows[number]) => boolean) => rows.filter(test).map(({ hole }) => hole).join(", ");
  const pending = holesWith(({ status }) => status === "tie" || status === "partial");
  const voided = holesWith(({ status }) => status === "void");
  const rounding = holesWith(({ status }) => status === "rounding");
  const capped = holesWith((row) => row.capped);
  const totals = players.map((_, i) => settled.reduce((sum, row) => sum + row.amounts[i], 0));
  const received = totals.reduce((sum, amount) => sum + Math.max(0, amount), 0);
  const paid = totals.reduce((sum, amount) => sum + Math.max(0, -amount), 0);
  const notes = [
    ...(pending ? [`หลุมที่ยังมียอดรอตัดสิน: ${pending}`] : []),
    ...(voided ? [`ยกหลุมที่เสมอทั้ง 5 คน: ${voided}`] : []),
    ...(rounding ? [`ไม่รวมหลุมที่หารสตางค์ไม่ลงตัว: ${rounding}`] : []),
    ...(capped ? [`จำกัดยอดตามเพดานจ่ายที่หลุม: ${capped}`] : []),
  ];
  const share = settled.length > 0 ? formatRoundGameShare({
    mode: "ได้–รอด–เสียรายหลุม",
    counted: settled.length,
    holes: holes.length,
    unit: "หน่วย",
    totals: players.map(({ name }, i) => ({ name, value: totals[i] / RANK_UNIT_SATANG, satang: totals[i] })),
    notes: [
      ...(turboInRound ? ["เทอร์โบหลุม 9/18 ×2"] : []),
      ...notes,
    ],
  }) : "";
  const input = "mt-1 block w-full min-w-0 rounded-xl border border-gray-300 p-2";
  return (
    <section className="mt-4 space-y-3">
      <p className="text-sm text-gray-700">ใช้สกอร์จริงจัดอันดับใหม่ทุกหลุม เฉพาะคนที่เลือก บวกคือได้ ลบคือเสีย และ 0 คือรอด</p>
      {examples.length > 1 && <label className="block text-sm font-semibold">เลือกตัวอย่างกติกา
        <select className={input} value={examples.findIndex((example) => example.map(String).join(",") === entered.join(","))} onChange={(event) => {
          const example = examples[Number(event.target.value)];
          if (example) setEntered(example.map(String));
        }}>
          <option value={-1} disabled>กำหนดเอง</option>
          {examples.map((example, i) => <option key={i} value={i}>{example.map(signed).join(" / ")}</option>)}
        </select>
      </label>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {entered.map((value, index) => (
          <label key={index} className="min-w-0 text-sm font-semibold">
            อันดับ {index + 1}
            <input className={input} type="text" inputMode="text" maxLength={4} value={value} onChange={(event) => {
              const next = event.target.value;
              setEntered(entered.map((v, i) => i === index ? next : v));
            }} />
          </label>
        ))}
      </div>
      {!valid && <p className="text-sm text-red-800">กรอกหน่วยเป็นจำนวนเต็มเรียงจากมากไปน้อย และยอดได้รวมต้องเท่ากับยอดเสียรวม</p>}
      <div className="grid grid-cols-2 gap-2">
        <div className="text-sm font-semibold">บาทต่อหน่วย
          <p className="mt-1 rounded-xl bg-green-50 p-2 text-green-900">20 บาท</p>
        </div>
        <div className="min-w-0 text-sm font-semibold">เพดานจ่าย/คน/หลุม
          <p className="mt-1 rounded-xl bg-green-50 p-2 text-green-900">
            {cap ? `${formatter.format(cap.cap_satang / 100)} บาท` : "ยังไม่พร้อม"}
          </p>
        </div>
      </div>
      {loadError ? <div className="text-sm text-red-800">
        โหลดเพดานของรอบไม่สำเร็จ ยังคำนวณยอดไม่ได้
        <button data-golf-button="text" type="button" onClick={() => { setLoadError(false); setAttempt((i) => i + 1); }} className="ms-2 underline">ลองใหม่</button>
      </div> : !cap ? <p className="text-xs text-gray-600">กำลังโหลดเพดานของรอบ</p> : cap.can_edit ? (
        <div className="space-y-2 rounded-xl border border-green-200 p-3">
          <label className="block text-sm font-semibold">ตั้งเพดานของรอบ (บาท)
            <input className={input} type="text" inputMode="decimal" maxLength={9} value={draftCap} disabled={savingCap} onChange={(event) => { setDraftCap(event.target.value); setCapMessage(""); }} />
          </label>
          <button data-golf-button="secondary" type="button" disabled={!validDraft || savingCap || draftSatang === cap.cap_satang} onClick={saveCap} className="min-h-10 rounded-xl px-3 py-2 text-sm font-semibold">บันทึกเพดาน</button>
          {capMessage && <p role="status" className="text-xs text-gray-700">{capMessage}</p>}
          {!validDraft && <p className="text-xs text-red-800">กรอกจำนวนบาทไม่ติดลบ ไม่เกิน 999,999.99</p>}
        </div>
      ) : <p className="text-xs text-gray-600">ใช้เพดานที่คนสร้างรอบกำหนด</p>}
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={turbo} onChange={(event) => setTurbo(event.target.checked)} />
        เทอร์โบหลุม 9/18 ×2
      </label>
      {turboInRound && <p className="text-xs text-gray-600">คูณสองเฉพาะยอดรับ–จ่ายของหลุม 9/18 เพดานจ่ายต่อหลุมยังเท่าเดิม</p>}
      {valid && cap && <>
        <p className="text-xs text-gray-600">เบอร์ดี้ ×2 · อีเกิล ×3 · เสมอทั้ง 5 คนยกหลุม</p>
        <p className="text-xs text-gray-600">ยึดยอดรับตามอันดับ คนที่เสมอกันฝั่งท้ายหารยอดจ่ายเท่ากัน กลางเสมอ 3 คนยังวัดหลุมถัดไป</p>
        <p className="text-sm text-gray-700">นับยอดแล้ว {settled.length}/{holes.length} หลุม</p>
        {notes.map((note) => <p key={note} className="text-sm text-amber-800">{note}</p>)}
        {settled.length > 0 &&
          <ul className="divide-y divide-green-100 rounded-xl bg-green-50 px-3">
            {players.map(({ id, name }, i) => <li key={id} className="flex flex-wrap justify-between gap-x-3 py-2 text-sm">
              <span className="min-w-0 break-words">{name}</span>
              <span className={totals[i] < 0 ? "font-semibold text-red-800" : "font-semibold text-green-900"}>
                {signed(totals[i] / RANK_UNIT_SATANG)} หน่วย · {signed(totals[i] / 100)} บาท
              </span>
            </li>)}
          </ul>}
        {settled.length > 0 && <p className="text-xs font-semibold text-gray-700">
          ยอดสุทธิรับรวม {formatter.format(received / 100)} บาท · จ่ายรวม {formatter.format(paid / 100)} บาท
        </p>}
        {share && <RoundGameShareButton summary={share} />}
      </>}
    </section>
  );
}
