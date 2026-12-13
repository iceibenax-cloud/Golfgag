"use client";

import { useEffect, useId, useRef, useState } from "react";
import { dogfightTotals, parseBaht, type GameHole, type GamePlayer, type GameScores } from "@/lib/roundGameTotals";

import { RankedRoundGame } from "@/components/RankedRoundGame";

const money = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });

export function RoundGameCalculator({
  players, holes, scores, onClose,
}: {
  players: GamePlayer[];
  holes: GameHole[];
  scores: GameScores;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [game, setGame] = useState("dogfight");
  const [rate, setRate] = useState("");
  const [birdieDouble, setBirdieDouble] = useState(true);
  const [turbo, setTurbo] = useState(false);
  const satang = parseBaht(rate);
  const { points, counted } = dogfightTotals(players, holes, scores, { birdieDouble, turbo });

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={title} onCancel={(event) => { event.preventDefault(); onClose(); }} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-4 text-gray-900 shadow-xl backdrop:bg-black/50">
      <div className="flex items-center justify-between gap-3">
        <h2 id={title} className="text-lg font-bold text-green-900">คำนวณเงิน</h2>
        <button data-golf-button="secondary" type="button" onClick={onClose} className="rounded-xl px-3 py-2 text-sm font-semibold">ปิด</button>
      </div>
      <p className="mt-2 text-sm text-gray-600">ใช้สกอร์ที่บันทึกแล้วเท่านั้น ไม่มีการรับเงินหรือโอนเงิน</p>
      {players.length >= 2 && <label className="mt-4 block text-sm font-semibold">รูปแบบเกม
        <select value={game} onChange={(event) => setGame(event.target.value)} className="mt-1 block w-full rounded-xl border border-gray-300 p-2.5">
          <option value="dogfight">หมากัด</option>
          <option value="ranked">ได้–รอด–เสียรายหลุม</option>
        </select>
      </label>}
      {players.length < 2 ? (
        <p className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-green-900">รอบนี้มีผู้เล่นไม่ถึง 2 คน จึงไม่มียอดเทียบกัน</p>
      ) : game === "ranked" ? <RankedRoundGame players={players} holes={holes} scores={scores} /> : (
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
              {players.map((player, index) => {
                const point = points[index];
                const sign = point > 0 ? "+" : "";
                return <li key={player.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
                  <span className="min-w-0 break-words">{player.name}</span>
                  <span className={point < 0 ? "font-semibold text-red-800" : "font-semibold text-green-900"}>{sign}{point} แต้ม{satang !== null && ` · ${satang === 0 ? "" : sign}${money.format(point * satang / 100 || 0)} บาท`}</span>
                </li>;
              })}
            </ul>
          )}
        </section>
      )}
    </dialog>
  );
}
