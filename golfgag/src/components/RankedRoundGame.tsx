"use client";

import { useState } from "react";
import { isRankSchedule, isTurboHole, parseBaht, parseRankUnit, rankCapAllows, rankedHoleAmounts, type GameHole, type GamePlayer, type GameScores } from "@/lib/roundGameTotals";

import { formatRoundGameShare } from "@/lib/roundGameShare";
import { RoundGameShareButton } from "@/components/RoundGameShareButton";

const formatter = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });
const signed = (value: number) => (value > 0 ? "+" : "") + formatter.format(value || 0);
function presets(size: number) {
  const firstLast = Array.from({ length: size }, (_, index) => index === 0 ? 1 : index === size - 1 ? -1 : 0);
  return size === 5 ? [[2, 1, 0, -1, -2], [1, 1, 0, -1, -1], firstLast]
    : size === 4 ? [[1, 1, -1, -1], firstLast] : [firstLast];
}

export function RankedRoundGame({ players, holes, scores }: { players: GamePlayer[]; holes: GameHole[]; scores: GameScores }) {
  const examples = presets(players.length);
  const [rulesBySize, setRulesBySize] = useState<Record<number, string[]>>({});
  const entered = rulesBySize[players.length] ?? examples[0].map(String);
  function setEntered(next: string[]) {
    setRulesBySize((previous) => ({ ...previous, [players.length]: next }));
  }
  const [rate, setRate] = useState("");
  const [cap, setCap] = useState("40");
  const [turbo, setTurbo] = useState(false);
  const turboInRound = turbo && holes.some(({ number }) => isTurboHole(number));
  const units = entered.map(parseRankUnit);
  const rateSatang = parseBaht(rate);
  const capSatang = parseBaht(cap);
  const valid = isRankSchedule(units);
  const capOk = valid && rateSatang !== null && capSatang !== null && rankCapAllows(units, rateSatang, capSatang, turboInRound);
  const rows = valid ? rankedHoleAmounts(players, holes, scores, units, undefined, turboInRound) : [];
  const moneyRows = capOk ? rankedHoleAmounts(players, holes, scores, units, rateSatang, turboInRound) : [];
  const rounding = moneyRows.filter(({ status }) => status === "rounding").map(({ hole }) => hole);
  const moneyTotals = players.map((_, i) => moneyRows.reduce((sum, row) => sum + (row.status === "counted" ? row.amounts[i] : 0), 0));
  const counted = rows.filter(({ status }) => status === "counted");
  const ties = rows.filter(({ status }) => status === "tie").map(({ hole }) => hole);
  const totals = players.map((_, i) => counted.reduce((sum, row) => sum + row.amounts[i], 0));
  const share = counted.length > 0 ? formatRoundGameShare({
    mode: "ได้–รอด–เสียรายหลุม",
    counted: counted.length,
    holes: holes.length,
    unit: "หน่วย",
    totals: players.map(({ name }, i) => ({ name, value: totals[i], satang: capOk ? moneyTotals[i] : undefined })),
    notes: [
      ...(turboInRound ? ["เทอร์โบหลุม 9/18 ×2"] : []),
      ...(ties.length ? [`ไม่นับหลุมที่รอตัดสิน: ${ties.join(", ")}`] : []),
      ...(rounding.length ? [`ยอดเงินไม่รวมหลุมที่หารสตางค์ไม่ลงตัว: ${rounding.join(", ")}`] : []),
      ...(!capOk && rate.trim() ? ["ยังไม่แสดงยอดเงิน ให้ตรวจอัตราและเพดานจ่าย"] : []),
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
        <label className="min-w-0 text-sm font-semibold">บาทต่อหน่วย
          <input className={input} type="text" inputMode="decimal" maxLength={9} value={rate} onChange={(event) => setRate(event.target.value)} placeholder="เช่น 20" />
        </label>
        <label className="min-w-0 text-sm font-semibold">เพดานจ่าย/คน/หลุม
          <input className={input} type="text" inputMode="decimal" maxLength={9} value={cap} onChange={(event) => setCap(event.target.value)} />
        </label>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={turbo} onChange={(event) => setTurbo(event.target.checked)} />
        เทอร์โบหลุม 9/18 ×2
      </label>
      {turboInRound && <p className="text-xs text-gray-600">คูณสองเฉพาะยอดรับ–จ่ายของหลุม 9/18 เพดานจ่ายต่อหลุมยังเท่าเดิม</p>}
      {rate && rateSatang === null && <p className="text-sm text-red-800">จำนวนบาทต่อหน่วยไม่ถูกต้อง</p>}
      {capSatang === null && <p className="text-sm text-red-800">กรอกเพดานจ่ายเป็นจำนวนบาท</p>}
      {valid && rateSatang !== null && capSatang !== null && !capOk && <p className="text-sm text-red-800">ยอดเสียตามอันดับเกินเพดานต่อหลุม ปรับบาทต่อหน่วยหรือกติกาก่อนจึงจะแสดงยอดเงิน</p>}
      {valid && <>
        <p className="text-xs text-gray-600">หัวเสมอแบ่งยอดรับเท่ากัน ท้ายเสมอวัดสกอร์หลุมถัดไปเฉพาะคนที่เสมอ</p>
        <p className="text-sm text-gray-700">นับแล้ว {counted.length}/{holes.length} หลุม เฉพาะหลุมที่ทุกคนมีสกอร์ครบ</p>
        {ties.length > 0 && <p className="text-sm text-amber-800">ยังไม่นับหลุม {ties.join(", ")} เพราะผลเสมอยังไม่ตัดสิน</p>}
        {rounding.length > 0 && <p className="text-sm text-amber-800">ยังไม่รวมเงินหลุม {rounding.join(", ")} เพราะหารเท่ากันไม่ลงตัวถึงหลักสตางค์</p>}
        {counted.length > 0 &&
          <ul className="divide-y divide-green-100 rounded-xl bg-green-50 px-3">
            {players.map(({ id, name }, i) => <li key={id} className="flex flex-wrap justify-between gap-x-3 py-2 text-sm">
              <span className="min-w-0 break-words">{name}</span>
              <span className={totals[i] < 0 ? "font-semibold text-red-800" : "font-semibold text-green-900"}>
                {signed(totals[i])} หน่วย{capOk && ` · ${signed(moneyTotals[i] / 100)} บาท`}
              </span>
            </li>)}
          </ul>}
        {share && <RoundGameShareButton summary={share} />}
      </>}
    </section>
  );
}
