"use client";

import { useEffect, useId, useRef, useState } from "react";
import { dogfightTotals, parseBaht, type GameHole, type GamePlayer, type GameScores } from "@/lib/roundGameTotals";

import { formatRoundGameShare } from "@/lib/roundGameShare";
import { RoundGameShareButton } from "@/components/RoundGameShareButton";
import { RankedRoundGame } from "@/components/RankedRoundGame";
import { BestTeamRoundGame } from "@/components/BestTeamRoundGame";

import { calculatorPreferenceKey, readCalculatorPreferences, readMainPreferences, writeCalculatorPreferences, type CalculatorMode } from "@/lib/roundCalculatorPreferences";

const money = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });

export function RoundGameCalculator({
  players, holes, scores, open, onClose, roundId, scope, accountId, readOnly = false,
}: {
  players: GamePlayer[];
  holes: GameHole[];
  scores: GameScores;
  open: boolean;
  accountId: string | null;
  readOnly?: boolean;
  onClose: () => void;
  roundId: string;
  scope: "group" | "casual";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const help = useId();
  const playerIds = players.map(({ id }) => id);
  const key = calculatorPreferenceKey(accountId, scope, roundId, playerIds);
  const [initial] = useState(() => readMainPreferences(readCalculatorPreferences(key), playerIds));
  const [selectedIds, setSelectedIds] = useState(() => new Set(initial.selectedIds));
  const activePlayers = players.filter(({ id }) => selectedIds.has(id));
  const [game, setGame] = useState(initial.game);
  const [rate, setRate] = useState(initial.rate);
  const [birdieDouble, setBirdieDouble] = useState(initial.birdieDouble);
  const [turbo, setTurbo] = useState(initial.turbo);
  useEffect(() => {
    writeCalculatorPreferences(key, { selectedIds: [...selectedIds], game, rate, birdieDouble, turbo });
  }, [key, selectedIds, game, rate, birdieDouble, turbo]);
  const satang = parseBaht(rate);
  const { points, counted } = dogfightTotals(activePlayers, holes, scores, { birdieDouble, turbo });

  const dogfightShare = counted > 0 ? formatRoundGameShare({
    mode: "หมากัด",
    counted,
    holes: holes.length,
    unit: "แต้ม",
    totals: activePlayers.map(({ name }, i) => ({ name, value: points[i], satang: satang === null ? undefined : satang * points[i] })),
    notes: [
      ...(birdieDouble ? ["เบอร์ดี้ ×2"] : []),
      ...(turbo ? ["เทอร์โบหลุม 9/18 ×2"] : []),
    ],
  }) : "";

  useEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby={title} onCancel={(event) => { event.preventDefault(); onClose(); }} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-4 text-gray-900 shadow-xl backdrop:bg-black/50">
      <div className="flex items-center justify-between gap-3">
        <h2 id={title} className="text-lg font-bold text-green-900">คำนวณเงิน</h2>
        <button data-golf-button="secondary" type="button" onClick={onClose} className="rounded-xl px-3 py-2 text-sm font-semibold">ปิด</button>
      </div>
      <p className="mt-2 text-sm text-gray-600">ใช้สกอร์ที่บันทึกแล้วเท่านั้น ไม่มีการรับเงินหรือโอนเงิน</p>
      {key && <p className="mt-1 text-xs text-gray-600">จำค่าหมากัดและ Best ของรอบนี้อัตโนมัติบนเครื่องนี้</p>}
      {game === "dogfight" && players.length >= 2 && <fieldset aria-describedby={help} className="mt-4 min-w-0 rounded-xl border border-green-200 p-3">
        <legend className="px-1 text-sm font-bold text-green-900">เลือกคนเล่น ({activePlayers.length}/{players.length})</legend>
        <p id={help} className="mb-2 text-xs text-gray-600">เอาติ๊กออกเฉพาะคนที่ไม่ร่วมเกม สกอร์การ์ดไม่เปลี่ยน</p>
        <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto">
          {players.map(({ id, name }) => (
            <label key={id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg bg-green-50 px-2 py-1.5 text-sm">
              <input className="size-4 shrink-0 accent-green-700" type="checkbox" checked={selectedIds.has(id)} onChange={(event) => {
                const checked = event.target.checked;
                setSelectedIds((previous) => {
                  const next = new Set(previous);
                  if (checked) next.add(id);
                  else next.delete(id);
                  return next;
                });
              }} />
              <span className="min-w-0 break-words">{name}</span>
            </label>
          ))}
        </div>
      </fieldset>}
      {players.length >= 2 && <label className="mt-4 block text-sm font-semibold">รูปแบบเกม
        <select value={game} onChange={(event) => setGame(event.target.value as CalculatorMode)} className="mt-1 block w-full rounded-xl border border-gray-300 p-2.5">
          <option value="dogfight">หมากัด</option>
          <option value="ranked">ได้–รอด–เสียรายหลุม</option>
          <option value="best">Best 1 / 2 / 3 · 2 หรือ 3 ทีม</option>
        </select>
      </label>}
      {game === "best" && players.length >= 2 ? <BestTeamRoundGame players={players} holes={holes} scores={scores} preferenceKey={key ? key + ":best" : null} /> : game === "ranked" && players.length >= 2 ? <RankedRoundGame players={players} holes={holes} scores={scores} roundId={roundId} scope={scope} active={open} readOnly={readOnly} /> : activePlayers.length < 2 ? (
        <p className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-green-900">{players.length < 2 ? "รอบนี้มีผู้เล่นไม่ถึง 2 คน จึงไม่มียอดเทียบกัน" : "เลือกคนเล่นอย่างน้อย 2 คนเพื่อคำนวณ"}</p>
      ) : (
        <section className="mt-4 space-y-3">
          <h3 className="font-bold text-green-900">หมากัด · ดวลทุกคู่</h3>
          <label className="block text-sm font-semibold">
            บาทต่อแต้ม
            <input type="text" inputMode="decimal" maxLength={9} value={rate} onChange={(event) => setRate(event.target.value)} className="mt-1 block w-full rounded-xl border border-gray-300 p-2.5" placeholder="ไม่ใส่จะแสดงเฉพาะแต้ม" aria-invalid={rate !== "" && satang === null} />
          </label>
          {rate && satang === null && <p className="text-sm text-red-700">กรอกจำนวนเงินตั้งแต่ 0 ถึง 999,999.99 บาท</p>}
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={birdieDouble} onChange={(event) => setBirdieDouble(event.target.checked)} />เบอร์ดี้ ×2</label>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={turbo} onChange={(event) => setTurbo(event.target.checked)} />เทอร์โบหลุม 9/18 ×2 (คูณซ้อน)</label>
          <p className="text-xs text-gray-600">เสมอ 0 · อีเกิล ×3 · อัลบาทรอส ×4 · โฮลอินวัน ×50</p>
          <p className="text-sm text-gray-700">นับแล้ว {counted}/{holes.length} หลุม เฉพาะหลุมที่ทุกคนมีสกอร์ครบ</p>
          {counted === 0 ? <p className="text-sm text-green-900">ยังไม่มีหลุมที่ทุกคนบันทึกสกอร์ครบ</p> : (
            <ul className="divide-y divide-green-100 rounded-xl bg-green-50 px-3">
              {activePlayers.map((player, index) => {
                const point = points[index];
                const sign = point > 0 ? "+" : "";
                return <li key={player.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
                  <span className="min-w-0 break-words">{player.name}</span>
                  <span className={point < 0 ? "font-semibold text-red-800" : "font-semibold text-green-900"}>{sign}{point} แต้ม{satang !== null && ` · ${satang === 0 ? "" : sign}${money.format(point * satang / 100 || 0)} บาท`}</span>
                </li>;
              })}
            </ul>
          )}
          {dogfightShare && <RoundGameShareButton summary={dogfightShare} />}
        </section>
      )}
    </dialog>
  );
}
