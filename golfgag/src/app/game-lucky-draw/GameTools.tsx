"use client";

import { useState, type FormEvent } from "react";
import { drawOne, MAX_INPUT_LENGTH, MAX_PLAYERS, MAX_TEAMS, parseNames, splitTeams } from "./draw";

const field = "w-full rounded-xl border border-[#9bad9e] bg-white px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f7048] disabled:bg-[#f5f7ef]";
const primary = "min-h-11 rounded-xl bg-[#2f7048] px-4 py-2 font-semibold text-white hover:bg-[#244b35] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f7048] disabled:opacity-60";
const secondary = "min-h-11 rounded-xl border border-[#9bad9e] px-4 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f7048]";

function NameList({ id, value, setValue, locked = false }: {
  id: string;
  value: string;
  setValue: (value: string) => void;
  locked?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold">รายชื่อผู้เล่น</label>
      <p id={`${id}-hint`} className="mb-2 mt-1 text-sm text-[#55745d]">
        ใส่ชื่อเล่น 1 คนต่อบรรทัด สูงสุด {MAX_PLAYERS} คน
      </p>
      <textarea
        id={id}
        aria-describedby={`${id}-hint`}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        rows={5}
        maxLength={MAX_INPUT_LENGTH}
        placeholder={"ไอซ์\nน้อย\nอาท"}
        className={field}
        disabled={locked}
      />
    </div>
  );
}

function Teams() {
  const [names, setNames] = useState("");
  const [count, setCount] = useState("2");
  const [teams, setTeams] = useState<string[][]>([]);
  const [error, setError] = useState("");

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      setTeams(splitTeams(parseNames(names), Number(count)));
      setError("");
    } catch (error) {
      setTeams([]);
      setError(error instanceof Error ? error.message : "สุ่มไม่สำเร็จ");
    }
  }

  function clearResult() {
    setTeams([]);
    setError("");
  }

  return (
    <section id="game-teams" aria-labelledby="teams-title" className="space-y-4">
      <h2 id="teams-title" className="text-xl font-bold">สุ่มแบ่งทีม</h2>
      <p className="text-sm text-[#55745d]">แบ่งทีมให้มีจำนวนคนใกล้เคียงกัน โดยไม่ใช้แต้มต่อ</p>
      <form onSubmit={onSubmit} className="space-y-4">
        <NameList id="team-names" value={names} setValue={(value) => { setNames(value); clearResult(); }} />
        <div>
          <label htmlFor="team-count" className="mb-1 block font-semibold">จำนวนทีม</label>
          <select id="team-count" className={field} value={count} onChange={(event) => { setCount(event.target.value); clearResult(); }}>
            {Array.from({ length: MAX_TEAMS - 1 }, (_, index) => <option key={index + 2}>{index + 2}</option>)}
          </select>
        </div>
        {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
        <button type="submit" className={`${primary} w-full`}>{teams.length ? "สุ่มทีมใหม่" : "สุ่มแบ่งทีม"}</button>
      </form>
      {teams.length > 0 && (
        <div aria-live="polite" className="grid gap-3 sm:grid-cols-2">
          {teams.map((team, index) => (
            <article key={index} className="min-w-0 rounded-2xl bg-[#e5efdf] p-4">
              <h3 className="font-bold">ทีม {index + 1} · {team.length} คน</h3>
              <ul className="mt-2 list-inside list-disc break-words">
                {team.map((name) => <li key={name}>{name}</li>)}
              </ul>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function LuckyDraw() {
  const [names, setNames] = useState("");
  const [remaining, setRemaining] = useState<string[] | null>(null);
  const [winners, setWinners] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [resetPending, setResetPending] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (resetPending) return;
    try {
      const result = drawOne(remaining ?? parseNames(names));
      if (!result) return;
      setRemaining(result.remaining);
      setWinners((current) => [...current, result.winner]);
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "จับรางวัลไม่สำเร็จ");
    }
  }

  function reset() {
    setRemaining(null);
    setWinners([]);
    setError("");
    setResetPending(false);
  }

  return (
    <section id="game-draw" aria-labelledby="draw-title" className="space-y-4">
      <h2 id="draw-title" className="text-xl font-bold">จับรางวัล Lucky Draw</h2>
      <p className="text-sm text-[#55745d]">สุ่มครั้งละ 1 คน ผู้ที่ได้รางวัลแล้วจะไม่ถูกสุ่มซ้ำในรอบนี้</p>
      <form onSubmit={onSubmit} className="space-y-4">
        <NameList id="draw-names" value={names} setValue={(value) => { setNames(value); setError(""); }} locked={remaining !== null} />
        {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
        <button type="submit" disabled={remaining?.length === 0 || resetPending} className={`${primary} w-full`}>
          {remaining === null ? "จับรางวัล" : remaining.length ? "จับรางวัลถัดไป" : "จับครบทุกคนแล้ว"}
        </button>
      </form>
      {winners.length > 0 && (
        <div className="space-y-4">
          <div role="status" className="rounded-2xl bg-[#e5efdf] p-4 text-center">
            <p className="text-sm font-semibold text-[#55745d]">ผู้ได้รางวัลล่าสุด</p>
            <p className="mt-1 break-words text-2xl font-bold">{winners.at(-1)}</p>
            <p className="mt-2 text-sm">เหลือในกล่อง {remaining?.length} คน</p>
          </div>
          <details className="rounded-xl border border-green-100 px-4">
            <summary className="cursor-pointer py-3 font-semibold">รายชื่อผู้ได้รางวัล ({winners.length})</summary>
            <ol className="ml-6 list-decimal space-y-1 break-words pb-3">
              {winners.map((winner) => <li key={winner}>{winner}</li>)}
            </ol>
          </details>
          {resetPending ? (
            <div className="rounded-xl bg-[#f5f7ef] p-3">
              <p role="status" className="mb-2 text-sm">เริ่มรอบใหม่จะล้างผลจับรางวัล แต่เก็บรายชื่อเดิมไว้ให้แก้ได้</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={reset} className={primary}>ยืนยันเริ่มรอบใหม่</button>
                <button type="button" onClick={() => setResetPending(false)} className={secondary}>ยกเลิก</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setResetPending(true)} className={secondary}>เริ่มรอบใหม่</button>
          )}
        </div>
      )}
    </section>
  );
}

export function GameTools() {
  const [mode, setMode] = useState<"teams" | "draw">("teams");
  return (
    <div className="space-y-4">
      <div role="group" aria-label="เลือกกิจกรรม" className="grid grid-cols-2 gap-2 rounded-2xl bg-[#e5efdf] p-2">
        {([["teams", "👥 สุ่มแบ่งทีม"], ["draw", "🎁 จับรางวัล"]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMode(id)}
            aria-pressed={mode === id}
            aria-controls={`game-${id}`}
            className={`min-h-11 rounded-xl px-2 py-2 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f7048] ${mode === id ? "bg-[#2f7048] text-white" : "hover:bg-white"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="rounded-3xl bg-white p-4 shadow-sm sm:p-6">
        <div hidden={mode !== "teams"}><Teams /></div>
        <div hidden={mode !== "draw"}><LuckyDraw /></div>
      </div>
    </div>
  );
}
