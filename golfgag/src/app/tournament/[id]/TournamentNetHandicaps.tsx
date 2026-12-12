"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Player = { key: string; nickname: string; flight_number: number; playing_handicap: number | null };
type Roster = { players: Player[]; missing: number; total: number };
const SIZE = 25;

export default function TournamentNetHandicaps({ id, refresh }: { id: string; refresh: number }) {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setRoster(null); setDrafts({}); setLoading(true); setError("");
      try {
        const { data, error } = await supabase.rpc("get_golf_tournament_net_handicaps", {
          p_tournament_id: id, p_offset: page * SIZE,
        });
        if (!active) return;
        if (error || !data) { setError("โหลดแต้มต่อไม่สำเร็จ ลองอัปเดตรายชื่อ"); return; }
        const result = data as Roster;
        if (page > 0 && page * SIZE >= result.total) { setPage(0); return; }
        setRoster(result);
      } catch {
        if (active) setError("โหลดแต้มต่อไม่สำเร็จ ลองอัปเดตรายชื่อ");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [id, page, refresh, revision]);

  async function save(player: Player) {
    if (busy.current || loading) return;
    const raw = drafts[player.key] ?? "";
    const handicap = Number(raw);
    setError(""); setNotice("");
    if (!/^-?\d+$/.test(raw) || !Number.isInteger(handicap) || handicap < -54 || handicap > 108) {
      setError("กรอกแต้มต่อเป็นจำนวนเต็มตั้งแต่ -54 ถึง 108");
      return;
    }
    busy.current = true; setSaving(true);
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_net_handicap", {
        p_tournament_id: id, p_key: player.key, p_expected: player.playing_handicap, p_handicap: handicap,
      });
      if (error || data !== true) {
        setError(error?.message === "HANDICAPS_LOCKED" ? "เริ่มรอบแล้ว แก้แต้มต่อไม่ได้"
          : error?.message === "HANDICAP_CHANGED" ? "ข้อมูลเปลี่ยนแล้ว กรุณาอัปเดตรายชื่อก่อนแก้"
          : "บันทึกแต้มต่อไม่สำเร็จ ลองใหม่อีกครั้ง");
        return;
      }
      setRoster(v => v ? { ...v,
        missing: v.missing - (player.playing_handicap == null ? 1 : 0),
        players: v.players.map(p => p.key === player.key ? { ...p, playing_handicap: handicap } : p),
      } : v);
      setNotice("บันทึกแต้มต่อของ " + player.nickname + " แล้ว");
    } catch {
      setError("บันทึกแต้มต่อไม่สำเร็จ ลองอัปเดตรายชื่อก่อน");
    } finally {
      busy.current = false; setSaving(false);
    }
  }

  return (
    <section aria-label="แต้มต่อการแข่งขัน Net" className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">แต้มต่อการแข่งขัน Net</h2>
        <button data-golf-button="text" type="button" disabled={saving || loading} onClick={() => { setNotice(""); setRevision(n => n + 1); }}
          className="min-h-11 text-sm font-semibold underline disabled:opacity-50">อัปเดตรายชื่อแต้มต่อ</button>
      </div>
      <p className="text-xs text-gray-700">กรอกแต้มต่อที่ใช้จริงให้ทุกคนที่เช็กอินและจัดก๊วนแล้ว เลข 0 คือไม่หักแต้ม ถ้าเป็นแต้มต่อบวก +2 ให้กรอก -2 ระบบจะล็อกแต้มต่อเมื่อเริ่มรอบ</p>
      {notice && <p role="status" className="text-sm font-semibold text-green-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {loading ? <p role="status" className="text-sm">กำลังโหลดรายชื่อ...</p> : roster && (
        <>
          <p className="text-sm font-semibold">ยังไม่กรอกแต้มต่อ {roster.missing}/{roster.total} คน</p>
          {!roster.total ? <p className="text-sm">เช็กอินและจัดก๊วนก่อน แล้วกดอัปเดตรายชื่อแต้มต่อ</p> : (
            <ul className="divide-y divide-green-100">
              {roster.players.map(player => {
                const value = drafts[player.key] ?? String(player.playing_handicap ?? "");
                return (
                  <li key={player.key} className="py-2">
                    <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void save(player); }}>
                      <label htmlFor={"handicap-" + player.key} className="min-w-24 flex-1 break-words text-sm font-semibold">
                        {player.nickname}<span className="block text-xs font-normal text-gray-600">ก๊วน {player.flight_number}</span>
                      </label>
                      <input id={"handicap-" + player.key} type="number" min={-54} max={108} step={1} required value={value}
                        disabled={saving} onChange={e => setDrafts(v => ({ ...v, [player.key]: e.target.value }))}
                        className="min-h-11 w-20 rounded-lg border border-green-200 p-2 text-sm"/>
                      <button data-golf-button="primary" type="submit" disabled={saving || value === String(player.playing_handicap ?? "")}
                        className="min-h-11 rounded-lg bg-green-800 px-2 text-xs font-bold text-white disabled:opacity-50">บันทึกแต้มต่อ</button>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap gap-3">
            {page > 0 && <button data-golf-button="text" type="button" disabled={saving} onClick={() => setPage(v => v - 1)} className="min-h-11 text-sm underline">รายชื่อก่อนหน้า</button>}
            {(page + 1) * SIZE < roster.total && <button data-golf-button="text" type="button" disabled={saving} onClick={() => setPage(v => v + 1)} className="min-h-11 text-sm underline">รายชื่อถัดไป</button>}
          </div>
        </>
      )}
    </section>
  );
}
