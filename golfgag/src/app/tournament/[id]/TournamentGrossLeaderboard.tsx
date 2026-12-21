"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { grossResultsCsv, grossResultsFilename, type GrossExport } from "./grossResultsCsv";

type Row = { place: number | null; gross: number | null; live_gross?: number | null; live_to_par?: number | null; points?: number | null; net?: number | null; system_36_allowance?: number | null; to_par?: number | null; nickname: string; holes_played: number; is_me: boolean };
type Leaderboard = {
  live?: boolean; peoria_holes?: number[] | null; published: boolean; final: boolean; can_publish: boolean; holes: number; total_par: number;
  total_players: number; complete_players: number; row_count: number; rows: Row[];
};
const PAGE_SIZE = 25;
const LIVE_REFRESH_MS = 15000;
const formatRelative = (n: number) => n === 0 ? "E" : n > 0 ? "+" + n : String(n);
const toPar = (gross: number, par: number) => gross === par ? "E" : gross > par ? "+" + (gross - par) : String(gross - par);

function grossSummaryText(report: GrossExport): string | null {
  if (!report.published) return null;
  const titles = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim();
  const isPoints = report.mode === "stableford";
  const isNet = report.mode === "net" || report.mode === "system_36" || report.mode === "double_peoria";
  const ranked = report.rows.filter(row => row.place !== null && (isPoints ? row.points != null
    : row.gross !== null && row.to_par !== null && (!isNet || row.net != null)));
  const top = ranked.filter(row => row.place! <= 10);
  if (!top.length) return null;
  return [
    "🏆 ผลการแข่งขัน " + (isPoints ? "Stableford" : report.mode === "double_peoria" ? "Double Peoria" : report.mode === "system_36" ? "System 36" : isNet ? "Net" : "Gross"),
    titles(report.name) || "Golfgag",
    `${report.holes} หลุม · อันดับ 1–10 (รวมอันดับร่วม)`,
    "",
    ...top.map(row => `${row.place}. ${titles(row.nickname) || "ผู้เล่น Golfgag"} · ${isPoints ? `${row.points} แต้ม` : `${isNet ? `Net ${row.net} · Gross ${row.gross}` : row.gross} (${formatRelative(row.to_par!)})`}`),
    ...(top.length < ranked.length ? ["", `ดูอันดับทั้งหมดใน Golfgag (${ranked.length} คน)`] : []),
  ].join("\n");
}

export default function TournamentGrossLeaderboard({ id, owner, refresh, net = false, system36 = false, peoria = false, stableford = false, liveRound = false }: { id: string; owner: boolean; refresh: number; net?: boolean; system36?: boolean; peoria?: boolean; stableford?: boolean; liveRound?: boolean }) {
  const [data, setData] = useState<Leaderboard | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "hidden" | "error">("loading");
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [working, setWorking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [download, setDownload] = useState<{ href: string; filename: string; refreshAt: number } | null>(null);
  const exportBusy = useRef(false);
  const [preparingShare, setPreparingShare] = useState(false);
  const [shareDraft, setShareDraft] = useState<{ text: string; refreshAt: number } | null>(null);
  const shareBusy = useRef(false);
  const shareBox = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc("get_golf_tournament_gross_leaderboard", {
          p_tournament_id: id, p_offset: page * PAGE_SIZE,
        });
        if (!active) return;
        if (error) {
          setData(null);
          setState(error.code === "PGRST202" ? "hidden" : "error");
          return;
        }
        const board = data as Leaderboard | null;
        setData(board);
        setState("ready");
      } catch {
        if (active) { setData(null); setState("error"); }
      }
    }
    void load();
    return () => { active = false; };
  }, [id, refresh, page, revision]);

  useEffect(() => {
    if (!liveRound || working || data?.final) return;
    const tick = () => {
      if (document.visibilityState === "visible" && !busy.current) setRevision(n => n + 1);
    };
    const timer = window.setInterval(tick, LIVE_REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [liveRound, working, data?.final]);

  useEffect(() => {
    return () => { if (download) URL.revokeObjectURL(download.href); };
  }, [download]);

  async function exportResults() {
    if (!owner || !data?.final || exportBusy.current) return;
    exportBusy.current = true;
    setExporting(true);
    setDownload(null);
    setError("");
    try {
      const { data, error } = await supabase.rpc("export_golf_tournament_gross_results", { p_tournament_id: id });
      if (error || !data) {
        setError(error?.message === "RESULTS_NOT_READY" ? "ต้องปิดรอบก่อนดาวน์โหลดผล" : "เตรียมไฟล์ไม่สำเร็จ กรุณาลองใหม่");
        return;
      }
      const report = data as GrossExport;
      const href = URL.createObjectURL(new Blob([grossResultsCsv(report)], { type: "text/csv;charset=utf-8" }));
      setDownload({ href, filename: grossResultsFilename(report), refreshAt: refresh });
    } catch {
      setError("เตรียมไฟล์ไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      exportBusy.current = false;
      setExporting(false);
    }
  }

  async function prepareShare() {
    if (!owner || !data?.final || !data.published || shareBusy.current || busy.current) return;
    shareBusy.current = true;
    setPreparingShare(true); setShareDraft(null); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("export_golf_tournament_gross_results", { p_tournament_id: id });
      if (error || !data) {
        setError("เตรียมข้อความไม่สำเร็จ ลองอัปเดตอันดับก่อน");
        return;
      }
      const report = data as GrossExport;
      const text = grossSummaryText(report);
      if (!text) {
        setError("ต้องประกาศผลก่อนจึงจะเตรียมข้อความได้ ลองอัปเดตอันดับ");
        return;
      }
      setShareDraft({ text, refreshAt: refresh });
    } catch {
      setError("เตรียมข้อความไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      shareBusy.current = false;
      setPreparingShare(false);
    }
  }

  async function copyShare() {
    if (!owner || !data?.final || !data.published || working || shareDraft?.refreshAt !== refresh) return;
    setError(""); setNotice("");
    try {
      await navigator.clipboard.writeText(shareDraft.text);
      setNotice("คัดลอกแล้ว เปิด LINE แล้ววางข้อความได้เลย");
    } catch {
      shareBox.current?.focus();
      shareBox.current?.select();
      setNotice("เลือกข้อความให้แล้ว กดคัดลอกจากเมนูของเครื่องได้เลย");
    }
  }

  function jump(n: number) {
    setError(""); setNotice(""); setState("loading"); setDownload(null); setShareDraft(null);
    if (page === n) setRevision(v => v + 1);
    else setPage(n);
  }

  async function toggleLive(on: boolean) {
    if (!owner || !liveRound || !data || data.final || busy.current) return;
    if (on && !window.confirm("ให้คนที่สมัครรายการนี้เห็นชื่อเล่นและคะแนนสะสมระหว่างแข่ง?")) return;
    busy.current = true;
    setWorking(true); setError(""); setNotice("");
    try {
      const { data: enabled, error } = await supabase.rpc("set_golf_tournament_live_leaderboard", {
        p_tournament_id: id, p_enabled: on,
      });
      if (error || enabled !== on) {
        setError("เปลี่ยนสถานะตารางอันดับสดไม่สำเร็จ ลองกดอัปเดตอันดับ");
        return;
      }
      setState("loading");
      setPage(0);
      setRevision(n => n + 1);
      setNotice(on ? "เปิดให้ผู้สมัครดูตารางอันดับสดแล้ว" : "ปิดตารางอันดับสดแล้ว");
    } catch {
      setError("เชื่อมต่อไม่สำเร็จ ลองกดอัปเดตอันดับ");
    } finally {
      busy.current = false; setWorking(false);
    }
  }

  async function publish(on: boolean) {
    if (!owner || !data || busy.current || shareBusy.current || (on ? !data.can_publish || data.published : !data.published)) return;
    const missing = data.total_players - data.complete_players;
    const message = on
      ? (missing > 0 ? "มี " + missing + " คนกรอกไม่ครบและจะไม่ถูกจัดอันดับ " : "") +
        "ประกาศอันดับด้วยชื่อเล่นให้ผู้เล่นในรอบนี้ดู?"
      : "ซ่อนอันดับจากผู้เล่น? สกอร์ที่บันทึกไว้จะไม่หาย";
    if (!window.confirm(message)) return;
    busy.current = true;
    setWorking(true); setError(""); setNotice(""); setDownload(null); setShareDraft(null);
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_gross_results_publication", {
        p_tournament_id: id, p_publish: on,
      });
      if (error || !data) {
        setError(error?.message === "RESULTS_NOT_READY"
          ? "ต้องปิดรอบและมีผู้เล่นกรอกครบอย่างน้อย 1 คนก่อนประกาศ"
          : "เปลี่ยนสถานะประกาศไม่สำเร็จ กรุณาอัปเดตอันดับแล้วลองใหม่");
        return;
      }
      setData(data as Leaderboard);
      setPage(0);
      setNotice(on ? "ประกาศอันดับให้ผู้เล่นในรอบนี้แล้ว" : "ซ่อนอันดับจากผู้เล่นแล้ว");
    } catch {
      setError("เชื่อมต่อไม่สำเร็จ กรุณาอัปเดตอันดับเพื่อตรวจสถานะ");
    } finally {
      busy.current = false; setWorking(false);
    }
  }

  if (state === "hidden" || (owner && state === "ready" && !data)) return null;
  const loading = state === "loading";
  const showSystem36Progress = system36 && data?.live && !data.final;
  const modeLabel = peoria ? "Double Peoria" : stableford ? "Stableford" : system36 ? "System 36" : net ? "Net" : "Gross";
  return (
    <section id="tournament-gross-ranking" tabIndex={-1} aria-label={"ตารางอันดับ " + modeLabel} className="scroll-mt-4 space-y-3 rounded-3xl bg-white p-5 shadow-sm focus-visible:outline-2 focus-visible:outline-green-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">{data?.live ? "Leaderboard สด · " + modeLabel : "ตารางอันดับ " + modeLabel}</h2>
        <button data-golf-button="text" type="button" disabled={loading || working} onClick={() => jump(0)}
          className="min-h-11 text-sm font-semibold underline disabled:opacity-50">อัปเดตอันดับ</button>
      </div>
      {notice && <p role="status" className="text-sm font-semibold text-green-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {loading ? <p role="status" className="text-sm">กำลังโหลดอันดับ...</p>
        : state === "error" ? <p role="alert" className="text-sm text-red-800">โหลดอันดับไม่สำเร็จ ลองกดอัปเดตอันดับ</p>
        : !data ? <p className="text-sm">{liveRound ? "ยังไม่เปิดตารางอันดับสด หรือรอบจบแล้วและยังไม่ได้ประกาศผล" : "ยังไม่พบผลที่ประกาศสำหรับบัญชีนี้"}</p>
        : (
          <>
            <p className="text-sm font-semibold">{data.final ? "ผลหลังปิดรอบ" : data.live ? "อันดับสด (ยังไม่ใช่ผลทางการ)" : "อันดับชั่วคราว"} · กรอกครบ {data.complete_players}/{data.total_players} คน</p>
            <p className="text-xs text-gray-600">{data.live && !net && !stableford
              ? "จัดอันดับตามคะแนนเทียบพาร์ของหลุมที่บันทึกแล้ว คะแนนเท่ากันได้อันดับร่วม"
              : `จัดอันดับเฉพาะผู้ที่กรอกครบ ${data.holes} หลุม คะแนนเท่ากันได้อันดับร่วม`}</p>
            {showSystem36Progress && <p className="text-xs text-gray-600">ผู้ที่ยังเล่นไม่ครบจะแสดง Gross และเทียบพาร์จากหลุมที่บันทึกแล้ว ยังไม่คิดแต้มต่อ, Net หรืออันดับ</p>}
            {stableford && <p className="text-xs text-gray-600">เรียงจากแต้มมากไปน้อย · เทียบพาร์ของแต่ละหลุม (Gross)</p>}
            {peoria && data.peoria_holes && <p className="text-xs text-gray-600">12 หลุมที่ใช้คิดแต้มต่อ: {data.peoria_holes.join(", ")}</p>}
            {net && <p className="text-xs text-gray-600">{peoria ? "แต้มต่อ = (สกอร์ 12 หลุม × 1.5 − พาร์สนาม) × 80% ปัดเป็นจำนวนเต็ม" : system36 ? "Net = Gross − แต้มต่อที่ระบบคำนวณจากสกอร์ครบ 18 หลุม" : "Net = จำนวนตีจริง (Gross) − แต้มต่อที่ผู้จัดบันทึกไว้"}</p>}
            {data.rows.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-72 text-left text-sm">
                  <thead className="bg-green-50">
                    <tr><th scope="col" className="px-2 py-2">อันดับ</th><th scope="col" className="px-2 py-2">ผู้เล่น</th><th scope="col" className="px-2 py-2">Gross</th>{(system36 || peoria) && <th scope="col" className="px-2 py-2">แต้มต่อ</th>}{net && <th scope="col" className="px-2 py-2">Net</th>}{stableford && <th scope="col" className="px-2 py-2">แต้ม</th>}<th scope="col" className="px-2 py-2">เทียบพาร์</th></tr>
                  </thead>
                  <tbody>{data.rows.map((row,i) => {
                    const progress = showSystem36Progress && row.place === null && row.live_gross != null && row.live_to_par != null;
                    const progressToPar = progress ? row.live_to_par : null;
                    const relative = progressToPar != null ? formatRelative(progressToPar)
                      : row.gross === null ? "–"
                      : net ? (row.to_par == null ? "–" : formatRelative(row.to_par))
                      : data.live ? formatRelative(row.to_par ?? 0) : toPar(row.gross,data.total_par);
                    return (
                      <tr key={page*PAGE_SIZE+i} className={"border-b border-green-100 " + (row.is_me ? "bg-green-50" : "")}>
                        <td className="px-2 py-2 font-bold">{row.place ?? "–"}</td>
                        <td className="break-words px-2 py-2">{row.nickname}{row.is_me ? " (คุณ)" : ""}
                          {((data.live && !net && !stableford) || row.place === null) && <span className="block text-xs text-gray-600">{row.holes_played}/{data.holes} หลุม</span>}
                        </td>
                        <td className="px-2 py-2">{progress ? row.live_gross : row.gross ?? "–"}</td>
                        {(system36 || peoria) && <td className="px-2 py-2">{row.system_36_allowance ?? "–"}</td>}
                        {net && <td className="px-2 py-2 font-semibold">{row.net ?? "–"}</td>}
                        {stableford && <td className="px-2 py-2 font-semibold">{row.points ?? "–"}</td>}
                        <td className="px-2 py-2">{relative}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            ) : <p className="text-sm">ยังไม่มีผู้เล่นที่จัดอันดับได้</p>}
            <div className="flex justify-between gap-2">
              {page > 0 && <button data-golf-button="text" type="button" disabled={working} onClick={() => jump(page-1)} className="min-h-11 text-sm font-semibold underline">ก่อนหน้า</button>}
              {(page+1)*PAGE_SIZE < data.row_count && <button data-golf-button="text" type="button" disabled={working} onClick={() => jump(page+1)} className="ml-auto min-h-11 text-sm font-semibold underline">ถัดไป</button>}
            </div>
            {owner && (
              <div className="space-y-2 border-t border-green-100 pt-3">
                <p className="text-xs text-gray-600">{data.published ? "ผู้เล่นในรอบนี้ดูผลได้แล้ว" : data.live ? "ผู้สมัครรายการนี้ดูอันดับสดได้" : "ตอนนี้เฉพาะผู้จัดที่เห็นอันดับ"}</p>
                {liveRound && !data.final && (
                  <button data-golf-button="secondary" type="button" disabled={working} onClick={() => toggleLive(!data.live)}
                    className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-bold disabled:opacity-50">
                    {data.live ? "ปิด Leaderboard สด" : "เปิด Leaderboard สด"}
                  </button>
                )}
                {data.final && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <button data-golf-button="secondary" type="button" disabled={working || exporting} onClick={exportResults}
                      className="min-h-11 rounded-xl border border-green-200 px-3 font-bold disabled:opacity-50">
                      {exporting ? "กำลังเตรียมไฟล์..." : download?.refreshAt === refresh ? "สร้างไฟล์ผลใหม่" : "เตรียมไฟล์สำหรับ Excel"}
                    </button>
                    {download?.refreshAt === refresh && <a data-golf-button="primary" href={download.href} download={download.filename}
                      className="inline-flex min-h-11 items-center rounded-xl bg-green-800 px-3 font-bold text-white">ดาวน์โหลด CSV</a>}
                  </div>
                )}
                {data.final && data.published && (
                  <div className="space-y-2">
                    <button data-golf-button="secondary" type="button" disabled={working || preparingShare} onClick={prepareShare}
                      className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-bold disabled:opacity-50">
                      {preparingShare ? "กำลังเตรียมข้อความ..." : "เตรียมสรุปส่ง LINE"}
                    </button>
                    {shareDraft?.refreshAt === refresh && (
                      <div className="space-y-2">
                        <textarea ref={shareBox} readOnly rows={7} aria-label="ข้อความสรุปผลสำหรับ LINE" value={shareDraft.text}
                          className="block w-full rounded-xl border border-green-200 p-2 text-sm" />
                        <button data-golf-button="primary" type="button" disabled={working} onClick={copyShare}
                          className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">คัดลอกข้อความ</button>
                      </div>
                    )}
                  </div>
                )}
                {data.published ? <button data-golf-button="secondary" type="button" disabled={working || preparingShare} onClick={() => publish(false)}
                  className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-bold disabled:opacity-50">ซ่อนประกาศผล</button>
                  : data.final && <button data-golf-button="primary" type="button" disabled={working || !data.can_publish} onClick={() => publish(true)}
                    className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">ประกาศผลให้ผู้เล่น</button>}
              </div>
            )}
          </>
        )}
    </section>
  );
}
