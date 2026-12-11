"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type StrokeRound = {
  started: boolean; closed: boolean; can_start: boolean; can_close: boolean; can_score: boolean;
  pars: number[] | null; strokes: (number | null)[] | null;
  cards_total: number | null; cards_complete: number | null;
  submitted_at?: string | null; can_manage_submission?: boolean;
  cards_submitted?: number | null; cards_waiting_submission?: number | null;
};
const messages: Record<string, string> = {
  INVALID_STATE: "ตอนนี้เริ่มหรือปิดรอบไม่ได้ กรุณาอัปเดตสถานะ",
  PUBLISH_PAIRINGS_FIRST: "กรุณาประกาศก๊วนก่อนเริ่มการแข่งขัน",
  INVALID_LAYOUT: "ข้อมูลพาร์หรือจำนวนหลุมไม่ครบ",
  NO_PLAYERS: "ยังไม่มีคนเช็กอินและจัดก๊วน",
  NOT_AUTHORIZED: "บัญชีนี้ไม่มีสิทธิ์ทำรายการ",
  INVALID_STROKES: "กรอกจำนวนสโตรกเป็นเลข 1 ถึง 30",
  SCORE_CHANGED: "สกอร์หลุมนี้เปลี่ยนจากอีกเครื่องแล้ว กรุณาอัปเดตสกอร์ก่อนแก้",
  CARD_SUBMITTED: "ส่งสกอร์แล้ว หากต้องแก้ให้ยกเลิกส่งก่อน",
  CARD_INCOMPLETE: "กรอกสกอร์ให้ครบทุกหลุมก่อนส่ง",
  ROUND_CLOSED: "ผู้จัดปิดการกรอกสกอร์แล้ว กรุณาอัปเดตสถานะ",
};

export default function TournamentStrokeRound({ id, owner, onStatusChange }: {
  id: string; owner: boolean; onStatusChange: (status: "in_progress" | "completed") => void;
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
  const [showPendingCards, setShowPendingCards] = useState(false);
  const [pendingCardsPage, setPendingCardsPage] = useState(0);
  const [pendingCards, setPendingCards] = useState<{ total: number; names: string[] } | null>(null);
  const [pendingCardsError, setPendingCardsError] = useState(false);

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
        setInput(first < 0 && result?.strokes?.[0] != null ? String(result.strokes[0]) : "");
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
    if (!owner || !showPendingCards) return;
    let active = true;
    async function loadPending() {
      setPendingCards(null);
      setPendingCardsError(false);
      try {
        const { data, error } = await supabase.rpc("get_golf_tournament_stroke_pending_cards", {
          p_tournament_id: id, p_offset: pendingCardsPage * 25,
        });
        if (!active) return;
        if (error || !data) { setPendingCardsError(true); return; }
        setPendingCards(data as { total: number; names: string[] });
      } catch {
        if (active) setPendingCardsError(true);
      }
    }
    void loadPending();
    return () => { active = false; };
  }, [id, owner, showPendingCards, pendingCardsPage, revision, round?.cards_waiting_submission]);

  function reload() {
    setError(""); setNotice(""); setState("loading"); setPendingCardsPage(0); setRevision(n => n + 1);
  }

  function selectHole(n: number) {
    setHole(n);
    const value = round?.strokes?.[n - 1];
    setInput(value == null ? "" : String(value));
    setNotice("");
    if (!stale) setError("");
  }

  async function setRoundState(close: boolean) {
    if (!round || busy.current || !(close ? round.can_close : round.can_start)) return;
    const remaining = (round.cards_total ?? 0) - (round.cards_complete ?? 0);
    const unsubmitted = round.cards_waiting_submission ?? 0;
    const question = close
      ? (remaining > 0 ? "ยังมี " + remaining + " คนกรอกไม่ครบ " : "") +
        (unsubmitted > 0 ? "และ " + unsubmitted + " คนกรอกครบแต่ยังไม่ยืนยันส่ง " : "") +
        "ปิดการกรอกสกอร์และจบการแข่งขัน? หลังปิดผู้เล่นจะแก้คะแนนไม่ได้"
      : "เริ่มการแข่งขันและปิดรับสมัคร? ระบบจะเปิดสกอร์ให้คนที่เช็กอินและอยู่ในก๊วนที่ประกาศแล้วเท่านั้น";
    if (!window.confirm(question)) return;
    busy.current = true;
    setPending(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_stroke_round", { p_tournament_id: id, p_close: close });
      if (error || !data) {
        setError(messages[error?.message ?? ""] ?? "เปลี่ยนสถานะการแข่งขันไม่สำเร็จ");
        return;
      }
      const result = data as StrokeRound;
      setRound(result);
      onStatusChange(result.closed ? "completed" : "in_progress");
      setNotice(close ? "ปิดการกรอกสกอร์แล้ว" : "เริ่มการแข่งขันแล้ว ผู้เล่นเปิดหน้านี้เพื่อกรอกสกอร์ได้");
    } catch {
      setStale(true);
      setError("เชื่อมต่อไม่สำเร็จ กรุณาอัปเดตสถานะก่อนลองใหม่");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function save(action: "stay" | "next" | "clear") {
    const clear = action === "clear";
    if (!round?.can_score || !round.strokes || stale || busy.current) return;
    const expected = round.strokes[hole - 1] ?? null;
    const value = clear ? null : Number(input);
    if (!clear && (input === "" || !Number.isInteger(value) || value! < 1 || value! > 30)) {
      setError(messages.INVALID_STROKES); return;
    }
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
      const savedMessage = "บันทึกสกอร์หลุม " + hole + " แล้ว";
      if (action === "next" && result.strokes) {
        const nextAfterCurrent = result.strokes.findIndex((score, index) => index >= hole && score === null);
        const next = nextAfterCurrent >= 0 ? nextAfterCurrent : result.strokes.indexOf(null);
        if (next >= 0 && next !== hole - 1) {
          setHole(next + 1);
          setInput("");
          setNotice(savedMessage + " · ไปหลุม " + (next + 1));
          return;
        }
        if (next === -1) {
          setInput(value === null ? "" : String(value));
          setNotice(savedMessage + " · กรอกครบทุกหลุมแล้ว");
          return;
        }
      }
      setInput(value === null ? "" : String(value));
      setNotice(clear ? "ลบสกอร์หลุมนี้แล้ว" : savedMessage);
    } catch {
      setStale(true);
      setError("เชื่อมต่อไม่สำเร็จ กรุณาอัปเดตสกอร์ก่อนลองใหม่");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const filled = round?.strokes?.filter(n => n !== null) ?? [];
  const allFilled = Boolean(round?.pars?.length && filled.length === round.pars.length);
  const inputChanged = input !== String(round?.strokes?.[hole - 1] ?? "");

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
      setInput(String(result.strokes?.[hole - 1] ?? ""));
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
    <section aria-label="สกอร์การแข่งขัน" className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">สกอร์การแข่งขัน</h2>
        <button type="button" disabled={state === "loading" || pending} onClick={reload} className="min-h-11 text-sm font-semibold underline disabled:opacity-50">อัปเดตสกอร์</button>
      </div>
      {notice && <p role="status" className="text-sm font-semibold text-green-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {state === "loading" ? <p role="status" className="text-sm">กำลังโหลดสกอร์...</p>
        : state === "error" ? <p role="alert" className="text-sm text-red-800">โหลดสกอร์ไม่สำเร็จ ลองกดอัปเดตสกอร์</p>
        : !round?.started ? (
          <>
            <p className="text-sm">{owner ? "วันแข่ง หลังประกาศก๊วนแล้ว กดอัปเดตสกอร์เพื่อเริ่มรอบ" : "ยังไม่มีสกอร์การ์ดของคุณ กรุณารอผู้จัดเริ่มรอบ"}</p>
            {owner && round?.can_start && <button type="button" disabled={pending || stale} onClick={() => setRoundState(false)}
              className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">เริ่มการแข่งขัน</button>}
          </>
        ) : (
          <>
            {round.closed && <p className="text-sm font-semibold">ปิดการกรอกสกอร์แล้ว</p>}
            {owner && (
              <div className="space-y-2 text-sm">
                <p>กรอกครบ {round.cards_complete}/{round.cards_total} คน{round.cards_submitted != null ? " · ยืนยันส่งแล้ว " + round.cards_submitted + " คน" : ""}</p>
                {round.cards_waiting_submission != null && (
                  <>
                    <button type="button" onClick={() => { setPendingCardsPage(0); setShowPendingCards(v => !v); }}
                      aria-expanded={showPendingCards} className="min-h-11 font-semibold underline">
                      {showPendingCards ? "ซ่อนรายชื่อ" : "ดูคนที่กรอกครบแต่ยังไม่ส่ง (" + round.cards_waiting_submission + ")"}
                    </button>
                    {showPendingCards && (
                      <div className="rounded-xl border border-green-100 p-3">
                        {pendingCardsError ? <p role="alert">โหลดรายชื่อไม่สำเร็จ ลองกดอัปเดตสกอร์</p>
                          : !pendingCards ? <p role="status">กำลังโหลดรายชื่อ...</p>
                          : pendingCards.names.length ? <ul className="list-disc space-y-1 pl-5">{pendingCards.names.map((name,i) => <li key={i}>{name}</li>)}</ul>
                          : <p>ไม่มีรายชื่อในหน้านี้</p>}
                        {pendingCardsPage > 0 && <button type="button" onClick={() => setPendingCardsPage(v => v - 1)} className="mr-2 min-h-11 underline">ก่อนหน้า</button>}
                        {pendingCards && (pendingCardsPage+1)*25 < pendingCards.total && <button type="button" onClick={() => setPendingCardsPage(v => v + 1)} className="min-h-11 underline">ถัดไป</button>}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            {round.pars && round.strokes && (
              <div className="space-y-3 rounded-xl bg-green-50 p-3">
                <p className="text-sm font-bold">สกอร์ของฉัน · {filled.length}/{round.pars.length} หลุม · รวม {filled.reduce((sum,n) => sum + n, 0)} สโตรก</p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" aria-label="เลือกหลุม">
                  {round.pars.map((_,i) => (
                    <button type="button" key={i} onClick={() => selectHole(i+1)} disabled={pending} aria-pressed={hole===i+1}
                      aria-label={"หลุม " + (i+1)} className={"min-h-11 rounded-lg border px-1 text-xs " + (hole===i+1 ? "border-green-800 bg-green-100 font-bold" : "border-green-200 bg-white")}>
                      {i+1}<span className="block text-sm">{round.strokes?.[i] ?? "–"}</span>
                    </button>
                  ))}
                </div>
                <p className="text-sm font-bold">หลุม {hole} · พาร์ {round.pars[hole-1]}</p>
                {round.submitted_at && (
                  <div className="space-y-2 text-sm">
                    <p className="font-semibold">✓ ยืนยันส่งสกอร์แล้ว</p>
                    {round.can_manage_submission && <button type="button" disabled={stale || pending} onClick={() => setSubmission(false)}
                      className="min-h-11 rounded-xl border border-green-200 bg-white px-3 font-semibold disabled:opacity-50">ยกเลิกส่งเพื่อแก้ไข</button>}
                  </div>
                )}
                {round.can_score && (
                  <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void save("next"); }}>
                    <label className="space-y-1 text-sm">จำนวนสโตรก
                      <input aria-label="จำนวนสโตรก" type="number" inputMode="numeric" min={1} max={30} step={1} required value={input}
                        disabled={pending || stale} onChange={e => setInput(e.target.value)} className="block min-h-11 w-24 rounded-lg border border-green-200 bg-white px-2" />
                    </label>
                    <button type="submit" disabled={pending || stale} className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">{pending ? "กำลังบันทึก..." : "บันทึกแล้วไปต่อ"}</button>
                    <button type="button" onClick={() => save("stay")} disabled={pending || stale}
                      className="min-h-11 rounded-xl border border-green-200 bg-white px-3 text-sm font-bold text-green-900 disabled:opacity-50">บันทึกหลุมนี้</button>
                    {round.strokes[hole-1] != null && <button type="button" onClick={() => save("clear")} disabled={pending || stale}
                      className="min-h-11 px-2 text-sm font-semibold text-red-800 underline disabled:opacity-50">ลบสกอร์หลุมนี้</button>}
                  </form>
                )}
                {round.can_manage_submission && !round.submitted_at && allFilled && (
                  <div className="space-y-2 border-t border-green-200 pt-3 text-sm">
                    <p>{inputChanged ? "บันทึกคะแนนที่แก้ก่อนยืนยันส่ง" : "กรอกครบแล้ว ตรวจสกอร์ก่อนยืนยันส่งให้ผู้จัด"}</p>
                    <button type="button" disabled={inputChanged || stale || pending} onClick={() => setSubmission(true)}
                      className="min-h-11 rounded-xl bg-green-800 px-3 font-bold text-white disabled:opacity-50">ยืนยันส่งสกอร์</button>
                  </div>
                )}
              </div>
            )}
            {round.can_close && <button type="button" disabled={pending || stale} onClick={() => setRoundState(true)}
              className="min-h-11 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-800 disabled:opacity-50">ปิดการกรอกสกอร์</button>}
          </>
        )}
    </section>
  );
}
