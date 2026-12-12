"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import TournamentCustomResults from "./TournamentCustomResults";
import DeleteMistakenTournament from "./DeleteMistakenTournament";
import TournamentPairings from "./TournamentPairings";
import TournamentMatchPlay from "./TournamentMatchPlay";
import { supportsTournamentMatchPlay } from "../matchPlaySupport";
import TournamentMyFlight from "./TournamentMyFlight";
import TournamentNetHandicaps from "./TournamentNetHandicaps";
import TournamentStrokeRound from "./TournamentStrokeRound";
import { supportsTournamentScorecard, tournamentScorecardFormats } from "../strokeScorecardSupport";
import TournamentGrossLeaderboard from "./TournamentGrossLeaderboard";
import TournamentScoreReview from "./TournamentScoreReview";
import TournamentTeamScoring from "./TournamentTeamScoring";
import { supportsTeamScorecard } from "../teamScorecardSupport";

type Tournament = {
  id: string;
  tournament_name: string;
  tournament_date: string;
  tee_off_time: string;
  description: string | null;
  course_name: string | null;
  layouts: Layout[];
  competition_type: string;
  competition_format: string;
  scoring_method: string;
  max_players: number;
  entry_fee: number;
  registration_deadline: string | null;
  visibility: "public" | "private";
  status: string;
  updated_at: string | null;
  is_owner: boolean;
  registered: boolean;
  registered_count: number;
  registration_available: boolean;
  owner_invite_code: string | null;
};
type Layout = { play_order: number; layout_name: string; hole_count: number };

type Registrant = { display_name: string; registered_at: string; check_in_key?: string; checked_in_at?: string | null };
type CheckInCounts = { registered_count: number; checked_in_count: number };
type CheckInRoster = CheckInCounts & { can_check_in: boolean; registrants: Registrant[] };
const pageSize = 30;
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
const unavailableMessage = "ไม่พบการแข่งขัน หรือต้องใช้ลิงก์เชิญจากผู้จัด";
const label = (value: string) => value.replaceAll("_", " ");

export default function TournamentDetail({ id }: { id: string }) {
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [registrationInstalled, setRegistrationInstalled] = useState(false);
  const [signInHref, setSignInHref] = useState("");
  const [joinError, setJoinError] = useState("");
  const [joining, setJoining] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState("");
  const [withdrawNotice, setWithdrawNotice] = useState("");
  const [shareLink, setShareLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [rosterPage, setRosterPage] = useState(0);
  const [roster, setRoster] = useState<Registrant[]>([]);
  const [checkIn, setCheckIn] = useState<(CheckInCounts & { can_check_in: boolean }) | null>(null);
  const [pairingsRevision, setPairingsRevision] = useState(0);
  const [busyCheckIn, setBusyCheckIn] = useState<string | null>(null);
  const [checkInError, setCheckInError] = useState("");
  const [rosterState, setRosterState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [openError, setOpenError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [opening, setOpening] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const openingRef = useRef(false);
  const joiningRef = useRef(false);
  const withdrawingRef = useRef(false);
  const checkInRef = useRef(false);

  function inviteCode() {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("join");
    return token && /^[0-9a-f]{12}$/i.test(token) ? token.toUpperCase() : null;
  }

  useEffect(() => {
    function onHashChange() {
      setRefresh((current) => current + 1);
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError("");
      setSignInHref("");
      try {
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
          throw new Error("ไม่พบการแข่งขัน");
        }
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) {
          const code = inviteCode();
          const returnPath = `/tournament/${id}${code ? `#join=${code}` : ""}`;
          if (!cancelled) setSignInHref(`/login#return=${encodeURIComponent(returnPath)}`);
          throw new Error("กรุณาเข้าสู่ระบบเพื่อดูและสมัครการแข่งขัน");
        }

        const { data, error } = await supabase.rpc("get_golf_tournament_detail", {
          p_tournament_id: id,
          p_invite_code: inviteCode(),
        });
        if (error?.code === "PGRST202") {
          // Vercel previews can show details before their test DB receives the migration.
          const result = await supabase.from("golf_tournaments")
            .select(detailColumns).eq("id", id)
            .or(`created_by.eq.${auth.user.id},and(visibility.eq.public,status.eq.registration_open)`)
            .maybeSingle();
          if (result.error) throw new Error("โหลดรายละเอียดการแข่งขันไม่สำเร็จ");
          if (!result.data) throw new Error("ไม่พบการแข่งขัน หรือบัญชีนี้ไม่มีสิทธิ์ดู");
          const event = result.data;
          const [course, layouts] = await Promise.all([
            supabase.from("golf_courses").select("course_name").eq("id", event.golf_course_id).maybeSingle(),
            supabase.from("golf_tournament_layouts").select("play_order,layout_name,hole_count")
              .eq("tournament_id", id).order("play_order"),
          ]);
          if (course.error || layouts.error) throw new Error("โหลดข้อมูลสนามไม่สำเร็จ");
          if (!cancelled) {
            setRegistrationInstalled(false);
            setTournament({
              ...event,
              course_name: course.data?.course_name ?? null,
              layouts: layouts.data ?? [],
              is_owner: event.created_by === auth.user.id,
              registered: false,
              registered_count: 0,
              registration_available: false,
              owner_invite_code: null,
            });
          }
          return;
        }
        if (error) throw new Error("โหลดรายละเอียดการแข่งขันไม่สำเร็จ");
        if (!data) throw new Error(unavailableMessage);
        if (!cancelled) {
          setTournament(data as Tournament);
          setRegistrationInstalled(true);
        }
      } catch (error) {
        if (!cancelled) {
          setTournament(null);
          setRegistrationInstalled(false);
          setLoadError(error instanceof Error ? error.message : "โหลดการแข่งขันไม่สำเร็จ");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [id, refresh]);

  const owner = tournament?.is_owner ?? false;
  const course = tournament?.course_name ?? "";
  const layouts = tournament?.layouts ?? [];
  const rosterVisible = registrationInstalled && owner && tournament?.status !== "draft";
  const isDraftOwner = owner && tournament?.status === "draft";
  const net = tournament?.scoring_method === "net";
  const system36 = tournament?.scoring_method === "system_36";
  const peoria = tournament?.scoring_method === "double_peoria";
  const stableford = tournament?.scoring_method === "stableford";
  const scorecardSupported = tournament
    ? supportsTournamentScorecard(tournament.competition_type, tournament.competition_format, tournament.scoring_method)
    : false;
  const matchPlaySupported = tournament
    ? supportsTournamentMatchPlay(tournament.competition_type, tournament.competition_format, tournament.scoring_method)
    : false;
  const showMatchPlay = registrationInstalled && tournament?.id === id && (owner || tournament.registered)
    && matchPlaySupported && !["draft","cancelled"].includes(tournament.status);
  const teamScorecardSupported = tournament ? supportsTeamScorecard(tournament.competition_type, tournament.competition_format, tournament.scoring_method) : false;
  const otherPanel = !registrationInstalled || tournament?.id !== id || (!owner && !tournament.registered)
    ? null
    : showMatchPlay ? { id: "tournament-match-play", label: "ผลคู่แข่งขัน" }
    : teamScorecardSupported && !["draft","cancelled"].includes(tournament.status) ? { id: "tournament-team-scoring", label: "สกอร์ทีม" }
    : tournament.competition_format === "custom" && tournament.scoring_method === "custom" && tournament.status !== "cancelled"
      ? { id: "tournament-custom-results", label: "กติกาและผล Custom" } : null;
  const hasStrokePanels = registrationInstalled && tournament?.id === id && (owner || tournament.registered) && scorecardSupported;
  const showScorePanel = hasStrokePanels && tournament.status !== "draft" && tournament.status !== "cancelled";
  const showRankPanel = hasStrokePanels && ((!peoria && tournament.status === "in_progress") || tournament.status === "completed");

  function jumpToPanel(panelId: string) {
    const panel = document.getElementById(panelId);
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "start" });
  }
  const isFull = Boolean(tournament && tournament.registered_count >= tournament.max_players);

  useEffect(() => {
    if (!rosterVisible) return;
    let current = true;
    async function loadRoster() {
      setRosterState("loading");
      try {
        const args = { p_tournament_id: id, p_offset: rosterPage * pageSize };
        const result = await supabase.rpc("get_golf_tournament_check_in", args);
        if (!current) return;
        if (result.error?.code === "PGRST202") {
          // The older roster still works if the check-in migration is not installed yet.
          const legacy = await supabase.rpc("list_golf_tournament_registrants", args);
          if (!current) return;
          if (legacy.error) throw legacy.error;
          setCheckIn(null);
          setRoster((legacy.data ?? []) as Registrant[]);
        } else {
          if (result.error || !result.data) throw result.error ?? new Error("Missing roster");
          const { registrants, ...counts } = result.data as CheckInRoster;
          setCheckIn(counts);
          setRoster(registrants);
        }
        setRosterState("done");
      } catch {
        if (!current) return;
        setCheckIn(null);
        setRoster([]);
        setRosterState("error");
      }
    }
    void loadRoster();
    return () => { current = false; };
  }, [id, refresh, rosterPage, rosterVisible]);
  const scheduleExpired = tournament && (
    new Date(`${tournament.tournament_date}T${tournament.tee_off_time}+07:00`).getTime() <= Date.now() ||
    (tournament.registration_deadline !== null && new Date(tournament.registration_deadline).getTime() <= Date.now())
  );

  async function openRegistration() {
    if (!registrationInstalled || !tournament || !isDraftOwner || !confirm || !course || !layouts.length || scheduleExpired || openingRef.current) return;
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
      setConfirm(false);
      setSuccess("เปิดรับสมัครแล้ว");
      setRefresh((current) => current + 1);
    } catch {
      setOpenError("เชื่อมต่อไม่สำเร็จ กรุณาโหลดรายละเอียดล่าสุดก่อนลองอีกครั้ง");
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  }

  async function joinTournament() {
    if (!tournament || !registrationInstalled || !tournament.registration_available ||
        tournament.registered || isFull || joiningRef.current) return;
    joiningRef.current = true;
    setJoining(true);
    setJoinError("");
    setWithdrawNotice("");
    setWithdrawError("");
    setSuccess("");
    try {
      const { data, error } = await supabase.rpc("join_golf_tournament", {
        p_tournament_id: id, p_invite_code: inviteCode(),
      });
      if (error || !["registered", "already_registered"].includes(data)) {
        const messages: Record<string, string> = {
          TOURNAMENT_FULL: "ที่สมัครเต็มแล้ว",
          REGISTRATION_CLOSED: "ปิดรับสมัครแล้ว",
          TOURNAMENT_NOT_AVAILABLE: "สมัครไม่ได้ กรุณาตรวจลิงก์เชิญ",
          NOT_AUTHORIZED: "กรุณาเข้าสู่ระบบอีกครั้งก่อนสมัคร",
        };
        setJoinError(messages[error?.message ?? ""] ?? "สมัครไม่สำเร็จ กรุณาลองใหม่");
        setRefresh((current) => current + 1);
        return;
      }
      setTournament({ ...tournament, registered: true });
      setSuccess("สมัครเข้าร่วมแล้ว");
      setRefresh((current) => current + 1);
    } catch {
      setJoinError("เชื่อมต่อไม่สำเร็จ โหลดรายละเอียดอีกครั้งเพื่อตรวจสถานะการสมัคร");
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  }

  async function withdrawTournament() {
    if (!registrationInstalled || !tournament?.registered || !tournament.registration_available ||
        !confirmWithdraw || withdrawingRef.current) return;
    withdrawingRef.current = true;
    setWithdrawing(true);
    setWithdrawError("");
    setSuccess("");
    try {
      const { data, error } = await supabase.rpc("withdraw_golf_tournament", { p_tournament_id: id });
      if (error || !["withdrawn", "not_registered"].includes(data)) {
        const messages: Record<string, string> = {
          REGISTRATION_CLOSED: "ปิดรับสมัครแล้ว จึงถอนสมัครไม่ได้",
          NOT_AUTHORIZED: "กรุณาเข้าสู่ระบบอีกครั้งก่อนถอนสมัคร",
        };
        setWithdrawError(error?.code === "PGRST202"
          ? "ฐานข้อมูลนี้ยังไม่ได้ติดตั้งระบบถอนสมัคร"
          : messages[error?.message ?? ""] ?? "ถอนสมัครไม่สำเร็จ กรุณาลองใหม่");
        if (error?.message === "REGISTRATION_CLOSED") {
          setConfirmWithdraw(false);
          setRefresh((current) => current + 1);
        }
        return;
      }
      setConfirmWithdraw(false);
      setRosterPage(0);
      setWithdrawNotice(data === "withdrawn" ? "ถอนสมัครแล้ว คืนที่ว่างให้ผู้สมัครคนอื่นแล้ว" : "บัญชีนี้ไม่ได้อยู่ในรายชื่อผู้สมัครแล้ว");
      setRefresh((current) => current + 1);
    } catch {
      setWithdrawError("เชื่อมต่อไม่สำเร็จ กรุณาโหลดรายละเอียดใหม่เพื่อตรวจสถานะ");
    } finally {
      withdrawingRef.current = false;
      setWithdrawing(false);
    }
  }

  async function toggleCheckIn(entry: Registrant) {
    if (!rosterVisible || !checkIn?.can_check_in || !entry.check_in_key || checkInRef.current) return;
    const key = entry.check_in_key;
    checkInRef.current = true;
    setBusyCheckIn(key);
    setCheckInError("");
    try {
      const { data, error } = await supabase.rpc("set_golf_tournament_check_in", {
        p_tournament_id: id, p_check_in_key: key, p_checked_in: !entry.checked_in_at,
      });
      if (error || !data) {
        const messages: Record<string, string> = {
          CHECK_IN_CLOSED: "ตอนนี้ไม่สามารถเช็กอินได้ กรุณาอัปเดตรายชื่อ",
          REGISTRANT_NOT_FOUND: "ไม่พบผู้สมัครคนนี้แล้ว กรุณาอัปเดตรายชื่อ",
          NOT_AUTHORIZED: "บัญชีนี้ไม่มีสิทธิ์จัดการเช็กอิน",
        };
        if (error?.message === "CHECK_IN_CLOSED") {
          setCheckIn((current) => current ? { ...current, can_check_in: false } : null);
        }
        setCheckInError(messages[error?.message ?? ""] ?? "บันทึกเช็กอินไม่สำเร็จ กรุณาอัปเดตรายชื่อแล้วลองใหม่");
        return;
      }
      const result = data as CheckInCounts & { checked_in_at: string | null };
      setPairingsRevision((current) => current + 1);
      setRoster((current) => current.map((row) => row.check_in_key === key
        ? { ...row, checked_in_at: result.checked_in_at } : row));
      setCheckIn((current) => current ? {
        ...current, checked_in_count: result.checked_in_count, registered_count: result.registered_count,
      } : null);
    } catch {
      setCheckInError("เชื่อมต่อไม่สำเร็จ กรุณาอัปเดตรายชื่อเพื่อตรวจสถานะ");
    } finally {
      checkInRef.current = false;
      setBusyCheckIn(null);
    }
  }

  async function copyInvitation() {
    if (!tournament || !owner || !tournament.registration_available) return;
    const code = tournament.owner_invite_code;
    if (tournament.visibility === "private" && !code) return;
    const link = `${window.location.origin}/tournament/${id}${code ? `#join=${code}` : ""}`;
    setShareLink(link);
    setCopied(false);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // The link stays visible and can be selected if clipboard access is denied.
    }
  }

  function reload() {
    if (withdrawingRef.current || checkInRef.current) return;
    setCheckInError("");
    setRosterPage(0);
    setConfirm(false);
    setConfirmWithdraw(false);
    setOpenError("");
    setJoinError("");
    setWithdrawError("");
    setRefresh((current) => current + 1);
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-4">
        <Link data-golf-button="secondary" href="/tournament" className="inline-flex rounded-xl bg-white px-4 py-2 text-sm font-bold shadow-sm">
          ← ทัวร์นาเมนต์
        </Link>

        {withdrawNotice && <p role="status" className="rounded-2xl bg-green-100 p-4 text-sm font-bold">{withdrawNotice}</p>}
        {loading ? (
          <p role="status" className="rounded-2xl bg-white p-4">กำลังโหลดการแข่งขัน...</p>
        ) : !tournament ? (
          <section className="rounded-2xl bg-white p-4">
            {withdrawNotice && loadError === unavailableMessage ? (
              <p className="text-gray-700">ถ้าต้องการดูรายการส่วนตัวอีกครั้ง ให้เปิดจากลิงก์เชิญเดิม</p>
            ) : <p role="alert" className="text-red-800">{loadError}</p>}
            {signInHref ? (
              <a className="mt-3 inline-block font-semibold underline" href={signInHref}>เข้าสู่ระบบ</a>
            ) : (
              <button data-golf-button="text" type="button" onClick={reload} className="mt-3 font-semibold underline">โหลดใหม่</button>
            )}
          </section>
        ) : (
          <>
            <header className="space-y-3 rounded-3xl bg-[#244b35] p-5 text-white">
              <span className="inline-flex rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-900">
                {registrationInstalled && tournament.status === "registration_open" && !tournament.registration_available
                  ? "ปิดรับสมัคร" : statusLabels[tournament.status] ?? tournament.status}
              </span>
              <h1 className="break-words text-2xl font-bold">{tournament.tournament_name}</h1>
              <p className="text-sm text-green-100">{course || "ไม่พบชื่อสนาม"}</p>
              {layouts.length > 0 && (
                <p className="text-sm text-green-100">
                  {layouts.map((layout) => `${layout.layout_name} (${layout.hole_count} หลุม)`).join(" → ")}
                </p>
              )}
              {otherPanel && (
                <nav aria-label="ทางลัดผลการแข่งขัน">
                  <button data-golf-button="secondary" type="button" onClick={() => jumpToPanel(otherPanel.id)}
                    className="min-h-11 rounded-xl bg-white px-3 text-sm font-bold text-green-950 focus-visible:ring-2 focus-visible:ring-sky-300">
                    {otherPanel.label}
                  </button>
                </nav>
              )}
              {showScorePanel && (
                <nav aria-label="ทางลัดรายการแข่งขัน" className="flex flex-wrap gap-2 pt-1">
                  <button data-golf-button="secondary" type="button" onClick={() => jumpToPanel("tournament-score-entry")}
                    className="min-h-11 flex-1 rounded-xl bg-white px-3 text-sm font-bold text-green-950 focus-visible:ring-2 focus-visible:ring-sky-300">
                    {tournament.status === "in_progress" ? "จดสกอร์" : "สกอร์การแข่งขัน"}
                  </button>
                  {showRankPanel && (
                    <button data-golf-button="inverse" type="button" onClick={() => jumpToPanel("tournament-gross-ranking")}
                      className="min-h-11 flex-1 rounded-xl border border-green-200 px-3 text-sm font-bold text-white focus-visible:ring-2 focus-visible:ring-sky-300">
                      ดูอันดับ
                    </button>
                  )}
                </nav>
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
              {!scorecardSupported && !matchPlaySupported && !teamScorecardSupported && tournament.competition_format !== "custom" && (
                <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <p className="font-semibold">รูปแบบนี้ไม่มีสกอร์การ์ดหรือตารางอันดับในแอป</p>
                  {isDraftOwner && <p>{tournamentScorecardFormats}</p>}
                </div>
              )}
              {tournament.description && <p className="whitespace-pre-wrap break-words border-t border-green-100 pt-3 text-sm">{tournament.description}</p>}
            </section>

            {isDraftOwner && (
              <section className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
                <h2 className="font-bold">สำหรับผู้จัดการแข่งขัน</h2>
                <p className="text-sm text-gray-700">ตรวจสนาม วันแข่ง เวลา ค่าสมัคร และจำนวนที่รับก่อนเปิด เมื่อเปิดแล้วจะแก้ไขข้อมูลหลักไม่ได้</p>
                {!registrationInstalled && <p className="text-sm font-semibold text-amber-800">ฐานข้อมูลนี้ยังไม่ได้ติดตั้งระบบรับสมัคร</p>}
                {scheduleExpired && <p className="text-sm font-semibold text-red-800">วันแข่งหรือกำหนดปิดรับสมัครผ่านไปแล้ว กรุณาแก้วันเวลาก่อน</p>}
                {(!course || !layouts.length) && <p className="text-sm font-semibold text-red-800">กรุณาตรวจสนามและคอร์สในฉบับร่างก่อนเปิดรับสมัคร</p>}
                {confirm ? (
                  <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm font-semibold">{tournament.visibility === "public" ? "รายการนี้จะแสดงในหน้าการแข่งขันสาธารณะ" : "รายการนี้จะไม่แสดงในหน้าการแข่งขันสาธารณะ"}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button data-golf-button="secondary" type="button" disabled={opening} onClick={() => setConfirm(false)} className="rounded-xl border border-green-200 bg-white p-3 text-sm font-bold">ยกเลิก</button>
                      <button data-golf-button="primary" type="button" disabled={opening} onClick={openRegistration} className="rounded-xl bg-green-800 p-3 text-sm font-bold text-white disabled:opacity-60">{opening ? "กำลังเปิด..." : "ยืนยันเปิดรับสมัคร"}</button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Link data-golf-button="secondary" href={`/tournament/edit/${id}`} className="rounded-xl border border-green-200 p-3 text-center text-sm font-bold">แก้ไขฉบับร่าง</Link>
                    <button data-golf-button="primary" type="button" disabled={!registrationInstalled || !course || !layouts.length || Boolean(scheduleExpired)} onClick={() => { setOpenError(""); setConfirm(true); }} className="rounded-xl bg-green-800 p-3 text-sm font-bold text-white disabled:opacity-50">เปิดรับสมัคร</button>
                  </div>
                )}
              </section>
            )}

            {registrationInstalled && tournament.status !== "draft" && (
              <section aria-label="สมัครการแข่งขัน" className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-bold">สมัครการแข่งขัน</h2>
                  <p className="text-sm text-gray-700">
                    สมัครแล้ว {tournament.registered_count}/{tournament.max_players} คน · เหลือ {Math.max(0, tournament.max_players - tournament.registered_count)} ที่
                  </p>
                </div>
                {tournament.registered ? (
                  <>
                    <p className="rounded-2xl bg-green-100 p-3 text-sm font-bold">✓ คุณสมัครแล้ว</p>
                    {tournament.registration_available && (confirmWithdraw ? (
                      <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-3">
                        <p className="text-sm font-semibold">ที่ว่างจะเปิดให้คนอื่นสมัครทันที หากเปลี่ยนใจ จะสมัครใหม่ได้เมื่อยังเปิดรับและมีที่ว่าง</p>
                        <div className="grid grid-cols-2 gap-2">
                          <button data-golf-button="secondary" type="button" disabled={withdrawing} onClick={() => { setConfirmWithdraw(false); setWithdrawError(""); }}
                            className="rounded-xl border border-green-200 bg-white p-3 text-sm font-bold">เก็บที่ไว้</button>
                          <button data-golf-button="danger" type="button" disabled={withdrawing} onClick={withdrawTournament}
                            className="rounded-xl bg-red-800 p-3 text-sm font-bold text-white disabled:opacity-60">
                            {withdrawing ? "กำลังถอน..." : "ยืนยันถอนสมัคร"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button data-golf-button="danger-soft" type="button" onClick={() => { setWithdrawError(""); setConfirmWithdraw(true); }}
                        className="w-full rounded-xl border border-red-300 px-3 py-2 text-sm font-bold text-red-800">ถอนสมัคร</button>
                    ))}
                  </>
                ) : !tournament.registration_available ? (
                  <p className="text-sm text-gray-700">รายการนี้ไม่เปิดรับสมัครแล้ว</p>
                ) : isFull ? (
                  <p className="text-sm font-bold text-amber-800">ที่สมัครเต็มแล้ว</p>
                ) : (
                  <>
                    <button data-golf-button="primary" type="button" disabled={joining} onClick={joinTournament}
                      className="w-full rounded-xl bg-green-800 p-3 text-sm font-bold text-white disabled:opacity-60">
                      {joining ? "กำลังสมัคร..." : "สมัครเข้าร่วม"}
                    </button>
                    <p className="text-xs text-gray-600">สมัคร 1 คนต่อบัญชี ปุ่มนี้ไม่เรียกเก็บเงิน</p>
                  </>
                )}
                {withdrawError && <p role="alert" className="text-sm text-red-800">{withdrawError}</p>}
                {joinError && <p role="alert" className="text-sm text-red-800">{joinError}</p>}
                {owner && tournament.registration_available && (tournament.visibility === "public" || tournament.owner_invite_code) && (
                  <div className="space-y-2 border-t border-green-100 pt-3">
                    <button data-golf-button="secondary" type="button" onClick={copyInvitation}
                      className="rounded-xl border border-green-200 px-3 py-2 text-sm font-bold text-green-800">
                      {copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์สมัคร"}
                    </button>
                    {tournament.visibility === "private" && <p className="text-xs text-gray-600">ส่งให้เฉพาะคนที่ต้องการเชิญ ผู้มีลิงก์และบัญชี Golfgag สามารถสมัครได้</p>}
                    {shareLink && <input aria-label="ลิงก์สมัคร" readOnly value={shareLink} onFocus={(e) => e.currentTarget.select()}
                      className="w-full rounded-lg border border-green-200 p-2 text-xs" />}
                  </div>
                )}
              </section>
            )}

            {rosterVisible && (
              <section aria-label="รายชื่อผู้สมัครสำหรับผู้จัด" className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-bold">รายชื่อผู้สมัคร</h2>
                  <button data-golf-button="text" type="button" disabled={busyCheckIn !== null} onClick={reload} className="text-sm font-semibold underline disabled:opacity-60">อัปเดตรายชื่อ</button>
                </div>
                {checkIn && (
                  <div className="rounded-xl bg-green-50 p-3">
                    <p aria-live="polite" className="text-sm font-bold">เช็กอินแล้ว {checkIn.checked_in_count}/{checkIn.registered_count} คน</p>
                    {!checkIn.can_check_in && <p className="mt-1 text-xs text-gray-700">แก้สถานะเช็กอินได้เฉพาะวันแข่งตามเวลาไทย ก่อนจบการแข่งขัน</p>}
                  </div>
                )}
                {checkInError && <p role="alert" className="text-sm text-red-800">{checkInError}</p>}
                {rosterState === "loading" || rosterState === "idle" ? (
                  <p role="status" className="text-sm text-gray-700">กำลังโหลดรายชื่อ...</p>
                ) : rosterState === "error" ? (
                  <p role="alert" className="text-sm text-red-800">โหลดรายชื่อไม่สำเร็จ ลองกดอัปเดตรายชื่อ</p>
                ) : roster.length === 0 ? (
                  <p className="text-sm text-gray-700">ยังไม่มีผู้สมัครในหน้านี้</p>
                ) : (
                  <ol start={rosterPage * pageSize + 1} className="list-decimal space-y-2 pl-5 text-sm">
                    {roster.map((entry, index) => (
                      <li key={entry.check_in_key ?? rosterPage * pageSize + index} className="border-b border-green-100 pb-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="break-words font-semibold">{entry.display_name}</span>
                            <span className="block text-xs text-gray-600">{deadlineFormat.format(new Date(entry.registered_at))}</span>
                            {entry.checked_in_at && <span className="block text-xs font-semibold text-green-800">✓ เช็กอินแล้ว</span>}
                          </div>
                          {checkIn?.can_check_in && entry.check_in_key && (
                            <button data-golf-button="secondary" type="button" disabled={busyCheckIn !== null} onClick={() => toggleCheckIn(entry)}
                              aria-label={(entry.checked_in_at ? "ยกเลิกเช็กอิน " : "มาถึงแล้ว ") + entry.display_name}
                              className="min-h-11 rounded-xl border border-green-200 px-3 text-sm font-bold text-green-900 disabled:opacity-60">
                              {busyCheckIn === entry.check_in_key ? "กำลังบันทึก..." : entry.checked_in_at ? "ยกเลิกเช็กอิน" : "มาถึงแล้ว"}
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                <div className="flex justify-between gap-2 text-sm">
                  {rosterPage > 0 && <button data-golf-button="text" type="button" disabled={busyCheckIn !== null} className="font-semibold underline disabled:opacity-60" onClick={() => { setCheckInError(""); setRosterPage((page) => page - 1); }}>ก่อนหน้า</button>}
                  {rosterState === "done" && (rosterPage + 1) * pageSize < (checkIn?.registered_count ?? tournament.registered_count) && (
                    <button data-golf-button="text" type="button" disabled={busyCheckIn !== null} className="ml-auto font-semibold underline" onClick={() => { setCheckInError(""); setRosterPage((page) => page + 1); }}>ถัดไป</button>
                  )}
                </div>
              </section>
            )}
            {owner && registrationInstalled && ["draft", "registration_open", "registration_closed"].includes(tournament.status) && (
              tournament.registered_count === 0
                ? <DeleteMistakenTournament key={"delete-mistake:" + id} id={id} title={tournament.tournament_name} />
                : <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">ลบรายการนี้ไม่ได้ เพราะมีผู้สมัครแล้ว</p>
            )}
            {success && <p role="status" className="text-sm font-semibold text-green-800">{success}</p>}
            {openError && (
              <div role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-900">
                <p>{openError}</p>
                <button data-golf-button="text" type="button" onClick={reload} disabled={opening} className="mt-2 font-semibold underline">โหลดรายละเอียดล่าสุด</button>
              </div>
            )}
          </>
        )}
        {!loading && registrationInstalled && tournament?.id === id && tournament.registered && tournament.status !== "cancelled" && (
          <TournamentMyFlight key={"my-flight:" + id} id={id} />
        )}
        {!loading && registrationInstalled && tournament?.id === id && (owner || tournament.registered)
          && tournament.competition_format === "custom" && tournament.scoring_method === "custom" && tournament.status !== "cancelled" && (
          <TournamentCustomResults key={"custom-results:" + id} id={id} owner={owner} refresh={refresh} onChange={() => setRefresh(v => v+1)} />
        )}
        {showMatchPlay && (
          <TournamentMatchPlay key={"match-play:" + id} id={id} refresh={refresh + pairingsRevision} onStatusChange={status => {
            setTournament(current => current ? { ...current, status, registration_available: false } : null);
            setRefresh(current => current + 1);
          }} />
        )}
        {owner && showScorePanel && net && (tournament.status === "registration_open" || tournament.status === "registration_closed") && (
          <TournamentNetHandicaps key={"net-handicaps:" + id} id={id} refresh={refresh + pairingsRevision} />
        )}
        {!loading && registrationInstalled && tournament?.id === id && teamScorecardSupported && (owner || tournament.registered) && (
          <TournamentTeamScoring key={"team-scoring:" + id} id={id} refresh={refresh + pairingsRevision} onStatusChange={reload} />
        )}
        {showScorePanel && (
            <TournamentStrokeRound key={"stroke-round:" + id} id={id} owner={owner} layouts={layouts} onStatusChange={status => {
              setTournament(current => current ? { ...current, status, registration_available: false } : null);
              setRefresh(current => current + 1);
            }} />
          )}
        {showRankPanel && (
            <TournamentGrossLeaderboard key={"gross-leaderboard:" + id} id={id} owner={owner} refresh={refresh} net={net || system36 || peoria} system36={system36} peoria={peoria} stableford={stableford} liveRound={tournament.status === "in_progress"} />
          )}
        {owner && tournament?.id === id && tournament.status === "completed" &&
          scorecardSupported && (
            <TournamentScoreReview key={"score-review:" + id} id={id} stableford={stableford} onAmend={() => setRefresh(v => v + 1)} />
          )}
        {rosterVisible && tournament?.id === id && checkIn && (
          <section className="rounded-3xl bg-white p-5 shadow-sm">
            <TournamentPairings id={id} refresh={refresh + pairingsRevision} />
          </section>
        )}
      </div>
    </main>
  );
}
