"use client";

import { useEffect, useState } from "react";
import { BEST_PAYOUTS, settleBestTeamRound, type Best, type BestPayout, type BestTeam } from "@/lib/bestTeamRound";
import { isTurboHole, parseBaht, type GameHole, type GamePlayer, type GameScores } from "@/lib/roundGameTotals";
import { formatRoundGameShare } from "@/lib/roundGameShare";
import { RoundGameShareButton } from "@/components/RoundGameShareButton";

import { readBestPreferences, readCalculatorPreferences, writeCalculatorPreferences } from "@/lib/roundCalculatorPreferences";

const names = ["ทีม A", "ทีม B", "ทีม C"];
const teamIndices = [0, 1, 2] as const;
const fmt = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });
const signed = (value: number) => (value > 0 ? "+" : "") + fmt.format(value || 0);
const input = "mt-1 w-full rounded-xl border border-gray-300 p-2";
const three = [1, 2, 3] as const;
const bonusLabels: Record<number, string> = { 2: "เบอร์ดี้", 3: "อีเกิล", 4: "อัลบาทรอส", 10: "โฮลอินวัน" };

export function BestTeamRoundGame({ players, holes, scores, preferenceKey }: {
  players: GamePlayer[];
  holes: GameHole[];
  scores: GameScores;
  preferenceKey: string | null;
}) {
  const [initial] = useState(() => readBestPreferences(readCalculatorPreferences(preferenceKey), players.map(({ id }) => id)));
  const [count, setCount] = useState(initial.count);
  const indices = teamIndices.slice(0, count);
  const [method, setMethod] = useState<"person" | "hole">(initial.method);
  const perPerson = count === 2 && method === "person";
  const [size, setSize] = useState(initial.size);
  const [best, setBest] = useState<Best>(initial.best);
  const [payout, setPayout] = useState<BestPayout>(initial.payout);
  const [price, setPrice] = useState(initial.price);
  const [turbo, setTurbo] = useState(initial.turbo);
  const [applyTeamBonus, setApplyTeamBonus] = useState(initial.applyTeamBonus);
  const availableTurboHoles = holes.filter(({ number }) => isTurboHole(number)).map(({ number }) => number);
  const turboHoles = turbo ? availableTurboHoles : [];
  const [assignments, setAssignments] = useState(initial.assignments);
  useEffect(() => {
    writeCalculatorPreferences(preferenceKey, { count, method, size, best, payout, price, turbo, applyTeamBonus, assignments });
  }, [preferenceKey, count, method, size, best, payout, price, turbo, applyTeamBonus, assignments]);
  const teams = indices.map((i) => players.filter(({ id }) => assignments[id] === i));
  const uneven = size === 0;
  const maxEvenSize = Math.floor(players.length / count);
  const smallestTeam = Math.min(...teams.map((team) => team.length));
  const maxBest = uneven ? (smallestTeam || maxEvenSize) : size;
  const teamsReady = uneven ? smallestTeam >= best : teams.every((team) => team.length === size);
  const priceSatang = parseBaht(price);
  const invalidPrice = price.trim() !== "" && (!priceSatang || priceSatang < 1);
  const ready = teamsReady && !invalidPrice;
  const rows = ready ? settleBestTeamRound(teams.map((team) => team.map(({ id }) => id)), holes, scores, { best, payout, unitSatang: priceSatang || null, settlement: perPerson ? "person" : "hole", turboHoles, applyTeamBonus: !perPerson && applyTeamBonus, allowUnevenTeams: uneven }) : [];
  const counted = rows.filter((r) => r.status === "settled");
  const voidCount = rows.filter((r) => r.status === "void").length;
  const totals = indices.map((i) => ({
    name: names[i], value: counted.reduce((s,r) => s + r.units[i], 0),
    satang: priceSatang ? counted.reduce((s,r) => s + (r.satang?.[i] ?? 0), 0) : undefined,
    points: counted.reduce((s,r) => s + r.points[i], 0),
  }));
  const perPlayer = new Map<string, number>();
  for (const row of counted) for (const pair of row.pairs) {
    perPlayer.set(pair.left, (perPlayer.get(pair.left) ?? 0) + pair.units);
    perPlayer.set(pair.right, (perPlayer.get(pair.right) ?? 0) - pair.units);
  }
  const playerTotals = teams.flatMap((team,i) => team.map(({ id, name }) => {
    const value = perPlayer.get(id) ?? 0;
    return { id, name, team: names[i], value, satang: priceSatang ? value * priceSatang : undefined };
  }));
  const playerNames = new Map(players.map(({ id, name }) => [id, name]));
  const share = counted.length ? formatRoundGameShare({
    mode: "Best " + best + " · " + count + " ทีม" + (perPerson ? " · รายคน" : " · รายหลุม"), counted: counted.length, holes: holes.length, unit: "หน่วย",
    totals: perPerson ? playerTotals.map((player) => ({ ...player, name: player.team + " · " + player.name })) : totals,
    notes: [
      (perPerson ? "คิดตามคู่คน" : "อัตรา " + (count === 2 ? "1 : −1" : BEST_PAYOUTS[payout].label)) + (priceSatang ? " · " + fmt.format(priceSatang / 100) + " บาท/หน่วย" : ""),
      ...(turboHoles.length ? ["เทอร์โบหลุม " + turboHoles.join("/") + " ×2"] : []),
      ...(!perPerson && applyTeamBonus ? ["คูณยอดด้วยโบนัสสูงสุดของทีมชนะ"] : []),
      ...(uneven ? ["ทีมขนาดไม่เท่ากัน · เทียบสกอร์ดีที่สุด " + best + " คนต่อทีมในแต่ละหลุม"] : []),
      ...teams.map((team,i) => names[i] + ": " + team.map(({ name }) => name).join(", ")),
    ],
  }) : "";

  return <section className="mt-4 space-y-3">
    <h3 className="font-bold text-green-900">Best {best} · {count} ทีม</h3>
    <label className="block text-sm font-semibold">จำนวนทีม
      <select className={input} value={count} onChange={(event) => {
        const next = Number(event.target.value) as 2 | 3;
        const nextSize = Math.min(size, Math.floor(players.length / next));
        setCount(next);
        setSize(nextSize);
        const limit = uneven ? Math.floor(players.length / next) : nextSize;
        if (best > limit) setBest(Math.max(1, limit) as Best);
        if (next === 2) setAssignments((old) => Object.fromEntries(Object.entries(old).filter(([,team]) => team !== 2)));
      }}>
        <option value={2}>2 ทีม</option>
        {players.length >= 3 && <option value={3}>3 ทีม</option>}
      </select>
    </label>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-sm font-semibold">ขนาดทีม
        <select className={input} value={size} onChange={(event) => {
          const next = Number(event.target.value);
          setSize(next);
          if (next !== 0 && best > next) setBest(next as Best);
        }}>
          {Array.from({ length: maxEvenSize }, (_, i) => i+1).map((n) => <option key={n} value={n}>ทีมละ {n} คน</option>)}
          <option value={0}>ทีมขนาดไม่เท่ากัน</option>
        </select>
      </label>
      <label className="text-sm font-semibold">จำนวน Best
        <select className={input} value={best} onChange={(event) => setBest(Number(event.target.value) as Best)}>
          {three.filter((n) => n <= maxBest || n === best).map((n) => <option key={n} value={n} disabled={n > maxBest}>Best {n}</option>)}
        </select>
      </label>
    </div>
    <p className="text-xs text-gray-600">เลือกทีมให้ครบ คนที่ไม่ร่วมเกมเลือก “ไม่เล่น” ทีมและราคาจะถูกจำไว้สำหรับรอบนี้บนเครื่องนี้</p>
    <div className={count === 2 ? "grid grid-cols-2 gap-1 text-center text-xs" : "grid grid-cols-3 gap-1 text-center text-xs"} aria-label="จำนวนคนในแต่ละทีม">
      {teams.map((team,i) => <p key={i} className="rounded-lg bg-green-50 py-2 font-semibold">{names[i]}: {team.length}{uneven ? " คน" : "/" + size}</p>)}
    </div>
    {uneven && <p className="text-xs text-gray-600">แต่ละหลุมเลือกสกอร์ดีที่สุด {best} คนของแต่ละทีมมาเทียบกัน คนที่ไม่ได้เข้าคู่หลุมนั้นไม่ถูกนับว่าแพ้</p>}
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
          {indices.map((i) => <option key={i} value={i}>{names[i]}</option>)}
        </select>
      </label>)}
    </div>
    {count === 2 ? <label className="block text-sm font-semibold">วิธีคิดยอด
      <select className={input} value={method} onChange={(event) => setMethod(event.target.value as "person" | "hole")}>
        <option value="person">รายคน · คิดทีละคู่</option>
        <option value="hole">รายหลุม · คิดผลรวมทีม</option>
      </select>
    </label> : <label className="block text-sm font-semibold">อัตราจ่ายตามอันดับทีม
      <select className={input} value={payout} onChange={(event) => setPayout(Number(event.target.value) as BestPayout)}>
        {BEST_PAYOUTS.map(({ label }, i) => <option key={label} value={i}>{label}</option>)}
      </select>
    </label>}
    <label className="block text-sm font-semibold">บาทต่อหน่วย
      <input className={input} type="text" maxLength={9} inputMode="decimal" placeholder="เว้นว่างเพื่อดูเฉพาะหน่วย"
        value={price} onChange={(event) => setPrice(event.target.value)} aria-invalid={invalidPrice} />
    </label>
    {availableTurboHoles.length > 0 && <label className="flex min-h-10 items-center gap-2 text-sm">
      <input type="checkbox" checked={turbo} onChange={(event) => setTurbo(event.target.checked)} />
      เทอร์โบหลุม {availableTurboHoles.join("/")} ×2
    </label>}
    {!perPerson && <label className="flex min-h-10 items-center gap-2 text-sm">
      <input type="checkbox" checked={applyTeamBonus} onChange={(event) => setApplyTeamBonus(event.target.checked)} />
      คูณยอดด้วยโบนัสสูงสุดของทีมชนะ
    </label>}
    {invalidPrice && <p className="text-xs text-red-800">ระบุราคาตั้งแต่ 0.01 ถึง 999,999.99 บาท</p>}
    {count === 2 && <p className="text-xs text-gray-600">{perPerson
      ? "คู่ที่ชนะได้ 1 หน่วยตามตัวคูณ คนที่แพ้คู่นั้นเสียเท่ากัน ถ้าเพื่อนร่วมทีมสกอร์เท่ากัน ใช้ลำดับรายชื่อด้านบนจัดคู่"
      : "รวมแต้มทุกคู่ในหลุมก่อนตัดสิน ทีมชนะเริ่มที่ +1 หน่วย ทีมแพ้ −1 หน่วย ถ้าแต้มทีมเสมอให้ยกหลุม"}</p>}
    <p className="text-xs text-gray-600">เทียบอันดับสกอร์ทุกคู่ทีมในแต่ละหลุม ชนะ +1 แต้ม · เบอร์ดี้ ×2 · อีเกิล ×3 · อัลบาทรอส ×4 · โฮลอินวัน ×10 · ใช้โบนัสสกอร์อย่างเดียวต่อคู่ และคูณซ้อนกับเทอร์โบได้ · แต้มทีมเสมอแบ่งหน่วยเท่ากัน</p>
    {!ready ? (!teamsReady && <p className="text-sm text-gray-700">{uneven
      ? `Best ${best} ต้องมีอย่างน้อย ${best} คนในทุกทีม เลือก Best ให้น้อยลงหรือจัดทีมเพิ่ม`
      : `จัดทีมให้ครบทีมละ ${size} คน`}</p>) : <>
      <p className="text-sm text-gray-700">คิดยอด {counted.length}/{holes.length} หลุม{voidCount > 0 ? " · ยก " + voidCount + " หลุม" : ""}</p>
      <ul className="divide-y divide-green-100 rounded-xl bg-green-50 px-3">
        {totals.map(({ name, value, satang, points }) => <li key={name} className="flex flex-wrap justify-between gap-x-1 py-2 text-sm">
          <span>{name} · {points} แต้ม</span>
          <span className={value < 0 ? "font-semibold text-red-800" : "font-semibold text-green-900"}>
            {signed(value)} หน่วย{satang !== undefined && " · " + signed(satang/100) + " บาท"}
          </span>
        </li>)}
      </ul>
      {perPerson && <div className="space-y-1">
        <h4 className="text-sm font-semibold text-green-900">ยอดสุทธิรายคน</h4>
        <ul className="divide-y divide-green-100 rounded-xl bg-green-50 px-3">
          {playerTotals.map(({ id, name, team, value, satang }) => <li key={id} className="flex flex-wrap justify-between gap-x-1 py-2 text-sm">
            <span>{team} · {name}</span><span>{signed(value)} หน่วย{satang !== undefined && " · " + signed(satang/100) + " บาท"}</span>
          </li>)}
        </ul>
      </div>}
      {rows.some((r) => r.status !== "incomplete") && <details className="text-sm">
        <summary className="min-h-9 cursor-pointer py-1.5 font-semibold text-green-900">ดูแต้มและยอดทีละหลุม</summary>
        <div className="space-y-2">
          {rows.filter((r) => r.status !== "incomplete").map((row) => <div key={row.hole} className="rounded-xl border border-green-100 px-2 py-2">
            <p className="font-semibold">หลุม {row.hole}{row.status === "void" && " · ยกหลุม"}</p>
            {row.turboMultiplier === 2 && <p className="text-xs font-semibold text-green-900">เทอร์โบ ×2</p>}
            {row.teamBonusMultiplier > 1 && <p className="text-xs font-semibold text-green-900">คูณยอดทีม ×{row.teamBonusMultiplier}</p>}
            {row.bonuses.map(({ playerId, multiplier }) => <p key={playerId} className="text-xs text-green-900">
              {playerNames.get(playerId)} · {bonusLabels[multiplier]} ×{multiplier}
            </p>)}
            <div className={count === 2 ? "grid grid-cols-2 gap-1 text-xs" : "grid grid-cols-3 gap-1 text-xs"}>
              {indices.map((i) => <p key={i}>{names[i]}: {row.points[i]} แต้ม<br/>{signed(row.units[i])} หน่วย{row.satang && <><br/>{signed(row.satang[i] / 100)} บาท</>}</p>)}
            </div>
            {perPerson && row.pairs.map(({ left, right, units }) => <p key={left} className="mt-1 border-t border-green-50 pt-1 text-xs">
              {playerNames.get(left)} {signed(units)} · {playerNames.get(right)} {signed(-units)} หน่วย
            </p>)}
          </div>)}
        </div>
      </details>}
      {share && <RoundGameShareButton summary={share} />}
    </>}
  </section>;
}
