"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { PrizeWheel, type WheelKind, type WheelResult } from "./PrizeWheel";
import { WHEEL_SPIN_MS, wheelStopAngle } from "./wheel";
import { drawOne, grandPrizePool, MAX_INPUT_LENGTH, MAX_PLAYERS, MAX_TEAMS, parseNames, splitTeams, type GrandPrizeEligibility } from "./draw";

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
        <button data-golf-button="primary" type="submit" className={`${primary} w-full`}>{teams.length ? "สุ่มทีมใหม่" : "สุ่มแบ่งทีม"}</button>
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

type ActiveSpin = WheelResult & { remainingAfterDraw: string[] };

function LuckyDraw() {
  const [names, setNames] = useState("");
  const [remaining, setRemaining] = useState<string[] | null>(null);
  const [winners, setWinners] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [resetPending, setResetPending] = useState(false);
  const [eligibility, setEligibility] = useState<GrandPrizeEligibility>("everyone");
  const [grandWinner, setGrandWinner] = useState<string | null>(null);
  const [grandPending, setGrandPending] = useState(false);
  const [grandError, setGrandError] = useState("");
  const grandPool = grandPrizePool(remaining ?? [], winners, eligibility);
  const [spin, setSpin] = useState<ActiveSpin | null>(null);
  const [wheelResult, setWheelResult] = useState<WheelResult | null>(null);
  const spinLock = useRef(false);
  const wheelRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  let wheelPool = spin?.pool ?? wheelResult?.pool ?? remaining ?? [];
  if (!spin && !wheelResult && remaining === null && names.trim()) {
    try {
      wheelPool = parseNames(names);
    } catch {
      // Validation is shown when the user submits, not while pasting or typing.
    }
  }

  useEffect(() => {
    if (!spin) return;
    let active = true;
    let animation: Animation | undefined;
    let timeout: number | undefined;
    function finish() {
      if (!active || !spin) return;
      active = false;
      if (timeout !== undefined) window.clearTimeout(timeout);
      setWheelResult(spin);
      if (spin.kind === "grand") {
        setGrandWinner(spin.winner);
        setGrandPending(false);
      } else {
        setRemaining(spin.remainingAfterDraw);
        setWinners((current) => [...current, spin.winner]);
      }
      setSpin(null);
      spinLock.current = false;
    }

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduceMotion || !wheelRef.current?.animate) {
      timeout = window.setTimeout(finish, 0);
    } else {
      stageRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      try {
        animation = wheelRef.current.animate([
          { transform: "rotate(0deg)" },
          { transform: `rotate(${spin.angle}deg)` },
        ], { duration: WHEEL_SPIN_MS, easing: "cubic-bezier(.12,.72,.13,1)", fill: "forwards" });
        animation.finished.then(finish, finish);
        timeout = window.setTimeout(finish, WHEEL_SPIN_MS + 250);
      } catch {
        timeout = window.setTimeout(finish, 0);
      }
    }

    return () => {
      active = false;
      if (timeout !== undefined) window.clearTimeout(timeout);
      animation?.cancel();
    };
  }, [spin]);

  function startSpin(kind: WheelKind, pool: readonly string[]) {
    if (spinLock.current) return;
    const result = drawOne(pool);
    if (!result) return;
    spinLock.current = true;
    setSpin({
      kind,
      pool,
      winner: result.winner,
      angle: wheelStopAngle(pool.length, pool.indexOf(result.winner)),
      remainingAfterDraw: result.remaining,
    });
  }


  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (resetPending || grandPending || grandWinner !== null || spinLock.current) return;
    try {
      startSpin("regular", remaining ?? parseNames(names));
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "จับรางวัลไม่สำเร็จ");
    }
  }

  function drawGrandPrize() {
    if (!grandPending || resetPending || grandWinner !== null || spinLock.current) return;
    try {
      startSpin("grand", grandPool);
      setGrandError("");
    } catch {
      setGrandError("จับรางวัลใหญ่ไม่สำเร็จ ลองอีกครั้งได้");
    }
  }

  function reset() {
    if (spinLock.current) return;
    setWheelResult(null);
    setEligibility("everyone");
    setGrandWinner(null);
    setGrandPending(false);
    setGrandError("");
    setRemaining(null);
    setWinners([]);
    setError("");
    setResetPending(false);
  }

  return (
    <section id="game-draw" aria-labelledby="draw-title" className="space-y-4">
      <h2 id="draw-title" className="text-xl font-bold">จับรางวัล Lucky Draw</h2>
      <p className="text-sm text-[#55745d]">รางวัลทั่วไปสุ่มทีละคนแบบไม่ซ้ำ ส่วนรางวัลใหญ่เลือกได้ว่าจะให้ใครกลับมาลุ้น</p>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-2">
          <PrizeWheel wheelRef={wheelRef} stageRef={stageRef} pool={wheelPool} spinning={spin?.kind ?? null} result={wheelResult} />
          <button data-golf-button="primary" type="submit" disabled={spin !== null || remaining?.length === 0 || resetPending || grandPending || grandWinner !== null} className={`${primary} w-full`}>
            {spin !== null ? "กำลังหมุนวงล้อ…" : grandWinner !== null ? "ปิดรอบรางวัลทั่วไปแล้ว" : remaining === null ? "จับรางวัล" : remaining.length ? "จับรางวัลถัดไป" : "จับครบทุกคนแล้ว"}
          </button>
        </div>
        {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
        <NameList id="draw-names" value={names} setValue={(value) => { setNames(value); setError(""); }} locked={remaining !== null || spin !== null} />
      </form>
      {winners.length > 0 && (
        <div className="space-y-4">
          <p className="text-sm text-[#55745d]">ยังไม่ได้รางวัลทั่วไป {remaining?.length} คน</p>
          <details className="rounded-xl border border-green-100 px-4">
            <summary className="cursor-pointer py-3 font-semibold">รายชื่อผู้ได้รางวัลทั่วไป ({winners.length})</summary>
            <ol className="ml-6 list-decimal space-y-1 break-words pb-3">
              {winners.map((winner) => <li key={winner}>{winner}</li>)}
            </ol>
          </details>
          <section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4" aria-labelledby="grand-title">
            <h3 id="grand-title" className="text-lg font-bold text-amber-950">🏆 รางวัลใหญ่</h3>
            {grandWinner !== null ? (
              <div className="rounded-xl bg-white p-3 text-center">
                <p className="text-sm font-semibold text-[#55745d]">ผู้ได้รางวัลใหญ่</p>
                <p className="mt-1 break-words text-2xl font-bold">{grandWinner}</p>
                <p className="mt-2 text-sm">จับจาก {eligibility === "everyone" ? "ทุกคน" : "คนที่ยังไม่ได้รางวัล"} ({grandPool.length} คน)</p>
              </div>
            ) : (
              <>
                <fieldset className="space-y-2" disabled={spin !== null || grandPending || resetPending}>
                  <legend className="mb-2 font-semibold">ใครมีสิทธิ์ลุ้นรางวัลใหญ่?</legend>
                  {([
                    ["everyone", "ทุกคนลุ้นใหม่", "รวมคนที่เคยได้รางวัลทั่วไปแล้ว"],
                    ["not-yet-won", "เฉพาะคนที่ยังไม่ได้รางวัล", "ไม่รวมผู้ได้รางวัลทั่วไป"],
                  ] as const).map(([value, title, description]) => (
                    <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-white p-3">
                      <input type="radio" name="grand-eligibility" className="mt-1 size-4 shrink-0 accent-[#2f7048]" value={value} checked={eligibility === value} onChange={() => setEligibility(value)} />
                      <span>
                        <span className="block font-semibold">{title}</span>
                        <span className="block text-sm text-[#55745d]">{description}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <p role="status" className="text-sm font-semibold">
                  {grandPool.length ? `มีสิทธิ์ลุ้น ${grandPool.length} คน` : "ทุกคนได้รางวัลทั่วไปแล้ว เลือก “ทุกคนลุ้นใหม่” เพื่อจับรางวัลใหญ่"}
                </p>
                {grandPending ? (
                  <div className="space-y-2">
                    <p className="text-sm">ยืนยันแล้วจะจับรางวัลใหญ่ 1 คนและปิดรอบ ผลรางวัลทั่วไปจะยังอยู่</p>
                    {grandError && <p role="alert" className="text-sm font-semibold text-red-700">{grandError}</p>}
                    <div className="flex flex-wrap gap-2">
                      <button data-golf-button="primary" type="button" disabled={spin !== null} onClick={drawGrandPrize} className={primary}>ยืนยันจับรางวัลใหญ่</button>
                      <button data-golf-button="secondary" type="button" disabled={spin !== null} onClick={() => { setGrandPending(false); setGrandError(""); }} className={`${secondary} disabled:opacity-60`}>กลับไปเลือก</button>
                    </div>
                  </div>
                ) : (
                  <button data-golf-button="primary" type="button" disabled={spin !== null || grandPool.length === 0 || resetPending} onClick={() => setGrandPending(true)} className={`${primary} w-full`}>
                    จับรางวัลใหญ่
                  </button>
                )}
              </>
            )}
          </section>
          {resetPending ? (
            <div className="rounded-xl bg-[#f5f7ef] p-3">
              <p role="status" className="mb-2 text-sm">เริ่มรอบใหม่จะล้างผลจับรางวัล แต่เก็บรายชื่อเดิมไว้ให้แก้ได้</p>
              <div className="flex flex-wrap gap-2">
                <button data-golf-button="primary" type="button" onClick={reset} className={primary}>ยืนยันเริ่มรอบใหม่</button>
                <button data-golf-button="secondary" type="button" onClick={() => setResetPending(false)} className={secondary}>ยกเลิก</button>
              </div>
            </div>
          ) : (
            <button data-golf-button="secondary" type="button" disabled={spin !== null || grandPending} onClick={() => setResetPending(true)} className={`${secondary} disabled:opacity-60`}>เริ่มรอบใหม่</button>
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
          <button data-golf-button="choice"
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
