"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Tournament = {
  id: string;
  tournament_name: string;
  tournament_date: string;
  tee_off_time: string;
  description: string | null;
  golf_course_id: string;
  competition_type: string;
  competition_format: string;
  scoring_method: string;
  max_players: number;
  entry_fee: number;
  registration_deadline: string | null;
  visibility: "public" | "private";
  status: string;
  created_by: string;
  updated_at: string | null;
};
type Layout = { play_order: number; layout_name: string; hole_count: number };

const detailColumns = "id,tournament_name,tournament_date,tee_off_time,description,golf_course_id,competition_type,competition_format,scoring_method,max_players,entry_fee,registration_deadline,visibility,status,created_by,updated_at";
const statusLabels: Record<string, string> = {
  draft: "ฉบับร่าง",
  registration_open: "เปิดรับสมัคร",
  registration_closed: "ปิดรับสมัคร",
  in_progress: "กำลังแข่งขัน",
  completed: "จบการแข่งขัน",
  cancelled: "ยกเลิก",
};
const dateFormat = new Intl.DateTimeFormat("th-TH", { dateStyle: "long", timeZone: "Asia/Bangkok" });
const deadlineFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok",
});
const label = (value: string) => value.replaceAll("_", " ");

export default function TournamentDetail({ id }: { id: string }) {
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [course, setCourse] = useState("");
  const [layouts, setLayouts] = useState<Layout[]>([]);
  const [owner, setOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [openError, setOpenError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [opening, setOpening] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const openingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError("");
      try {
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
          throw new Error("ไม่พบการแข่งขัน");
        }
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) throw new Error("กรุณาเข้าสู่ระบบเพื่อดูการแข่งขัน");

        const { data, error } = await supabase
          .from("golf_tournaments")
          .select(detailColumns)
          .eq("id", id)
          .or(`created_by.eq.${auth.user.id},and(visibility.eq.public,status.eq.registration_open)`)
          .maybeSingle();

        if (error) throw new Error("โหลดรายละเอียดการแข่งขันไม่สำเร็จ");
        if (!data) throw new Error("ไม่พบการแข่งขัน หรือบัญชีนี้ไม่มีสิทธิ์ดู");

        const event = data as Tournament;
        const [courseResult, layoutResult] = await Promise.all([
          supabase.from("golf_courses").select("course_name").eq("id", event.golf_course_id).maybeSingle(),
          supabase.from("golf_tournament_layouts").select("play_order,layout_name,hole_count")
            .eq("tournament_id", event.id).order("play_order"),
        ]);
        if (courseResult.error || layoutResult.error) throw new Error("โหลดข้อมูลสนามไม่สำเร็จ");
        if (!cancelled) {
          setTournament(event);
          setOwner(event.created_by === auth.user.id);
          setCourse(courseResult.data?.course_name ?? "");
          setLayouts(layoutResult.data ?? []);
        }
      } catch (error) {
        if (!cancelled) {
          setTournament(null);
          setOwner(false);
          setCourse("");
          setLayouts([]);
          setLoadError(error instanceof Error ? error.message : "โหลดการแข่งขันไม่สำเร็จ");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [id, refresh]);

  const isDraftOwner = owner && tournament?.status === "draft";
  const scheduleExpired = tournament && (
    new Date(`${tournament.tournament_date}T${tournament.tee_off_time}+07:00`).getTime() <= Date.now() ||
    (tournament.registration_deadline !== null && new Date(tournament.registration_deadline).getTime() <= Date.now())
  );

  async function openRegistration() {
    if (!tournament || !isDraftOwner || !confirm || !course || !layouts.length || scheduleExpired || openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    setOpenError("");
    setSuccess("");
    try {
      const { data, error } = await supabase.rpc("open_golf_tournament_registration", {
        p_tournament_id: tournament.id,
        p_expected_updated_at: tournament.updated_at,
      });
      if (error) {
        const errors: Record<string, string> = {
          NOT_AUTHORIZED: "บัญชีนี้ไม่มีสิทธิ์เปิดรับสมัคร",
          TOURNAMENT_CHANGED: "รายละเอียดเปลี่ยนแล้ว กรุณาโหลดใหม่และตรวจอีกครั้ง",
          NOT_DRAFT: "รายการนี้ไม่ใช่ฉบับร่างแล้ว กรุณาโหลดรายละเอียดล่าสุด",
          INVALID_SCHEDULE: "วันแข่งขันหรือวันปิดรับสมัครไม่ถูกต้องหรือผ่านไปแล้ว",
          INCOMPLETE_TOURNAMENT: "ข้อมูลสนาม คอร์ส จำนวนผู้เล่น หรือค่าสมัครยังไม่ครบ",
        };
        setOpenError(error.code === "PGRST202"
          ? "ระบบเปิดรับสมัครยังไม่ได้ติดตั้งในฐานข้อมูล"
          : errors[error.message] ?? "เปิดรับสมัครไม่สำเร็จ กรุณาลองใหม่");
        if (["TOURNAMENT_CHANGED", "NOT_DRAFT"].includes(error.message)) setConfirm(false);
        return;
      }
      if (data !== "registration_open") {
        setOpenError("ยังยืนยันสถานะไม่ได้ กรุณาโหลดรายละเอียดล่าสุด");
        return;
      }
      setTournament({ ...tournament, status: "registration_open" });
      setConfirm(false);
      setSuccess("เปลี่ยนสถานะเป็นเปิดรับสมัครแล้ว");
    } catch {
      setOpenError("เชื่อมต่อไม่สำเร็จ กรุณาโหลดรายละเอียดล่าสุดก่อนลองอีกครั้ง");
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  }

  function reload() {
    setConfirm(false);
    setOpenError("");
    setRefresh((current) => current + 1);
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-4">
        <Link href="/tournament" className="inline-flex rounded-xl bg-white px-4 py-2 text-sm font-bold shadow-sm">
          ← ทัวร์นาเมนต์
        </Link>

        {loading ? (
          <p role="status" className="rounded-2xl bg-white p-4">กำลังโหลดการแข่งขัน...</p>
        ) : !tournament ? (
          <section className="rounded-2xl bg-white p-4">
            <p role="alert" className="text-red-800">{loadError}</p>
            <button type="button" onClick={reload} className="mt-3 font-semibold underline">โหลดใหม่</button>
          </section>
        ) : (
          <>
            <header className="space-y-3 rounded-3xl bg-[#244b35] p-5 text-white">
              <span className="inline-flex rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-900">
                {statusLabels[tournament.status] ?? tournament.status}
              </span>
              <h1 className="break-words text-2xl font-bold">{tournament.tournament_name}</h1>
              <p className="text-sm text-green-100">{course || "ไม่พบชื่อสนาม"}</p>
              {layouts.length > 0 && (
                <p className="text-sm text-green-100">
                  {layouts.map((layout) => `${layout.layout_name} (${layout.hole_count} หลุม)`).join(" → ")}
                </p>
              )}
            </header>

            <section className="space-y-4 rounded-3xl bg-white p-5 shadow-sm">
              <h2 className="font-bold">รายละเอียดการแข่งขัน</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
                <div><dt className="text-gray-600">วันแข่งขัน</dt><dd>{dateFormat.format(new Date(`${tournament.tournament_date}T00:00:00+07:00`))}</dd></div>
                <div><dt className="text-gray-600">Tee Off (เวลาไทย)</dt><dd>{tournament.tee_off_time.slice(0, 5)} น.</dd></div>
                <div><dt className="text-gray-600">ค่าสมัคร</dt><dd>{tournament.entry_fee === 0 ? "ฟรี" : `${Number(tournament.entry_fee).toLocaleString("th-TH")} บาท`}</dd></div>
                <div><dt className="text-gray-600">จำนวนที่รับ</dt><dd>{tournament.max_players} คน</dd></div>
                <div><dt className="text-gray-600">รูปแบบ</dt><dd className="capitalize">{tournament.competition_type === "team" ? "ทีม" : "บุคคล"} · {label(tournament.competition_format)}</dd></div>
                <div><dt className="text-gray-600">ระบบคะแนน</dt><dd className="capitalize">{label(tournament.scoring_method)}</dd></div>
                <div><dt className="text-gray-600">ปิดรับสมัคร (เวลาไทย)</dt><dd>{tournament.registration_deadline ? deadlineFormat.format(new Date(tournament.registration_deadline)) : "ยังไม่กำหนด"}</dd></div>
                <div><dt className="text-gray-600">การมองเห็น</dt><dd>{tournament.visibility === "public" ? "สาธารณะ" : "ส่วนตัว"}</dd></div>
              </dl>
              {tournament.description && <p className="whitespace-pre-wrap break-words border-t border-green-100 pt-3 text-sm">{tournament.description}</p>}
            </section>

            {isDraftOwner && (
              <section className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
                <h2 className="font-bold">สำหรับผู้จัดการแข่งขัน</h2>
                <p className="text-sm text-gray-700">ตรวจสนาม วันแข่ง เวลา ค่าสมัคร และจำนวนที่รับก่อนเปิด เมื่อเปิดแล้วจะใช้ปุ่มแก้ไขหรือลบฉบับร่างไม่ได้</p>
                <p className="text-sm text-gray-700">ขั้นนี้เปลี่ยนสถานะงานเท่านั้น ผู้เล่นยังสมัครเองในแอปไม่ได้</p>
                {scheduleExpired && <p className="text-sm font-semibold text-red-800">วันแข่งหรือกำหนดปิดรับสมัครผ่านไปแล้ว กรุณาแก้วันเวลาก่อน</p>}
                {(!course || !layouts.length) && <p className="text-sm font-semibold text-red-800">กรุณาตรวจสนามและคอร์สในฉบับร่างก่อนเปิดรับสมัคร</p>}
                {confirm ? (
                  <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm font-semibold">{tournament.visibility === "public" ? "รายการนี้จะแสดงในหน้าการแข่งขันสาธารณะ" : "รายการนี้จะไม่แสดงในหน้าการแข่งขันสาธารณะ"}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" disabled={opening} onClick={() => setConfirm(false)} className="rounded-xl border border-green-200 bg-white p-3 text-sm font-bold">ยกเลิก</button>
                      <button type="button" disabled={opening} onClick={openRegistration} className="rounded-xl bg-green-800 p-3 text-sm font-bold text-white disabled:opacity-60">{opening ? "กำลังเปิด..." : "ยืนยันเปิดรับสมัคร"}</button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Link href={`/tournament/edit/${id}`} className="rounded-xl border border-green-200 p-3 text-center text-sm font-bold">แก้ไขฉบับร่าง</Link>
                    <button type="button" disabled={!course || !layouts.length || Boolean(scheduleExpired)} onClick={() => { setOpenError(""); setConfirm(true); }} className="rounded-xl bg-green-800 p-3 text-sm font-bold text-white disabled:opacity-50">เปิดรับสมัคร</button>
                  </div>
                )}
              </section>
            )}

            {tournament.status === "registration_open" && (
              <p className="rounded-2xl bg-green-100 p-4 text-sm">รายการเปิดรับสมัครแล้ว แต่ยังไม่สามารถสมัครผ่านแอปได้</p>
            )}
            {success && <p role="status" className="text-sm font-semibold text-green-800">{success}</p>}
            {openError && (
              <div role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-900">
                <p>{openError}</p>
                <button type="button" onClick={reload} disabled={opening} className="mt-2 font-semibold underline">โหลดรายละเอียดล่าสุด</button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
