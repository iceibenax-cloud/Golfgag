"use client";

import { useState } from "react";
import { BEST_PAYOUTS, settleBestTeamRound, type Best, type BestPayout, type BestTeam } from "@/lib/bestTeamRound";
import { parseBaht, type GameHole, type GamePlayer, type GameScores } from "@/lib/roundGameTotals";
import { formatRoundGameShare } from "@/lib/roundGameShare";
import { RoundGameShareButton } from "@/components/RoundGameShareButton";

const names = ["ทีม A", "ทีม B", "ทีม C"];
const teamIndices = [0, 1, 2] as const;
const fmt = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });
const signed = (value: number) => (value > 0 ? "+" : "") + fmt.format(value || 0);
const input = "mt-1 w-full rounded-xl border border-gray-300 p-2";
const three = [1, 2, 3] as const;

export function BestTeamRoundGame({ players, holes, scores }: {
  players: GamePlayer[];
  holes: GameHole[];
  scores: GameScores;
}) {
  const [size, setSize] = useState(1);
  const [best, setBest] = useState<Best>(1);
  const [payout, setPayout] = useState<BestPayout>(0);
  const [price, setPrice] = useState("");
  const [assignments, setAssignments] = useState<Record<string, BestTeam>>({});
  const teams = teamIndices.map((i) => players.filter(({ id }) => assignments[id] === i));
  const priceSatang = parseBaht(price);
  const invalidPrice = price.trim() !== "" && (!priceSatang || priceSatang < 1);
  const ready = teams.every((team) => team.length === size) && !invalidPrice;
  const rows = ready ? settleBestTeamRound(teams.map((team) => team.map(({ id }) => id)), holes, scores, { best, payout, unitSatang: priceSatang || null }) : [];
  const counted = rows.filter((r) => r.status === "settled");
  const voidCount = rows.filter((r) => r.status === "void").length;
  const totals = teamIndices.map((i) => ({
    name: names[i], value: counted.reduce((s,r) => s + r.units[i], 0),
    satang: priceSatang ? counted.reduce((s,r) => s + (r.satang?.[i] ?? 0), 0) : undefined,
    points: counted.reduce((s,r) => s + r.points[i], 0),
  }));
  const share = counted.length ? formatRoundGameShare({
    mode: "Best " + best + " · 3 ทีม", counted: counted.length, holes: holes.length, unit: "หน่วย", totals,
    notes: [
      "อัตรา " + BEST_PAYOUTS[payout].label + (priceSatang ? " · " + fmt.format(priceSatang / 100) + " บาท/หน่วย" : ""),
      ...teams.map((team,i) => names[i] + ": " + team.map(({ name }) => name).join(", ")),
    ],
  }) : "";

  return <section className="mt-4 space-y-3">
    <h3 className="font-bold text-green-900">Best {best} · 3 ทีม</h3>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-sm font-semibold">คนต่อทีม
        <select className={input} value={size} onChange={(event) => {
          const next = Number(event.target.value);
          setSize(next);
          if (best > next) setBest(next as Best);
        }}>
          {Array.from({ length: Math.floor(players.length / 3) }, (_, i) => i+1).map((n) => <option key={n} value={n}>{n} คน</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold">จำนวน Best
        <select className={input} value={best} onChange={(event) => setBest(Number(event.target.value) as Best)}>
          {three.filter((n) => n <= size).map((n) => <option key={n} value={n}>Best {n}</option>)}
        </select>
      </label>
    </div>
    <p className="text-xs text-gray-600">เลือกทีมให้ครบ คนที่ไม่ร่วมเกมเลือก “ไม่เล่น” การจัดทีมและราคาใช้สำหรับการคำนวณครั้งนี้เท่านั้น</p>
    <div className="grid grid-cols-3 gap-1 text-center text-xs" aria-label="จำนวนคนในแต่ละทีม">
      {teams.map((team,i) => <p key={i} className="rounded-lg bg-green-50 py-2 font-semibold">{names[i]}: {team.length}/{size}</p>)}
    </div>
    <div className="max-h-52 space-y-1.5 overflow-y-auto">
      {players.map(({ id, name }) => <label key={id} className="flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-lg bg-green-50 px-2 py-1 text-sm">
        <span className="min-w-0 break-words">{name}</span>
        <select aria-label={"ทีมของ " + name} value={assignments[id] ?? ""} className="w-28 shrink-0 rounded-lg border border-gray-300 bg-white p-2" onChange={(event) => {
          const value = event.target.value;
          setAssignments((previous) => {
            const next = { ...previous };
            if (value === "") delete next[id];
            else next[id] = Number(value) as BestTeam;
            return next;
          });
        }}>
          <option value="">ไม่เล่น</option>
          {teamIndices.map((i) => <option key={i} value={i}>{names[i]}</option>)}
        </select>
      </label>)}
    </div>
    <label className="block text-sm font-semibold">อัตราจ่ายตามอันดับทีม
      <select className={input} value={payout} onChange={(event) => setPayout(Number(event.target.value) as BestPayout)}>
        {BEST_PAYOUTS.map(({ label }, i) => <option key={label} value={i}>{label}</option>)}
      </select>
    </label>
    <label className="block text-sm font-semibold">บาทต่อหน่วย
      <input className={input} type="text" maxLength={9} inputMode="decimal" placeholder="เว้นว่างเพื่อดูเฉพาะหน่วย"
        value={price} onChange={(event) => setPrice(event.target.value)} aria-invalid={invalidPrice} />
    </label>
    {invalidPrice && <p className="text-xs text-red-800">ระบุราคาตั้งแต่ 0.01 ถึง 999,999.99 บาท</p>}
    <p className="text-xs text-gray-600">เทียบอันดับสกอร์ทุกคู่ทีมในแต่ละหลุม ชนะ +1 แต้ม · เบอร์ดี้ ×2 · อีเกิล ×3 · โฮลอินวัน ×10 ไม่คูณซ้อน · แต้มทีมเสมอแบ่งหน่วยเท่ากัน</p>
    {!ready ? <p className="text-sm text-gray-700">จัดทีมให้ครบทีมละ {size} คน และตรวจราคา (ถ้ากรอก)</p> : <>
      <p className="text-sm text-gray-700">คิดยอด {counted.length}/{holes.length} หลุม{voidCount > 0 ? " · ยก " + voidCount + " หลุม" : ""}</p>
      <ul className="divide-y divide-green-100 rounded-xl bg-green-50 px-3">
        {totals.map(({ name, value, satang, points }) => <li key={name} className="flex flex-wrap justify-between gap-x-1 py-2 text-sm">
          <span>{name} · {points} แต้ม</span>
          <span className={value < 0 ? "font-semibold text-red-800" : "font-semibold text-green-900"}>
            {signed(value)} หน่วย{satang !== undefined && " · " + signed(satang/100) + " บาท"}
          </span>
        </li>)}
      </ul>
      {rows.some((r) => r.status !== "incomplete") && <details className="text-sm">
        <summary className="min-h-9 cursor-pointer py-1.5 font-semibold text-green-900">ดูแต้มและยอดทีละหลุม</summary>
        <div className="space-y-2">
          {rows.filter((r) => r.status !== "incomplete").map((row) => <div key={row.hole} className="rounded-xl border border-green-100 px-2 py-2">
            <p className="font-semibold">หลุม {row.hole}{row.status === "void" && " · ยกหลุม"}</p>
            <div className="grid grid-cols-3 gap-1 text-xs">
              {teamIndices.map((i) => <p key={i}>{names[i]}: {row.points[i]} แต้ม<br/>{signed(row.units[i])} หน่วย{row.satang && <><br/>{signed(row.satang[i] / 100)} บาท</>}</p>)}
            </div>
          </div>)}
        </div>
      </details>}
      {share && <RoundGameShareButton summary={share} />}
    </>}
  </section>;
}
