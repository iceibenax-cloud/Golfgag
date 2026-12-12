"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type CardList = { published: boolean; player_count: number; holes: number; players: { review_key: string; name: string; played: number }[] };
type Card = {
  published: boolean; review_key: string; name: string; pars: number[]; scores: (number | null)[];
  history_count: number; history: { amendment_id: number; hole: number; previous_strokes: number | null; new_strokes: number | null; reason: string; changed_at: string }[];
};
const dateFormat = new Intl.DateTimeFormat("th-TH", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" });
const scoreText = (n: number | null) => n === null ? "ยังไม่มีสกอร์" : n === 0 ? "เก็บลูก" : String(n);

export default function TournamentScoreReview({ id, stableford = false, onAmend }: { id: string; stableford?: boolean; onAmend: () => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<CardList | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);
  const [hole, setHole] = useState(1);
  const [score, setScore] = useState("");
  const [reason, setReason] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    async function load() {
      setLoading(true); setError("");
      try {
        const { data, error } = await supabase.rpc("get_golf_tournament_stroke_review", {
          p_tournament_id: id, p_review_key: key, p_offset: key ? historyPage * 20 : page * 25,
        });
        if (!active) return;
        if (error || !data) {
          setCard(null); setList(null);
          setError(error?.code === "PGRST202" ? "ระบบตรวจสกอร์ยังไม่พร้อม" : "ไม่พบสกอร์การ์ดหรือรอบนี้ยังไม่ปิด");
          return;
        }
        if (key) setCard(data as Card);
        else setList(data as CardList);
        setStale(false);
      } catch {
        if (active) { setCard(null); setList(null); setError("โหลดสกอร์ไม่สำเร็จ กรุณาลองใหม่"); }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [id, open, key, page, historyPage, refresh]);

  function selectCard(k: string | null) {
    setCard(null); setKey(k); setHistoryPage(0); setHole(1); setScore(""); setReason(""); setNotice("");
  }

  async function amend(clear: boolean, pickup = false) {
    if (!card || card.published || stale || busy.current) return;
    const value = clear ? null : pickup ? 0 : Number(score);
    const why = reason.trim();
    const before = card.scores[hole - 1] ?? null;
    if (why.length < 3 || why.length > 200) { setError("ระบุเหตุผล 3–200 ตัวอักษร"); return; }
    if (!clear && !pickup && (!score || value === null || !Number.isInteger(value) || value < 1 || value > 30)) {
      setError("กรอกสกอร์เป็นเลข 1 ถึง 30"); return;
    }
    if (before === value) { setError("คะแนนไม่เปลี่ยน"); return; }
    if (!window.confirm("แก้สกอร์ " + card.name + " หลุม " + hole + " จาก " + scoreText(before) + " เป็น " + scoreText(value) + "?")) return;
    busy.current = true;
    setSaving(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("amend_golf_tournament_stroke", {
        p_tournament_id: id, p_review_key: card.review_key, p_hole: hole,
        p_expected: before, p_strokes: value, p_reason: why,
      });
      if (error || !data) {
        if (error && ["RESULTS_PUBLISHED", "SCORE_CHANGED"].includes(error.message)) setStale(true);
        setError(error?.message === "RESULTS_PUBLISHED" ? "ประกาศผลแล้ว ต้องซ่อนประกาศก่อนแก้คะแนน"
          : error?.message === "SCORE_CHANGED" ? "สกอร์เปลี่ยนจากอีกเครื่อง กรุณาโหลดข้อมูลใหม่"
          : "บันทึกการแก้สกอร์ไม่สำเร็จ กรุณาลองใหม่");
        return;
      }
      setCard(data as Card);
      setHistoryPage(0);
      setReason(""); setScore("");
      setNotice("แก้สกอร์และบันทึกประวัติแล้ว");
      onAmend();
    } catch {
      setStale(true);
      setError("เชื่อมต่อไม่สำเร็จ กรุณาโหลดข้อมูลเพื่อตรวจว่าบันทึกแล้วหรือยัง");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-label="ตรวจสกอร์" className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
      <button data-golf-button="secondary" type="button" onClick={() => setOpen(v => !v)} disabled={saving} aria-expanded={open}
        className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-bold">{open ? "ซ่อนตรวจสกอร์" : "ตรวจและแก้สกอร์"}</button>
      {open && (
        <>
          <div className="flex gap-3 text-sm">
            {key && <button data-golf-button="text" type="button" disabled={saving} onClick={() => selectCard(null)} className="min-h-11 font-semibold underline">กลับไปรายชื่อ</button>}
            <button data-golf-button="text" type="button" disabled={saving || loading} onClick={() => setRefresh(n => n + 1)} className="min-h-11 font-semibold underline">โหลดข้อมูลใหม่</button>
          </div>
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
          {notice && <p role="status" className="text-sm font-semibold text-green-800">{notice}</p>}
          {loading ? <p role="status" className="text-sm">กำลังโหลดสกอร์...</p> : !key && list ? (
            <>
              <p className="text-sm text-gray-700">เลือกผู้เล่นเพื่อตรวจสกอร์รายหลุมและดูประวัติ</p>
              <ul className="space-y-1">
                {list.players.map(p => <li key={p.review_key}>
                  <button data-golf-button="secondary" type="button" onClick={() => selectCard(p.review_key)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-green-100 px-3 text-left text-sm">
                    <span className="break-words font-semibold">{p.name}</span><span className="shrink-0">{p.played}/{list.holes} หลุม</span>
                  </button>
                </li>)}
              </ul>
              <div className="flex justify-between gap-2 text-sm">
                {page > 0 && <button data-golf-button="text" type="button" onClick={() => setPage(n => n - 1)} className="min-h-11 underline">ก่อนหน้า</button>}
                {(page+1)*25 < list.player_count && <button data-golf-button="text" type="button" onClick={() => setPage(n => n + 1)} className="ml-auto min-h-11 underline">ถัดไป</button>}
              </div>
            </>
          ) : card && (
            <>
              <h3 className="break-words font-bold">{card.name}</h3>
              {card.published && <p className="text-sm text-amber-900">ประกาศผลแล้ว ดูได้อย่างเดียว ถ้าต้องแก้ ให้ซ่อนประกาศผลก่อน</p>}
              <div className="grid grid-cols-4 gap-1 sm:grid-cols-6" aria-label="เลือกหลุมของผู้เล่น">
                {card.pars.map((_,i) => (
                  <button data-golf-button="compact-choice" type="button" key={i} disabled={saving} aria-label={"หลุม " + (i+1)} aria-pressed={hole===i+1}
                    onClick={() => { setHole(i+1); setScore(""); setReason(""); setNotice(""); }}
                    className={"min-h-11 rounded-lg border text-xs " + (hole===i+1 ? "border-green-800 bg-green-100 font-bold" : "border-green-200")}>
                    {i+1}<span className="block text-sm">{card.scores[i] === 0 ? "×" : card.scores[i] ?? "–"}</span>
                  </button>
                ))}
              </div>
              <p className="text-sm font-semibold">หลุม {hole} · พาร์ {card.pars[hole-1]} · สกอร์เดิม: {scoreText(card.scores[hole-1] ?? null)}</p>
              {!card.published && (
                <form className="space-y-2 rounded-2xl bg-green-50 p-3" onSubmit={e => { e.preventDefault(); void amend(false); }}>
                  <label className="block space-y-1 text-sm">สกอร์ใหม่
                    <input aria-label="สกอร์ใหม่" type="number" inputMode="numeric" required min={1} max={30}
                      value={score} onChange={e => setScore(e.target.value)} disabled={stale || saving}
                      className="block min-h-11 w-24 rounded-lg border border-green-200 bg-white px-2" />
                  </label>
                  <label className="block space-y-1 text-sm">เหตุผลที่แก้
                    <textarea aria-label="เหตุผลที่แก้" required minLength={3} maxLength={200} rows={2}
                      value={reason} onChange={e => setReason(e.target.value)} disabled={stale || saving}
                      className="block w-full rounded-lg border border-green-200 bg-white p-2" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button data-golf-button="primary" type="submit" disabled={stale || saving} className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">บันทึกการแก้สกอร์</button>
                    {stableford && <button data-golf-button="secondary" type="button" disabled={stale || saving} onClick={() => amend(false, true)}
                      className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-semibold">แก้เป็นเก็บลูก</button>}
                    {card.scores[hole-1] != null && <button data-golf-button="text-danger" type="button" disabled={stale || saving} onClick={() => amend(true)}
                      className="min-h-11 px-2 text-sm font-semibold text-red-800 underline">ลบสกอร์หลุมนี้</button>}
                  </div>
                </form>
              )}
              <h4 className="text-sm font-bold">ประวัติการแก้สกอร์</h4>
              {card.history.length ? <ul className="space-y-2">
                {card.history.map(row => <li key={row.amendment_id} className="border-b border-green-100 pb-2 text-sm">
                  <p className="font-semibold">หลุม {row.hole}: {scoreText(row.previous_strokes)} → {scoreText(row.new_strokes)}</p>
                  <p className="whitespace-pre-wrap break-words">{row.reason}</p>
                  <p className="text-xs text-gray-600">{dateFormat.format(new Date(row.changed_at))}</p>
                </li>)}
              </ul> : <p className="text-sm text-gray-600">ยังไม่มีการแก้สกอร์</p>}
              <div className="flex justify-between gap-2 text-sm">
                {historyPage > 0 && <button data-golf-button="text" type="button" disabled={saving} onClick={() => setHistoryPage(n => n - 1)} className="min-h-11 underline">ประวัติหน้าก่อน</button>}
                {(historyPage+1)*20 < card.history_count && <button data-golf-button="text" type="button" disabled={saving} onClick={() => setHistoryPage(n => n + 1)} className="ml-auto min-h-11 underline">ประวัติหน้าถัดไป</button>}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
