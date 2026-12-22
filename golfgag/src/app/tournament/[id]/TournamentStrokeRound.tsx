"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type StrokeRound = {
  scoring_method?: string;
  started: boolean; closed: boolean; can_start: boolean; can_close: boolean; can_score: boolean;
  pars: number[] | null; strokes: (number | null)[] | null;
  cards_total: number | null; cards_complete: number | null;
  playing_handicap?: number | null; submitted_at?: string | null; can_manage_submission?: boolean;
  cards_submitted?: number | null; cards_waiting_submission?: number | null;
};
type ScorecardProgress = {
  holes: number; total: number; complete: number; submitted: number; waiting: number;
  players: { nickname: string; holes_played: number; submitted: boolean }[];
};
const PROGRESS_PAGE_SIZE = 25;
const messages: Record<string, string> = {
  INVALID_STATE: "ตอนนี้เริ่มหรือปิดรอบไม่ได้ กรุณาอัปเดตสถานะ",
  PUBLISH_PAIRINGS_FIRST: "กรุณาประกาศก๊วนก่อนเริ่มการแข่งขัน",
  SYSTEM_36_REQUIRES_18: "System 36 ต้องใช้สนาม 18 หลุม",
  DOUBLE_PEORIA_LAYOUT: "Double Peoria ต้องใช้ 18 หลุม โดยแต่ละครึ่งต้องมีพาร์ 3, 4 และ 5",
  INVALID_LAYOUT: "ข้อมูลพาร์หรือจำนวนหลุมไม่ครบ",
  MISSING_PLAYING_HANDICAPS: "กรุณาบันทึกแต้มต่อ Net ให้ครบทุกคนที่เช็กอินและอยู่ในก๊วนก่อนเริ่มรอบ",
  NO_PLAYERS: "ยังไม่มีคนเช็กอินและจัดก๊วน",
  NOT_AUTHORIZED: "บัญชีนี้ไม่มีสิทธิ์ทำรายการ",
  INVALID_STROKES: "กรอกจำนวนสโตรกเป็นเลข 1 ถึง 30",
  SCORE_CHANGED: "สกอร์หลุมนี้เปลี่ยนจากอีกเครื่องแล้ว กรุณาอัปเดตสกอร์ก่อนแก้",
  CARD_SUBMITTED: "ส่งสกอร์แล้ว หากต้องแก้ให้ยกเลิกส่งก่อน",
  CARD_INCOMPLETE: "กรอกสกอร์ให้ครบทุกหลุมก่อนส่ง",
  ROUND_CLOSED: "ผู้จัดปิดการกรอกสกอร์แล้ว กรุณาอัปเดตสถานะ",
};

function relativeToPar(difference: number) {
  return difference === 0 ? "E" : difference > 0 ? "+" + difference : String(difference);
}

function savedTotals(strokes: (number | null)[], pars: number[]) {
  return strokes.reduce((total, value, index) => {
    if (value !== null && value > 0) {
      total.strokes += value;
      total.par += pars[index];
      total.points += Math.max(0,pars[index] + 2 - value);
    }
    return total;
  }, { strokes: 0, par: 0, points: 0 });
}

function splitScorecard(pars: number[], strokes: (number | null)[]) {
  return Array.from({ length: Math.ceil(pars.length / 9) }, (_, block) => {
    const start = block * 9;
    const segmentPars = pars.slice(start, start + 9);
    const segmentScores = strokes.slice(start, start + 9);
    const subtotal = savedTotals(segmentScores, segmentPars);
    return {
      label: pars.length <= 9 ? "TOT" : block === 0 ? "OUT" : block === 1 ? "IN" : `N${start + 9}`,
      fullPar: segmentPars.reduce((sum, par) => sum + par, 0),
      subtotal,
      holes: segmentPars.map((par, index) => ({ number: start + index + 1, par, score: segmentScores[index] ?? null })),
    };
  });
}

function scoreAppearance(strokes: number | null, par: number) {
  if (strokes === 0) return { label: "เก็บลูก · 0 แต้ม", color: "border-gray-300 bg-gray-100 text-gray-800" };
  if (strokes === null) return { label: "ยังไม่กรอกคะแนน", color: "border-gray-300 bg-white text-gray-800" };
  const difference = strokes - par;
  if (strokes === 1) return { label: "Hole in One", color: "border-transparent bg-red-600 text-white" };
  if (difference <= -3) return { label: difference === -3 ? "Albatross" : String(difference), color: "border-transparent bg-orange-500 text-gray-950" };
  if (difference === -2) return { label: "Eagle", color: "border-transparent bg-purple-600 text-white" };
  if (difference === -1) return { label: "Birdie", color: "border-transparent bg-yellow-400 text-gray-900" };
  if (difference === 0) return { label: "Par", color: "border-transparent bg-sky-600 text-white" };
  if (difference === 1) return { label: "Bogey", color: "border-transparent bg-gray-200 text-gray-900" };
  if (difference === 2) return { label: "Double Bogey", color: "border-transparent bg-gray-600 text-white" };
  return { label: difference === 3 ? "Triple Bogey" : "เกินพาร์", color: "border-transparent bg-gray-950 text-white" };
}

export default function TournamentStrokeRound({ id, owner, layouts, onStatusChange }: {
  id: string; owner: boolean; layouts: { layout_name: string; hole_count: number; play_order: number }[]; onStatusChange: (status: "in_progress" | "completed") => void;
}) {
  const [round, setRound] = useState<StrokeRound | null>(null);
  const [state, setState] = useState<"loading" | "loaded" | "hidden" | "error">("loading");
  const [revision, setRevision] = useState(0);
  const [hole, setHole] = useState(1);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const holeButtons = useRef<HTMLDivElement>(null);
  const [showProgress, setShowProgress] = useState(false);
  const [progressPage, setProgressPage] = useState(0);
  const [progress, setProgress] = useState<ScorecardProgress | null>(null);
  const [progressRefresh, setProgressRefresh] = useState(0);
  const [progressError, setProgressError] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc("get_golf_tournament_stroke_round", { p_tournament_id: id });
        if (!active) return;
        if (error) {
          setRound(null);
          setState(error.code === "PGRST202" ? "hidden" : "error");
          return;
        }
        const result = data as StrokeRound | null;
        setRound(result);
        const first = result?.strokes?.findIndex(n => n === null) ?? -1;
        setHole(first < 0 ? 1 : first + 1);
        setInput(first < 0 && result?.strokes?.[0] != null ? String(result.strokes[0] || "") : "");
        setStale(false);
        setState("loaded");
      } catch {
        if (active) {
          setRound(null);
          setState("error");
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [id, revision]);

  useEffect(() => {
    if (!owner || !showProgress) return;
    let active = true;
    async function loadProgress() {
      setProgressError(false);
      try {
        const { data, error } = await supabase.rpc("get_golf_tournament_scorecard_progress", {
          p_tournament_id: id, p_offset: progressPage * PROGRESS_PAGE_SIZE,
        });
        if (!active) return;
        if (error || !data) { setProgressError(true); return; }
        setProgress(data as ScorecardProgress);
      } catch {
        if (active) setProgressError(true);
      }
    }
    void loadProgress();
    return () => { active = false; };
  }, [id, owner, showProgress, progressPage, progressRefresh, revision]);

  function changeProgressPage(next: number) {
    if (next !== progressPage) setProgress(null);
    setProgressPage(next);
  }

  function reload() {
    if (!stale && round?.can_score && inputChanged &&
      !window.confirm("อัปเดตและทิ้งคะแนนที่ยังไม่ได้บันทึก?")) return;
    setError(""); setNotice(""); setState("loading"); changeProgressPage(0); setRevision(n => n + 1);
  }

  function selectHole(n: number) {
    if (pending || n < 1 || n > (round?.pars?.length ?? 0)) return false;
    if (n === hole) return true;
    if (!stale && round?.can_score && inputChanged &&
      !window.confirm("เปลี่ยนหลุมโดยไม่บันทึกคะแนนที่แก้ไว้?")) return false;
    setHole(n);
    const value = round?.strokes?.[n - 1];
    setInput(!value ? "" : String(value));
    setNotice("");
    if (!stale) setError("");
    return true;
  }

  function jumpFromCard(n: number) {
    if (selectHole(n)) holeButtons.current?.querySelector<HTMLButtonElement>(`[data-hole="${n}"]`)?.focus();
  }

  async function setRoundState(close: boolean) {
    if (!round || busy.current || !(close ? round.can_close : round.can_start)) return;
    if (!close && !window.confirm("เริ่มการแข่งขันและปิดรับสมัคร? ระบบจะเปิดสกอร์ให้คนที่เช็กอินและอยู่ในก๊วนที่ประกาศแล้วเท่านั้น")) return;
    busy.current = true;
    setPending(true); setError(""); setNotice("");
    let writeAttempted = false;
    try {
      if (close) {
        const { data, error } = await supabase.rpc("get_golf_tournament_stroke_round", { p_tournament_id: id });
        const latest = data as StrokeRound | null;
        if (error || !latest ||
          latest.cards_total == null || latest.cards_complete == null || latest.cards_waiting_submission == null) {
          setError("ตรวจสถานะสกอร์ล่าสุดไม่สำเร็จ ยังไม่ได้ปิดรอบ กรุณาลองอีกครั้ง");
          return;
        }
        if (!latest.can_close) {
          setError("สถานะรอบเปลี่ยนแล้ว กรุณากดอัปเดตสกอร์");
          return;
        }
        const missing = latest.cards_total - latest.cards_complete;
        const waiting = latest.cards_waiting_submission;
        const warnings = [
          missing > 0 ? "กรอกไม่ครบ " + missing + " คน" : "",
          waiting > 0 ? "กรอกครบแต่ยังไม่ส่ง " + waiting + " คน" : "",
          inputChanged && round.can_score ? "คะแนนของคุณที่ยังไม่บันทึกจะไม่ถูกนับ" : "",
        ].filter(Boolean);
        const question = (warnings.length ? warnings.join("\n") + "\n\n" : "") +
          "ปิดการกรอกสกอร์และจบการแข่งขัน? หลังปิดผู้เล่นจะแก้คะแนนไม่ได้";
        if (!window.confirm(question)) return;
      }
      writeAttempted = true;
      const { data, error } = await supabase.rpc("set_golf_tournament_stroke_round", { p_tournament_id: id, p_close: close });
      if (error || !data) {
        setError(messages[error?.message ?? ""] ?? "เปลี่ยนสถานะการแข่งขันไม่สำเร็จ");
        return;
      }
      const result = data as StrokeRound;
      setRound(result);
      setProgressRefresh(n => n + 1);
      if (close) setInput(String(result.strokes?.[hole - 1] || ""));
      onStatusChange(result.closed ? "completed" : "in_progress");
      setNotice(close ? "ปิดการกรอกสกอร์แล้ว" : "เริ่มการแข่งขันแล้ว ผู้เล่นเปิดหน้านี้เพื่อกรอกสกอร์ได้");
    } catch {
      if (writeAttempted) setStale(true);
      setError(writeAttempted ? "เชื่อมต่อไม่สำเร็จ กรุณาอัปเดตสถานะก่อนลองใหม่" : "ตรวจสถานะสกอร์ล่าสุดไม่สำเร็จ ยังไม่ได้ปิดรอบ กรุณาลองอีกครั้ง");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function save(action: "stay" | "next" | "clear" | "pickup") {
    const clear = action === "clear";
    const pickup = action === "pickup";
    if (!round?.can_score || !round.strokes || stale || busy.current) return;
    const expected = round.strokes[hole - 1] ?? null;
    if (pickup && !stableford) return;
    const value = clear ? null : pickup ? 0 : Number(input);
    if (!clear && !pickup && (input === "" || !Number.isInteger(value) || value! < 1 || value! > 30)) {
      setError(messages.INVALID_STROKES); return;
    }
    if (pickup && !window.confirm("เก็บลูกและบันทึกหลุมนี้เป็น 0 แต้ม?")) return;
    if (clear && (expected === null || !window.confirm("ลบคะแนนที่บันทึกไว้ของหลุมนี้?"))) return;
    busy.current = true;
    setPending(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("save_golf_tournament_stroke", {
        p_tournament_id: id, p_hole: hole, p_expected: expected, p_strokes: value,
      });
      if (error || !data) {
        if (error && ["SCORE_CHANGED", "ROUND_CLOSED", "CARD_SUBMITTED"].includes(error.message)) setStale(true);
        setError(messages[error?.message ?? ""] ?? "บันทึกสกอร์ไม่สำเร็จ");
        return;
      }
      const result = data as StrokeRound;
      setRound(result);
      setProgressRefresh(n => n + 1);
      const savedMessage = pickup ? "หลุม " + hole + " · เก็บลูก (0 แต้ม)" : "บันทึกสกอร์หลุม " + hole + " แล้ว";
      if ((action === "next" || pickup) && result.strokes) {
        const nextAfterCurrent = result.strokes.findIndex((score, index) => index >= hole && score === null);
        const next = nextAfterCurrent >= 0 ? nextAfterCurrent : result.strokes.indexOf(null);
        if (next >= 0 && next !== hole - 1) {
          setHole(next + 1);
          setInput("");
          setNotice(savedMessage + " · ไปหลุม " + (next + 1));
          return;
        }
        if (next === -1) {
          setInput(!value ? "" : String(value));
          setNotice(savedMessage + " · กรอกครบทุกหลุมแล้ว");
          return;
        }
      }
      setInput(!value ? "" : String(value));
      setNotice(clear ? "ลบสกอร์หลุมนี้แล้ว" : savedMessage);
    } catch {
      setStale(true);
      setError("เชื่อมต่อไม่สำเร็จ กรุณาอัปเดตสกอร์ก่อนลองใหม่");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const stableford = round?.scoring_method === "stableford";
  const peoria = round?.scoring_method === "double_peoria";
  const filled = round?.strokes?.filter(n => n !== null) ?? [];
  const hasPickup = filled.includes(0);
  const totals = savedTotals(round?.strokes ?? [], round?.pars ?? []);
  const allFilled = Boolean(round?.pars?.length && filled.length === round.pars.length);
  const inputChanged = input !== String(round?.strokes?.[hole - 1] || "");

  const par = round?.pars?.[hole - 1] ?? 0;
  let localHole = hole;
  let layoutName = "";
  if (layouts.reduce((sum, layout) => sum + layout.hole_count, 0) === round?.pars?.length) {
    for (const layout of [...layouts].sort((a, b) => a.play_order - b.play_order)) {
      if (localHole <= layout.hole_count) { layoutName = layout.layout_name; break; }
      localHole -= layout.hole_count;
    }
  }
  const parsed = Number(input);
  const score = Number.isInteger(parsed) && parsed >= 1 && parsed <= 30 ? parsed : null;
  const pickedUp = stableford && round?.strokes?.[hole - 1] === 0 && input === "";
  const appearance = scoreAppearance(pickedUp ? 0 : score, par);

  function stepScore(delta: -1 | 1) {
    if (!round?.can_score || pending || stale || busy.current) return;
    setInput(previous => {
      const value = Number(previous);
      if (!Number.isInteger(value) || value < 1 || value > 30) return delta === 1 ? "1" : previous;
      return String(Math.min(30, Math.max(1, value + delta)));
    });
    setError("");
    setNotice("");
  }

  async function setSubmission(submit: boolean) {
    if (!round?.can_manage_submission || !round.strokes || pending || stale || busy.current ||
      (submit ? !allFilled || inputChanged || Boolean(round.submitted_at) : !round.submitted_at)) return;
    const question = submit
      ? "ยืนยันส่งสกอร์ที่กรอกครบทุกหลุมให้ผู้จัดตรวจ? หากต้องแก้ ยกเลิกส่งได้ก่อนปิดรอบ"
      : "ยกเลิกส่งเพื่อแก้ไข? สกอร์เดิมที่บันทึกไว้จะไม่หาย";
    if (!window.confirm(question)) return;
    busy.current = true;
    setPending(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_stroke_submission", {
        p_tournament_id: id, p_submit: submit, p_expected: submit ? round.strokes : null,
      });
      if (error || !data) {
        if (error && ["SCORE_CHANGED", "ROUND_CLOSED", "CARD_INCOMPLETE"].includes(error.message)) setStale(true);
        setError(messages[error?.message ?? ""] ?? "อัปเดตสถานะส่งสกอร์ไม่สำเร็จ");
        return;
      }
      const result = data as StrokeRound;
      setRound(result);
      setProgressRefresh(n => n + 1);
      setInput(String(result.strokes?.[hole - 1] || ""));
      setNotice(submit ? "ยืนยันส่งสกอร์ให้ผู้จัดแล้ว" : "ยกเลิกส่งแล้ว แก้สกอร์ได้อีกครั้ง");
    } catch {
      setStale(true);
      setError("เชื่อมต่อไม่สำเร็จ กรุณาอัปเดตสกอร์เพื่อตรวจสถานะก่อนลองใหม่");
    } finally {
      busy.current = false; setPending(false);
    }
  }

  if (state === "hidden") return null;
  return (
    <section id="tournament-score-entry" tabIndex={-1} aria-label="สกอร์การแข่งขัน" className="scroll-mt-4 space-y-3 rounded-3xl bg-white p-5 shadow-sm focus-visible:outline-2 focus-visible:outline-green-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">สกอร์การแข่งขัน</h2>
        <button data-golf-button="text" type="button" disabled={state === "loading" || pending} onClick={reload} className="min-h-11 text-sm font-semibold underline disabled:opacity-50">อัปเดตสกอร์</button>
      </div>
      {notice && <p role="status" className="text-sm font-semibold text-green-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {state === "loading" ? <p role="status" className="text-sm">กำลังโหลดสกอร์...</p>
        : state === "error" ? <p role="alert" className="text-sm text-red-800">โหลดสกอร์ไม่สำเร็จ ลองกดอัปเดตสกอร์</p>
        : !round?.started ? (
          <>
            <p className="text-sm">{owner ? "วันแข่ง หลังประกาศก๊วนแล้ว กดอัปเดตสกอร์เพื่อเริ่มรอบ" : "ยังไม่มีสกอร์การ์ดของคุณ กรุณารอผู้จัดเริ่มรอบ"}</p>
            {owner && round?.can_start && <button data-golf-button="primary" type="button" disabled={pending || stale} onClick={() => setRoundState(false)}
              className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">เริ่มการแข่งขัน</button>}
          </>
        ) : (
          <>
            {round.closed && <p className="text-sm font-semibold">ปิดการกรอกสกอร์แล้ว</p>}
            {owner && (
              <div className="space-y-2 text-sm">
                <p>กรอกครบ {(showProgress ? progress?.complete : undefined) ?? round.cards_complete}/{round.cards_total} คน{round.cards_submitted != null ? " · ยืนยันส่งแล้ว " + (showProgress ? progress?.submitted ?? round.cards_submitted : round.cards_submitted) + " คน" : ""}</p>
                {round.cards_waiting_submission != null && (
                  <>
                    <button data-golf-button="text" type="button" onClick={() => { setProgress(null); setProgressError(false); setProgressPage(0); setShowProgress(v => !v); }}
                      aria-expanded={showProgress} aria-controls="tournament-scorecard-progress" className="min-h-11 font-semibold underline">
                      {showProgress ? "ซ่อนความคืบหน้า" : "ดูความคืบหน้าการจดสกอร์"}
                    </button>
                    {showProgress && (
                      <div id="tournament-scorecard-progress" className="space-y-2 rounded-xl border border-green-100 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <p className="font-bold">กรอกครบแต่ยังไม่ส่ง {progress?.waiting ?? round.cards_waiting_submission} คน</p>
                          <button data-golf-button="text" type="button" onClick={() => { changeProgressPage(0); setProgressRefresh(n => n + 1); }}
                            className="min-h-11 text-xs font-semibold underline">อัปเดตความคืบหน้า</button>
                        </div>
                        {progressError ? <p role="alert">โหลดความคืบหน้าไม่สำเร็จ ลองอัปเดตอีกครั้ง</p>
                          : !progress ? <p role="status">กำลังโหลดความคืบหน้า...</p>
                          : progress.players.length ? (
                            <ul className="divide-y divide-green-100">
                              {progress.players.map((player, index) => (
                                <li key={index} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                                  <span className="min-w-0 break-words font-semibold">{player.nickname}</span>
                                  <span className="text-xs text-gray-700">{player.holes_played}/{progress.holes} หลุม · {player.submitted ? "ส่งแล้ว"
                                    : player.holes_played === progress.holes ? "กรอกครบแต่ยังไม่ส่ง"
                                      : player.holes_played === 0 ? "ยังไม่เริ่ม" : "กำลังจด"}</span>
                                </li>
                              ))}
                            </ul>
                          ) : <p>ไม่มีรายชื่อในหน้านี้</p>}
                        {progressPage > 0 && <button data-golf-button="text" type="button" onClick={() => changeProgressPage(progressPage - 1)} className="mr-2 min-h-11 underline">รายชื่อก่อนหน้า</button>}
                        {progress && (progressPage + 1) * PROGRESS_PAGE_SIZE < progress.total && <button data-golf-button="text" type="button" onClick={() => changeProgressPage(progressPage + 1)} className="min-h-11 underline">รายชื่อถัดไป</button>}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            {round.pars && round.strokes && (
              <div className="space-y-3">
                <p className="text-sm font-bold text-green-950">สกอร์ของฉัน · {filled.length}/{round.pars.length} หลุม · {stableford ? `รวม ${totals.points} แต้ม` : <>
                  รวม {totals.strokes} สโตรก{filled.length > 0 && ` (${relativeToPar(totals.strokes - totals.par)})`}
                </>}</p>
                {peoria && !round.closed && <p className="text-sm text-gray-600">หลุมที่ใช้คิดแต้มต่อ Double Peoria ถูกเก็บเป็นความลับจนปิดรอบ</p>}
                {round.playing_handicap != null && (
                  <p className="text-sm text-green-800">
                    แต้มต่อที่ใช้: {round.playing_handicap}{allFilled && ` · Net ${totals.strokes - round.playing_handicap}`}
                  </p>
                )}
                <div className="rounded-2xl border border-green-100 bg-white p-3 sm:p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,1fr)] items-center gap-1 sm:gap-2">
                    <button data-golf-button="secondary" type="button" disabled={pending || hole === 1} onClick={() => selectHole(hole - 1)}
                      className="min-h-11 justify-self-start rounded-xl border border-gray-200 px-2 text-xs font-semibold text-gray-700 disabled:opacity-30 sm:px-3 sm:text-sm">← ก่อน</button>
                    <div className="min-w-0 text-center">
                      <h3 className="text-xl font-bold text-green-900 sm:text-2xl">Hole {hole}</h3>
                      {layoutName && <p className="break-words text-xs text-gray-600">{layoutName} · หลุม {localHole}</p>}
                    </div>
                    <button data-golf-button="primary" type="button" disabled={pending || hole === round.pars.length} onClick={() => selectHole(hole + 1)}
                      className="min-h-11 justify-self-end rounded-xl bg-green-700 px-2 text-xs font-semibold text-white disabled:opacity-30 sm:px-3 sm:text-sm">ถัดไป →</button>
                  </div>
                  <div className="my-3 flex items-center justify-center gap-3">
                    <span className="sr-only">หลุม {hole} · พาร์ {par}</span>
                    <span aria-hidden="true" className="text-sm text-gray-500">PAR</span>
                    <span aria-hidden="true" className="rounded-xl bg-sky-100 px-4 py-2 text-2xl font-bold text-sky-700">{par}</span>
                  </div>
                  <div ref={holeButtons} className="grid grid-cols-6 gap-1.5 sm:grid-cols-9" aria-label="เลือกหลุม">
                    {round.pars.map((_,i) => (
                      <button data-golf-button="compact-choice" type="button" key={i} data-hole={i+1} onClick={() => selectHole(i+1)} disabled={pending} aria-pressed={hole===i+1}
                        aria-label={"หลุม " + (i+1)} aria-description={round.strokes?.[i] === 0 ? "เก็บลูก 0 แต้ม" : round.strokes?.[i] == null ? "ยังไม่บันทึกคะแนน" : "บันทึกแล้ว " + round.strokes[i] + " สโตรก"}
                        className={"min-h-11 rounded-lg border px-1 text-sm font-bold " +
                          (hole===i+1 ? "border-green-700 bg-green-700 text-white" : "border-transparent bg-green-50 text-green-800")}>
                        {i+1}<span aria-hidden="true" className="block text-[11px] font-normal">{round.strokes?.[i] === 0 ? "×" : round.strokes?.[i] ?? "–"}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {round.submitted_at && (
                  <div className="space-y-2 text-sm">
                    <p className="font-semibold">✓ ยืนยันส่งสกอร์แล้ว</p>
                    {round.can_manage_submission && <button data-golf-button="secondary" type="button" disabled={stale || pending} onClick={() => setSubmission(false)}
                      className="min-h-11 rounded-xl border border-green-200 bg-white px-3 font-semibold disabled:opacity-50">ยกเลิกส่งเพื่อแก้ไข</button>}
                  </div>
                )}
                {round.can_score ? (
                  <form className="space-y-3 rounded-2xl border border-green-100 bg-white p-3 sm:p-4" onSubmit={e => { e.preventDefault(); void save("next"); }}>
                    <div className="grid items-start gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <p className="font-bold text-green-950">คะแนนของฉัน</p>
                      <div className="flex items-center gap-2 sm:col-start-2 sm:row-span-2 sm:row-start-1">
                        <button data-golf-button="icon" type="button" aria-label="ลดสโตรก" onClick={() => stepScore(-1)} disabled={pending || stale || score == null || score <= 1}
                          className="h-11 w-11 rounded-xl bg-gray-100 text-xl font-bold text-gray-700 disabled:opacity-30">−</button>
                        <input aria-label="จำนวนสโตรก" type="number" inputMode="numeric" min={1} max={30} step={1} required value={input}
                          placeholder="–" disabled={pending || stale} onChange={e => setInput(e.target.value)}
                          className={`min-h-11 w-14 appearance-none rounded-xl border text-center text-xl font-bold focus-visible:ring-2 focus-visible:ring-green-600 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${appearance.color}`} />
                        <button data-golf-button="icon" type="button" aria-label="เพิ่มสโตรก" onClick={() => stepScore(1)} disabled={pending || stale || score === 30}
                          className="h-11 w-11 rounded-xl bg-gray-100 text-xl font-bold text-gray-700 disabled:opacity-30">+</button>
                      </div>
                      <p className="min-h-8 text-xs text-gray-600 sm:col-start-1 sm:row-start-2" aria-live="polite">{appearance.label}{score !== null && ` (${relativeToPar(score - par)})`}{stableford && score !== null && ` · ${Math.max(0,par+2-score)} แต้ม`}{inputChanged && " · ยังไม่ได้บันทึก"}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button data-golf-button="primary" type="submit" disabled={pending || stale} className="min-h-11 grow rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">{pending ? "กำลังบันทึก..." : "บันทึกแล้วไปต่อ"}</button>
                      <button data-golf-button="secondary" type="button" onClick={() => save("stay")} disabled={pending || stale}
                        className="min-h-11 rounded-xl border border-green-200 bg-white px-3 text-sm font-bold text-green-900 disabled:opacity-50">บันทึกหลุมนี้</button>
                      {stableford && <button data-golf-button="secondary" type="button" onClick={() => save("pickup")} disabled={pending || stale || pickedUp}
                        className="min-h-11 rounded-xl border border-gray-200 px-3 font-semibold text-gray-700 disabled:opacity-50">เก็บลูก · 0 แต้ม</button>}
                      {round.strokes[hole-1] != null && <button data-golf-button="text-danger" type="button" onClick={() => save("clear")} disabled={pending || stale}
                        className="min-h-11 px-2 text-sm font-semibold text-red-800 underline disabled:opacity-50">ลบสกอร์หลุมนี้</button>}
                    </div>
                  </form>
                ) : (
                  <p className="rounded-xl bg-green-50 p-3 text-sm">คะแนนของฉัน หลุม {hole}: {pickedUp ? "เก็บลูก · 0 แต้ม" : score ?? "–"}{score !== null && ` (${relativeToPar(score - par)})`}</p>
                )}
                <details className="rounded-2xl border border-green-100 bg-white">
                  <summary className="min-h-11 cursor-pointer rounded-2xl px-3 py-3 text-sm font-bold text-green-900 focus-visible:outline-2 focus-visible:outline-green-700">
                    ดูสกอร์การ์ดของฉัน · {filled.length}/{round.pars.length} หลุม
                  </summary>
                  <div className="px-2 pb-3 sm:px-3">
                    <p className="px-1 pb-2 text-xs text-gray-600">
                      {round.can_score ? "แสดงคะแนนที่บันทึกแล้ว แตะเลขหลุมเพื่อกลับไปแก้" : "แสดงคะแนนที่บันทึกแล้ว"}
                    </p>
                    <div className="space-y-3">
                      {splitScorecard(round.pars, round.strokes).map((segment, index, segments) => {
                        const showTotal = segments.length > 1 && index === segments.length - 1;
                        return (
                          <div key={segment.label} className="min-w-0 rounded-xl border border-gray-200"
                            role="region" aria-label={`สกอร์การ์ดของฉัน ${segment.label}`}>
                            <table className="w-full table-fixed border-collapse text-center text-[11px] tabular-nums sm:table-auto sm:text-xs" aria-label={`สกอร์การ์ด ${segment.label}`}>
                              <thead>
                                <tr className="bg-green-800 text-white">
                                  <th scope="col" className="w-[15%] rounded-tl-xl bg-green-800 px-1 py-2 text-left sm:w-auto sm:px-2">HOLE</th>
                                  {segment.holes.map(({ number }) => <th scope="col" key={number} className="px-0 py-2 sm:min-w-9 sm:px-1">{number}</th>)}
                                  <th scope="col" className="hidden bg-green-900 px-2 py-2 sm:table-cell">{segment.label}</th>
                                  {showTotal && <th scope="col" className="hidden bg-green-950 px-2 py-2 sm:table-cell">TOT</th>}
                                </tr>
                              </thead>
                              <tbody>
                                <tr className="bg-sky-50 text-sky-900">
                                  <th scope="row" className="bg-sky-50 px-1 py-1.5 text-left sm:px-2">PAR</th>
                                  {segment.holes.map(({ number, par }) => <td key={number} className="py-1.5">{par}</td>)}
                                  <td className="hidden bg-sky-100 px-2 font-bold sm:table-cell">{segment.fullPar}</td>
                                  {showTotal && <td className="hidden bg-sky-200 px-2 font-bold sm:table-cell">{round.pars?.reduce((sum, par) => sum + par, 0)}</td>}
                                </tr>
                                <tr className="bg-white">
                                  <th scope="row" className="whitespace-nowrap bg-white px-1 text-left text-green-950 sm:px-2">ฉัน</th>
                                  {segment.holes.map(({ number, par, score }) => {
                                    const badge = (
                                      <>
                                        <span className={`inline-flex h-5 w-4/5 max-w-6 items-center justify-center rounded border font-bold sm:h-6 sm:w-6 ${scoreAppearance(score, par).color}`}>{score === 0 ? "×" : score ?? "–"}</span>
                                        <span className="text-[10px] leading-none text-gray-600">{score == null ? "" : stableford ? Math.max(0,score === 0 ? 0 : par+2-score) + " แต้ม" : relativeToPar(score - par)}</span>
                                      </>
                                    );
                                    return (
                                      <td key={number} className="p-0 sm:p-0.5">
                                        {round.can_score ? (
                                          <button data-golf-button="score-cell" type="button" disabled={pending} onClick={() => jumpFromCard(number)}
                                            aria-label={`ไปจดสกอร์หลุม ${number} · ${score === 0 ? "เก็บลูก" : score == null ? "ยังไม่บันทึก" : score + " สโตรก " + relativeToPar(score - par)}`}
                                            className="inline-flex min-h-11 w-full flex-col items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-green-800 disabled:opacity-50">{badge}</button>
                                        ) : <span className="inline-flex min-h-11 flex-col items-center justify-center">{badge}</span>}
                                      </td>
                                    );
                                  })}
                                  <td className="hidden bg-gray-50 px-2 py-1 font-bold sm:table-cell">
                                    {stableford ? segment.subtotal.points + " แต้ม" : segment.subtotal.strokes || "–"}
                                    {!stableford && segment.subtotal.strokes > 0 && <span className="block whitespace-nowrap text-[10px]">({relativeToPar(segment.subtotal.strokes - segment.subtotal.par)})</span>}
                                  </td>
                                  {showTotal && (
                                    <td className="hidden bg-green-50 px-2 py-1 font-bold text-green-900 sm:table-cell">
                                      {stableford ? totals.points + " แต้ม" : totals.strokes || "–"}
                                      {!stableford && totals.strokes > 0 && <span className="block whitespace-nowrap text-[10px]">({relativeToPar(totals.strokes - totals.par)})</span>}
                                    </td>
                                  )}
                                </tr>
                              </tbody>
                            </table>
                            <div className="flex flex-wrap justify-between gap-1 rounded-b-xl border-t border-green-100 bg-green-50 px-2 py-2 text-xs font-bold text-green-950 sm:hidden">
                              <span>{segment.label}: {stableford ? segment.subtotal.points + " แต้ม" : <>{segment.subtotal.strokes || "–"}{segment.subtotal.strokes > 0 && ` (${relativeToPar(segment.subtotal.strokes - segment.subtotal.par)})`}</>}</span>
                              {showTotal && <span>TOT: {stableford ? totals.points + " แต้ม" : <>{totals.strokes || "–"}{totals.strokes > 0 && ` (${relativeToPar(totals.strokes - totals.par)})`}</>}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="px-1 pt-2 text-xs text-gray-600">{stableford ? (hasPickup ? "× คือเก็บลูก นับเป็น 0 แต้ม" : "แต้มรวมนับเฉพาะหลุมที่บันทึกแล้ว") : "คะแนนรวมและ +/− นับเฉพาะหลุมที่บันทึกแล้ว"}</p>
                  </div>
                </details>
                {round.can_manage_submission && !round.submitted_at && allFilled && (
                  <div className="space-y-2 border-t border-green-200 pt-3 text-sm">
                    <p>{inputChanged ? "บันทึกคะแนนที่แก้ก่อนยืนยันส่ง" : "กรอกครบแล้ว ตรวจสกอร์ก่อนยืนยันส่งให้ผู้จัด"}</p>
                    <button data-golf-button="primary" type="button" disabled={inputChanged || stale || pending} onClick={() => setSubmission(true)}
                      className="min-h-11 rounded-xl bg-green-800 px-3 font-bold text-white disabled:opacity-50">ยืนยันส่งสกอร์</button>
                  </div>
                )}
              </div>
            )}
            {round.can_close && <button data-golf-button="danger-soft" type="button" disabled={pending || stale} onClick={() => setRoundState(true)}
              className="min-h-11 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-800 disabled:opacity-50">ปิดการกรอกสกอร์</button>}
          </>
        )}
    </section>
  );
}
