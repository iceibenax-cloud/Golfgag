"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Player = { check_in_key: string; display_name: string; flight_number: number | null };
type StartDetails = { flight_number: number; tee_time: string | null; start_hole: number | null };
type Pairings = { version: string; can_edit: boolean; players: Player[]; published_at?: string | null; start_details?: StartDetails[] };
const CAPACITY = 4;

export default function TournamentPairings({ id, refresh }: { id: string; refresh: number }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<Pairings | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);
  const [revision, setRevision] = useState(0);
  const [editStart, setEditStart] = useState<{ flight: number; time: string; hole: string } | null>(null);
  const pending = useRef(false);
  const [loadedAt, setLoadedAt] = useState(refresh);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const { data, error } = await supabase.rpc("get_golf_tournament_pairings", { p_tournament_id: id });
        if (error || !data) throw error ?? new Error("Missing pairings");
        if (!active) return;
        const result = data as Pairings;
        setLoadedAt(refresh);
        setSaved(result);
        setPlayers(result.players);
        setStale(false);
        setEditStart(null);
      } catch {
        if (!active) return;
        setSaved(null);
        setPlayers([]);
        setError("โหลดรายชื่อจัดก๊วนไม่สำเร็จ กรุณาลองใหม่");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
    // Refreshes originating in the parent are handled as stale drafts, not discarded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, open, revision]);

  const changed = saved !== null && players.some((p, i) => p.flight_number !== saved.players[i]?.flight_number);
  const reloadNeeded = stale || Boolean(saved && loadedAt !== refresh);
  const canEdit = Boolean(saved?.can_edit && !reloadNeeded && !loading && !saving);
  const publicationReady = saved?.published_at !== undefined;
  const isPublished = Boolean(saved?.published_at);
  const canPublish = canEdit && !changed && !editStart && players.length > 0 && players.every(p => p.flight_number !== null);
  const countByFlight = new Map<number, number>();
  for (const p of players) if (p.flight_number !== null) {
    countByFlight.set(p.flight_number, (countByFlight.get(p.flight_number) ?? 0) + 1);
  }
  const flights = [...countByFlight.keys()].sort((a, b) => a - b);
  const flightSet = new Set(flights);
  let nextFlight = 1;
  while (flightSet.has(nextFlight)) nextFlight++;

  function autoGroup() {
    if (!canEdit || !players.length) return;
    const n = Math.ceil(players.length / CAPACITY);
    setPlayers(players.map((p, i) => ({ ...p, flight_number: (i % n) + 1 })));
    setNotice("");
  }

  function move(key: string, value: string) {
    if (!canEdit) return;
    const target = value === "" ? null : Number(value);
    setPlayers((current) => {
      if (target !== null && (!Number.isInteger(target) || target < 1 || target > 9999 ||
        current.filter((p) => p.check_in_key !== key && p.flight_number === target).length >= CAPACITY)) return current;
      return current.map((p) => p.check_in_key === key ? { ...p, flight_number: target } : p);
    });
    setNotice("");
  }

  async function save() {
    if (!saved || !canEdit || !changed || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data, error } = await supabase.rpc("save_golf_tournament_pairings", {
        p_tournament_id: id,
        p_expected_version: saved.version,
        p_players: players.map(({ check_in_key, flight_number }) => ({ check_in_key, flight_number })),
      });
      if (error || !data) {
        if (error?.message === "PAIRINGS_CHANGED" || error?.message === "PAIRINGS_CLOSED") {
          setStale(true);
          setError(error.message === "PAIRINGS_CHANGED"
            ? "รายชื่อหรือก๊วนเปลี่ยนแล้ว โหลดใหม่ก่อนบันทึก"
            : "ตอนนี้ไม่สามารถแก้ก๊วนได้ กรุณาโหลดข้อมูลใหม่");
        } else {
          setError(error?.message === "FLIGHT_FULL" ? "หนึ่งก๊วนมีได้ไม่เกิน 4 คน" : "บันทึกก๊วนไม่สำเร็จ กรุณาลองใหม่");
        }
        return;
      }
      const result = data as Pairings;
      setSaved(result);
      setPlayers(result.players);
      setNotice(isPublished && !result.published_at
        ? "บันทึกก๊วนแล้ว ประกาศเดิมถูกซ่อน กรุณาประกาศใหม่"
        : "บันทึกก๊วนแล้ว");
    } catch {
      setError("เชื่อมต่อไม่สำเร็จ กรุณาโหลดก๊วนเพื่อตรวจว่าบันทึกแล้วหรือยัง");
      setStale(true);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  async function setPublication(publish: boolean) {
    if (!saved || !publicationReady || pending.current || reloadNeeded ||
      (publish ? !canPublish : !isPublished)) return;
    const question = publish
      ? "ประกาศก๊วน? ผู้เล่นจะเห็นก๊วนของตัวเองและชื่อเล่นเพื่อนร่วมก๊วน"
      : "ซ่อนประกาศก๊วนจากผู้เล่น? การจัดก๊วนที่บันทึกไว้จะไม่หาย";
    if (!window.confirm(question)) return;
    pending.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_pairings_publication", {
        p_tournament_id: id, p_expected_version: saved.version, p_publish: publish,
      });
      if (error || !data) {
        const errors: Record<string, string> = {
          PAIRINGS_INCOMPLETE: "จัดคนที่เช็กอินให้ครบทุกคนแล้วบันทึกก่อนประกาศ",
          PAIRINGS_CHANGED: "รายชื่อหรือก๊วนเปลี่ยนแล้ว กรุณาโหลดก๊วนใหม่",
          PAIRINGS_CLOSED: "ตอนนี้ไม่สามารถประกาศได้",
        };
        if (error?.message === "PAIRINGS_CHANGED") setStale(true);
        setError(errors[error?.message ?? ""] ?? "อัปเดตประกาศไม่สำเร็จ กรุณาลองใหม่");
        return;
      }
      const result = data as Pairings;
      // Unpublishing does not erase unsaved moves unless the saved roster actually changed.
      if (!changed || result.version !== saved.version) setPlayers(result.players);
      setSaved(result);
      setNotice(publish ? "ประกาศก๊วนแล้ว ผู้เล่นเปิดดูก๊วนตัวเองได้" : "ซ่อนประกาศแล้ว ก๊วนที่บันทึกไว้ยังอยู่");
    } catch {
      setStale(true);
      setError("เชื่อมต่อไม่สำเร็จ กรุณาโหลดก๊วนเพื่อตรวจสถานะประกาศ");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  async function saveStart() {
    if (!saved || !editStart || !canEdit || changed || pending.current) return;
    const hole = editStart.hole === "" ? null : Number(editStart.hole);
    if (hole !== null && (!Number.isInteger(hole) || hole < 1 || hole > 18)) {
      setError("กรอกหลุมเริ่มเป็นเลข 1 ถึง 18");
      return;
    }
    if (editStart.time && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(editStart.time)) {
      setError("กรอกเวลาออกรอบเป็นชั่วโมงและนาที");
      return;
    }
    pending.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_flight_start", {
        p_tournament_id: id, p_expected_version: saved.version, p_flight_number: editStart.flight,
        p_tee_time: editStart.time || null, p_start_hole: hole,
      });
      if (error || !data) {
        const messages: Record<string, string> = {
          PAIRINGS_CHANGED: "ข้อมูลก๊วนหรือเวลาออกรอบเปลี่ยนแล้ว กรุณาโหลดก๊วนใหม่",
          FLIGHT_NOT_FOUND: "ไม่พบก๊วนนี้แล้ว กรุณาโหลดก๊วนใหม่",
          PAIRINGS_CLOSED: "ตอนนี้แก้เวลาออกรอบไม่ได้",
          INVALID_FLIGHT_START: "กรอกเวลาและหลุมเริ่มให้ถูกต้อง",
        };
        if (error && ["PAIRINGS_CHANGED", "FLIGHT_NOT_FOUND", "PAIRINGS_CLOSED"].includes(error.message)) setStale(true);
        setError(messages[error?.message ?? ""] ?? "บันทึกเวลาออกรอบไม่สำเร็จ");
        return;
      }
      const result = data as Pairings;
      setSaved(result);
      setPlayers(result.players);
      setEditStart(null);
      setNotice(isPublished && !result.published_at
        ? "บันทึกเวลาออกรอบและหลุมเริ่มแล้ว กรุณาประกาศก๊วนใหม่"
        : "บันทึกเวลาออกรอบและหลุมเริ่มแล้ว");
    } catch {
      setStale(true);
      setError("เชื่อมต่อไม่สำเร็จ กรุณาโหลดก๊วนเพื่อตรวจว่าบันทึกแล้วหรือยัง");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  function reload() {
    if ((changed || editStart) && !window.confirm("โหลดใหม่และทิ้งการจัดก๊วนที่ยังไม่ได้บันทึก?")) return;
    setNotice("");
    setRevision((current) => current + 1);
  }

  return (
    <div className="space-y-3 border-t border-green-100 pt-4">
      <button data-golf-button="secondary" type="button" disabled={saving}
        onClick={() => {
          if (open && (changed || editStart) && !window.confirm("ปิดและทิ้งการจัดก๊วนที่ยังไม่ได้บันทึก?")) return;
          setNotice("");
          setOpen(!open);
        }}
        aria-expanded={open} className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-bold disabled:opacity-60">
        {open ? "ซ่อนจัดก๊วน" : "จัดก๊วน"}
      </button>
      {open && (
        <section aria-label="จัดก๊วน" className="space-y-3 rounded-2xl border border-green-100 bg-green-50 p-3">
          <h3 className="font-bold">จัดก๊วนจากคนที่เช็กอินแล้ว</h3>
          {loading ? <p role="status" className="text-sm">กำลังโหลดก๊วน...</p> : (
            <>
              {notice && <p role="status" className="text-sm font-semibold">{notice}</p>}
              {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
              {reloadNeeded && <p className="text-sm text-amber-900">โหลดก๊วนใหม่เพื่อใช้รายชื่อและสถานะล่าสุด</p>}
              {saved && !saved.can_edit && <p className="text-sm text-gray-700">แก้ก๊วนได้เฉพาะวันแข่งตามเวลาไทย ก่อนจบการแข่งขัน</p>}
              {saved && players.length === 0 && <p className="text-sm">ยังไม่มีคนเช็กอิน</p>}
              {players.length > 0 && (
                <>
                  <p className="text-sm">เช็กอิน {players.length} คน · {flights.length} ก๊วน · ยังไม่จัด {players.filter(p => p.flight_number === null).length} คน</p>
                  {canEdit && !editStart && <button data-golf-button="secondary" type="button" onClick={autoGroup} className="min-h-11 rounded-xl border border-green-200 bg-white px-3 text-sm font-bold">แบ่งก๊วนอัตโนมัติ (ไม่เกิน 4 คน)</button>}
                  {[...flights, null].map(flight => {
                    const members = players.filter(p => p.flight_number === flight);
                    if (!members.length) return null;
                    const details = saved?.start_details?.find(s => s.flight_number === flight);
                    return (
                      <div key={flight ?? "unassigned"} className="rounded-xl bg-white p-3">
                        <h4 className="mb-2 text-sm font-bold">{flight === null ? "ยังไม่จัด" : "ก๊วน " + flight} · {members.length} คน</h4>
                        {flight !== null && saved?.start_details !== undefined && (
                          <div className="mb-3 space-y-2 border-b border-green-100 pb-2 text-sm">
                            <p>{details?.tee_time ? details.tee_time + " น. (เวลาไทย)" : "ยังไม่กำหนดเวลา"} · {details?.start_hole ? "เริ่มหลุม " + details.start_hole : "ยังไม่กำหนดหลุมเริ่ม"}</p>
                            {editStart?.flight === flight ? (
                              <form className="space-y-2" onSubmit={e => { e.preventDefault(); void saveStart(); }}>
                                <div className="flex flex-wrap gap-2">
                                  <label className="space-y-1">เวลาออกรอบ (ไทย)
                                    <input type="time" aria-label="เวลาออกรอบ" step={60} value={editStart.time}
                                      disabled={saving} onChange={e => setEditStart({ ...editStart, time: e.target.value })}
                                      className="block min-h-11 rounded-lg border border-green-200 px-2" />
                                  </label>
                                  <label className="space-y-1">หลุมเริ่ม
                                    <input type="number" aria-label="หลุมเริ่ม" min={1} max={18} step={1} value={editStart.hole}
                                      disabled={saving} onChange={e => setEditStart({ ...editStart, hole: e.target.value })}
                                      className="block min-h-11 w-24 rounded-lg border border-green-200 px-2" />
                                  </label>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <button data-golf-button="primary" type="submit" disabled={!canEdit || changed} className="min-h-11 rounded-xl bg-green-800 px-3 font-bold text-white disabled:opacity-50">บันทึกเวลาและหลุม</button>
                                  <button data-golf-button="secondary" type="button" disabled={saving} onClick={() => { setEditStart(null); setError(""); }} className="min-h-11 rounded-xl border border-green-200 px-3 font-semibold">ยกเลิก</button>
                                </div>
                              </form>
                            ) : canEdit && !changed && !editStart && (
                              <button data-golf-button="text" type="button" className="min-h-11 px-1 font-semibold underline"
                                aria-label={"ตั้งเวลาและหลุมของก๊วน " + flight}
                                onClick={() => {
                                  setError("");
                                  setNotice("");
                                  setEditStart({ flight, time: details?.tee_time ?? "", hole: details?.start_hole?.toString() ?? "" });
                                }}>ตั้งเวลาและหลุม</button>
                            )}
                          </div>
                        )}
                        <ul className="space-y-2">
                          {members.map(p => (
                            <li key={p.check_in_key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                              <span className="min-w-0 break-words">{p.display_name}</span>
                              {saved?.can_edit && (
                                <select aria-label={"เลือกก๊วนของ " + p.display_name} disabled={!canEdit || editStart !== null}
                                  value={p.flight_number ?? ""} onChange={e => move(p.check_in_key, e.target.value)}
                                  className="min-h-11 rounded-lg border border-green-200 bg-white px-2">
                                  <option value="">ยังไม่จัด</option>
                                  {flights.map(f => <option key={f} value={f} disabled={p.flight_number !== f && (countByFlight.get(f) ?? 0) >= CAPACITY}>ก๊วน {f}</option>)}
                                  {nextFlight <= 9999 && <option value={nextFlight}>ก๊วนใหม่ ({nextFlight})</option>}
                                </select>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <button data-golf-button="secondary" type="button" disabled={saving} onClick={reload}
                  className="min-h-11 rounded-xl border border-green-200 bg-white px-3 text-sm font-bold disabled:opacity-60">โหลดก๊วนใหม่</button>
                {saved?.can_edit && <button data-golf-button="primary" type="button" disabled={!canEdit || !changed || editStart !== null} onClick={save}
                  className="min-h-11 rounded-xl bg-green-800 px-4 text-sm font-bold text-white disabled:opacity-50">
                  {saving ? "กำลังบันทึก..." : "บันทึกก๊วน"}
                </button>}
              </div>
              {saved && (publicationReady && !reloadNeeded ? (
                <div className="space-y-2 border-t border-green-200 pt-3">
                  <p className="text-sm font-bold">{isPublished ? "ประกาศก๊วนแล้ว" : "ยังไม่ประกาศก๊วน"}</p>
                  <p className="text-xs text-gray-700">ผู้เล่นเห็นเฉพาะก๊วนของตัวเองและชื่อเล่นเพื่อนร่วมก๊วน ไม่มีการส่งข้อความอัตโนมัติ ถ้าแก้รายชื่อเช็กอิน ก๊วน เวลาออกรอบ หรือหลุมเริ่ม ประกาศเดิมจะถูกซ่อน</p>
                  {isPublished ? (
                    <button data-golf-button="secondary" type="button" disabled={saving} onClick={() => setPublication(false)}
                      className="min-h-11 rounded-xl border border-green-200 bg-white px-3 text-sm font-bold disabled:opacity-50">ซ่อนประกาศก๊วน</button>
                  ) : saved.can_edit && (
                    <>
                      <button data-golf-button="primary" type="button" disabled={!canPublish} onClick={() => setPublication(true)}
                        className="min-h-11 rounded-xl bg-green-800 px-3 text-sm font-bold text-white disabled:opacity-50">ประกาศก๊วน</button>
                      {!saving && !canPublish && <p className="text-xs text-gray-700">{editStart ? "บันทึกเวลาและหลุมให้เสร็จก่อนประกาศ" : "จัดก๊วนให้คนที่เช็กอินครบแล้วกดบันทึกก่อนประกาศ"}</p>}
                    </>
                  )}
                </div>
              ) : <p className="text-xs text-gray-600">{publicationReady ? "โหลดก๊วนใหม่เพื่อดูสถานะประกาศ" : "เห็นเฉพาะผู้จัด ยังไม่ส่งก๊วนให้ผู้เล่น"}</p>)}
            </>
          )}
        </section>
      )}
    </div>
  );
}
