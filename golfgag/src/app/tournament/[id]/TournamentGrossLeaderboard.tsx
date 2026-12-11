"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { grossResultsCsv, grossResultsFilename, type GrossExport } from "./grossResultsCsv";

type Row = { place: number | null; gross: number | null; nickname: string; holes_played: number; is_me: boolean };
type Leaderboard = {
  published: boolean; final: boolean; can_publish: boolean; holes: number; total_par: number;
  total_players: number; complete_players: number; row_count: number; rows: Row[];
};
const PAGE_SIZE = 25;
const toPar = (gross: number, par: number) => gross === par ? "E" : gross > par ? "+" + (gross - par) : String(gross - par);

export default function TournamentGrossLeaderboard({ id, owner, refresh }: { id: string; owner: boolean; refresh: number }) {
  const [data, setData] = useState<Leaderboard | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "hidden" | "error">("loading");
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [working, setWorking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [download, setDownload] = useState<{ href: string; filename: string; refreshAt: number } | null>(null);
  const exportBusy = useRef(false);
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

  function jump(n: number) {
    setError(""); setNotice(""); setState("loading"); setDownload(null);
    if (page === n) setRevision(v => v + 1);
    else setPage(n);
  }

  async function publish(on: boolean) {
    if (!owner || !data || busy.current || (on ? !data.can_publish || data.published : !data.published)) return;
    const missing = data.total_players - data.complete_players;
    const message = on
      ? (missing > 0 ? "มี " + missing + " คนกรอกไม่ครบและจะไม่ถูกจัดอันดับ " : "") +
        "ประกาศอันดับด้วยชื่อเล่นให้ผู้เล่นในรอบนี้ดู?"
      : "ซ่อนอันดับจากผู้เล่น? สกอร์ที่บันทึกไว้จะไม่หาย";
    if (!window.confirm(message)) return;
    busy.current = true;
    setWorking(true); setError(""); setNotice(""); setDownload(null);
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
  return (
    <section aria-label="ตารางอันดับ Gross" className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">ตารางอันดับ Gross</h2>
        <button type="button" disabled={loading || working} onClick={() => jump(0)}
          className="min-h-11 text-sm font-semibold underline disabled:opacity-50">อัปเดตอันดับ</button>
      </div>
      {notice && <p role="status" className="text-sm font-semibold text-green-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {loading ? <p role="status" className="text-sm">กำลังโหลดอันดับ...</p>
        : state === "error" ? <p role="alert" className="text-sm text-red-800">โหลดอันดับไม่สำเร็จ ลองกดอัปเดตอันดับ</p>
        : !data ? <p className="text-sm">ยังไม่พบผลที่ประกาศสำหรับบัญชีนี้</p>
        : (
          <>
            <p className="text-sm font-semibold">{data.final ? "ผลหลังปิดรอบ" : "อันดับชั่วคราว"} · กรอกครบ {data.complete_players}/{data.total_players} คน</p>
            <p className="text-xs text-gray-600">จัดอันดับเฉพาะผู้ที่กรอกครบ {data.holes} หลุม คะแนนเท่ากันได้อันดับร่วม</p>
            {data.rows.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-72 text-left text-sm">
                  <thead className="bg-green-50">
                    <tr><th scope="col" className="px-2 py-2">อันดับ</th><th scope="col" className="px-2 py-2">ผู้เล่น</th><th scope="col" className="px-2 py-2">Gross</th><th scope="col" className="px-2 py-2">เทียบพาร์</th></tr>
                  </thead>
                  <tbody>{data.rows.map((row,i) => (
                    <tr key={page*PAGE_SIZE+i} className={"border-b border-green-100 " + (row.is_me ? "bg-green-50" : "")}>
                      <td className="px-2 py-2 font-bold">{row.place ?? "–"}</td>
                      <td className="break-words px-2 py-2">{row.nickname}{row.is_me ? " (คุณ)" : ""}
                        {row.place === null && <span className="block text-xs text-gray-600">{row.holes_played}/{data.holes} หลุม</span>}
                      </td>
                      <td className="px-2 py-2">{row.gross ?? "–"}</td>
                      <td className="px-2 py-2">{row.gross === null ? "–" : toPar(row.gross,data.total_par)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="text-sm">ยังไม่มีผู้เล่นที่จัดอันดับได้</p>}
            <div className="flex justify-between gap-2">
              {page > 0 && <button type="button" disabled={working} onClick={() => jump(page-1)} className="min-h-11 text-sm font-semibold underline">ก่อนหน้า</button>}
              {(page+1)*PAGE_SIZE < data.row_count && <button type="button" disabled={working} onClick={() => jump(page+1)} className="ml-auto min-h-11 text-sm font-semibold underline">ถัดไป</button>}
            </div>
            {owner && (
              <div className="space-y-2 border-t border-green-100 pt-3">
                <p className="text-xs text-gray-600">{data.published ? "ผู้เล่นในรอบนี้ดูผลได้แล้ว" : "ตอนนี้เฉพาะผู้จัดที่เห็นอันดับ"}</p>
                {data.final && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <button type="button" disabled={working || exporting} onClick={exportResults}
                      className="min-h-11 rounded-xl border border-green-200 px-3 font-bold disabled:opacity-50">
                      {exporting ? "กำลังเตรียมไฟล์..." : download?.refreshAt === refresh ? "สร้างไฟล์ผลใหม่" : "เตรียมไฟล์สำหรับ Excel"}
                    </button>
                    {download?.refreshAt === refresh && <a href={download.href} download={download.filename}
                      className="inline-flex min-h-11 items-center rounded-xl bg-green-800 px-3 font-bold text-white">ดาวน์โหลด CSV</a>}
                  </div>
                )}
                {data.published ? <button type="button" disabled={working} onClick={() => publish(false)}
                  className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-bold disabled:opacity-50">ซ่อนประกาศผล</button>
                  : data.final && <button type="button" disabled={working || !data.can_publish} onClick={() => publish(true)}
                    className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">ประกาศผลให้ผู้เล่น</button>}
              </div>
            )}
          </>
        )}
    </section>
  );
}
