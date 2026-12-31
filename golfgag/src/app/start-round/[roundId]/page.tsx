"use client";

import { RoundGameCalculator } from "@/components/RoundGameCalculator";
import { RoundScorecard } from "@/components/RoundScorecard";
import { Suspense, useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { sharedPlayerName } from "@/lib/sharedPlayerName";

type CasualRound = {
  id: string;
  user_id?: string;
  round_name: string;
  course_name: string;
  play_date: string;
  hole_count: number;
  hole_pars: number[] | null;
  closed_at: string | null;
};

type CasualPlayer = {
  id: string;
  player_name: string;
  is_me: boolean;
  sort_order: number;
};

type CourseLayout = { id: string; layout_name: string; hole_count: number; hole_pars: number[] | null; golf_course_id: string };
type CourseSlot = { order: number; start: number; layout: CourseLayout };

type Hole = {
  number: number;
  par: number;
};

function CasualScorecardContent() {
  const params = useParams();
  const router = useRouter();
  const rawRoundId = params?.roundId;
  const roundId = Array.isArray(rawRoundId)
    ? String(rawRoundId[0] || "")
    : String(rawRoundId || "");

  const [calculatorAccountId, setCalculatorAccountId] = useState<string | null>(null);
  const [round, setRound] = useState<CasualRound | null>(null);
  const [players, setPlayers] = useState<CasualPlayer[]>([]);
  const [holes, setHoles] = useState<Hole[]>([]);
  const [scores, setScores] = useState<Record<string, string>>({});
  const savedScoresRef = useRef<Record<string, string>>({});
  const [currentHoleIndex, setCurrentHoleIndex] = useState(0);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showScorecard, setShowScorecard] = useState(false);
  // Keep the calculator mounted after first opening so changing holes does not reset its settings.
  const [calculator, setCalculator] = useState<{
    roundId: string;
    open: boolean;
    scores: Record<string, string>;
  } | null>(null);


  const [showCourseManager, setShowCourseManager] = useState(false);
  const [courseSlots, setCourseSlots] = useState<CourseSlot[]>([]);
  const [courseOptions, setCourseOptions] = useState<CourseLayout[]>([]);
  const [courseOrder, setCourseOrder] = useState(1);
  const [newCourseId, setNewCourseId] = useState("");
  const [changingCourse, setChangingCourse] = useState(false);
  const [staleCourse, setStaleCourse] = useState(false);
  const closedRef = useRef(false);
  const finishDialog = useRef<HTMLDialogElement>(null);
  const [finishBusy, setFinishBusy] = useState(false);
  const [missingHoles, setMissingHoles] = useState<number | null>(null);
  const [memberMissingHoles, setMemberMissingHoles] = useState<number | null>(null);
  const [finishError, setFinishError] = useState("");
  const isClosed = Boolean(round?.closed_at);

  const loadScorecard = useCallback(async () => {
    if (!roundId) {
      setMessage("ไม่พบรหัส Round บน URL");
      setLoading(false);
      return;
    }

    setLoading(true);
    setMessage("");

    const [{ data: roundData, error: roundError }, { data: account }] = await Promise.all([
      supabase.from("casual_rounds").select("*").eq("id", roundId).maybeSingle(),
      supabase.auth.getUser().catch(() => ({ data: null })),
    ]);

    if (roundError) {
      setMessage(`โหลดข้อมูลรอบไม่สำเร็จ: ${roundError.message}`);
      setLoading(false);
      return;
    }

    if (!roundData) {
      setMessage("ไม่พบข้อมูลรอบกอล์ฟนี้ในระบบ");
      setLoading(false);
      return;
    }

    const normalizedRound: CasualRound = {
      id: roundData.id,
      user_id: roundData.user_id,
      round_name: roundData.round_name || "รอบออกรอบ",
      course_name: roundData.course_name || "ไม่ระบุสนาม",
      play_date: roundData.play_date || "",
      hole_count: Number(roundData.hole_count || 18),
      hole_pars: Array.isArray(roundData.hole_pars) ? roundData.hole_pars : null,
      closed_at: roundData.closed_at ?? null,
    };

    closedRef.current = Boolean(normalizedRound.closed_at);
    if (closedRef.current) {
      setShowCourseManager(false);
      setCalculator(null);
      if (finishDialog.current?.open) finishDialog.current.close();
    }
    setCalculatorAccountId(account?.user?.id ?? null);
    setRound(normalizedRound);
    setStaleCourse(false);

    const holeTotal = Number(normalizedRound.hole_count || 18);
    const rawPars = Array.isArray(normalizedRound.hole_pars)
      ? normalizedRound.hole_pars.map((n: any) => Number(n) || 4)
      : [];

    const generatedHoles: Hole[] = Array.from({ length: holeTotal }, (_, idx) => ({
      number: idx + 1,
      par: rawPars[idx] ?? 4,
    }));

    setHoles(generatedHoles);

    const { data: playerData, error: playerError } = await supabase
      .from("casual_round_players")
      .select("id, player_name, is_me, sort_order")
      .eq("round_id", roundId)
      .order("sort_order", { ascending: true });

    if (playerError) {
      setMessage("โหลดผู้เล่นไม่สำเร็จ กรุณาโหลดข้อมูลล่าสุด");
      setStaleCourse(true); setLoading(false); return;
    }
    // Historical self labels may contain the old full name. Derive the
    // signed-in player's label from their profile; leave typed guest labels intact.
    const { data: ownProfile } = account?.user?.id
      ? await supabase.from("profiles").select("nickname, first_name").eq("id", account.user.id).maybeSingle()
      : { data: null };
    const ownName=sharedPlayerName(ownProfile?.nickname,ownProfile?.first_name,"ฉัน");
    setPlayers(((playerData || []) as CasualPlayer[]).map(player=>player.is_me ? {...player,player_name:ownName}:{...player,player_name:`${player.player_name} (Guest)`}));

    const { data: scoreData, error: scoresError } = await supabase
      .from("casual_round_scores")
      .select("player_id, hole_number, strokes")
      .eq("round_id", roundId);

    if (scoresError) {
      setMessage("โหลดคะแนนไม่สำเร็จ กรุณาโหลดข้อมูลล่าสุด");
      setStaleCourse(true); setLoading(false); return;
    }
    const scoreMap: Record<string, string> = {};
    (scoreData || []).forEach((score) => {
      scoreMap[`${score.player_id}-${score.hole_number}`] =
        score.strokes === null ? "" : String(score.strokes);
    });

    savedScoresRef.current = { ...scoreMap };
    setScores(scoreMap);
    setLoading(false);
  }, [roundId]);

  useEffect(() => {
    loadScorecard();
  }, [loadScorecard]);

  useEffect(() => {
    if (!round || round.closed_at) return;
    const timer = window.setInterval(async () => {
      const {data} = await supabase.from("casual_rounds").select("closed_at").eq("id", roundId).maybeSingle();
      if (data?.closed_at && !closedRef.current) {
        closedRef.current = true;
        await loadScorecard();
        setMessage("รอบนี้จบแล้ว คะแนนเปิดดูได้อย่างเดียว");
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [round, roundId, loadScorecard]);

  function updateScore(playerId: string, holeNumber: number, value: string) {
    if (closedRef.current) return;
    if (value !== "" && (!/^\d+$/.test(value) || Number(value) < 1)) {
      return;
    }

    setScores((current) => ({
      ...current,
      [`${playerId}-${holeNumber}`]: value,
    }));
  }

  function changeScore(playerId: string, holeNumber: number, amount: number) {
    const key = `${playerId}-${holeNumber}`;
    const currentValue = Number(scores[key] || 0);
    const nextValue = Math.max(1, currentValue + amount);

    updateScore(playerId, holeNumber, String(nextValue));
  }

  async function saveAllScores() {
    if (!round || closedRef.current || changingCourse || staleCourse || finishBusy) return;
    setSaving(true);
    setMessage("");
    const { data: latest, error: latestError } = await supabase.from("casual_rounds").select("course_name, hole_pars, closed_at").eq("id", roundId).maybeSingle();
    if (latest?.closed_at) {
      closedRef.current = true; setSaving(false); await loadScorecard();
      setMessage("รอบนี้จบแล้ว ไม่สามารถแก้ไขคะแนน"); return;
    }
    if (latestError || !latest || latest.course_name !== round.course_name || JSON.stringify(latest.hole_pars) !== JSON.stringify(round.hole_pars)) {
      setStaleCourse(true); setSaving(false); setMessage("ข้อมูล Course เปลี่ยนหรือโหลดไม่ได้ กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก"); return;
    }

    const rows = players.flatMap((player) =>
      holes
        .filter((hole) => {
          const key = `${player.id}-${hole.number}`;
          const value = scores[key];
          const savedValue = savedScoresRef.current[key] ?? "";
          return value !== undefined && value !== "" && value !== savedValue;
        })
        .map((hole) => ({
          round_id: roundId,
          player_id: player.id,
          hole_number: hole.number,
          strokes: Number(scores[`${player.id}-${hole.number}`]),
        }))
    );

    if (rows.length === 0) {
      setMessage("ไม่มีคะแนนที่เปลี่ยนแปลงให้บันทึก");
      setSaving(false);
      return;
    }

    const { error } = await supabase
      .from("casual_round_scores")
      .upsert(rows, {
        onConflict: "player_id,hole_number",
      });

    if (error) {
      if (error.message.includes("ROUND_CLOSED")) {
        closedRef.current = true; await loadScorecard();
        setMessage("รอบนี้จบแล้ว ไม่สามารถแก้ไขคะแนน");
      } else setMessage(`บันทึกคะแนนไม่สำเร็จ: ${error.message}`);
    } else {
      const nextSaved = { ...savedScoresRef.current };
      rows.forEach((row) => {
        nextSaved[`${row.player_id}-${row.hole_number}`] = String(row.strokes);
      });
      savedScoresRef.current = nextSaved;
      setMessage(`บันทึกคะแนนเรียบร้อยแล้ว ${rows.length} รายการ`);
    }

    setSaving(false);
  }


  function hasUnsavedScores() {
    return Object.keys(scores).some(key => (scores[key] ?? "") !== (savedScoresRef.current[key] ?? ""));
  }

  async function openCourseManager() {
    if (!round || closedRef.current || saving || changingCourse || finishBusy) return;
    if (hasUnsavedScores()) { setMessage("กรุณาบันทึกคะแนนก่อนเปลี่ยน Course"); return; }
    setChangingCourse(true);
    try {
      const { data: courses, error } = await supabase.from("golf_courses").select("id, course_name");
      if (error) throw error;
      const matches = (courses || []).filter(c => round.course_name.startsWith(c.course_name + " - "));
      if (matches.length !== 1) throw new Error("ไม่สามารถระบุสนามเดิมได้อย่างชัดเจน");
      const course = matches[0];
      const { data, error: layoutError } = await supabase.from("golf_course_layouts").select("id, golf_course_id, layout_name, hole_count, hole_pars").eq("golf_course_id", course.id);
      if (layoutError) throw layoutError;
      const options = (data || []) as CourseLayout[];
      const names = round.course_name.slice(course.course_name.length + 3).split(" → ");
      let start = 1;
      const slots = names.map((name, i) => {
        const found = options.filter(l => l.layout_name === name);
        if (found.length !== 1 || !Number.isInteger(found[0].hole_count) || found[0].hole_count <= 0) throw new Error("ไม่พบ Course เดิม");
        const slot = { order: i + 1, start, layout: found[0] };
        start += found[0].hole_count;
        return slot;
      });
      if (start - 1 !== round.hole_count || new Set(slots.map(s => s.layout.id)).size !== slots.length || round.hole_pars?.length !== round.hole_count) throw new Error("ข้อมูล Course เดิมไม่ครบ");
      setCourseSlots(slots); setCourseOptions(options); setCourseOrder(1); setNewCourseId(""); setShowCourseManager(true);
    } catch (e) { setMessage(`เปิดหน้าต่างไม่สำเร็จ: ${e instanceof Error ? e.message : (e as {message?: string}).message || "Unknown error"}`); }
    finally { setChangingCourse(false); }
  }

  async function changeCourse() {
    const slot = courseSlots.find(s => s.order === courseOrder);
    if (!round || closedRef.current || !slot || !newCourseId || changingCourse || saving || staleCourse || finishBusy) return;
    if (hasUnsavedScores()) { setShowCourseManager(false); setMessage("กรุณาบันทึกคะแนนก่อนเปลี่ยน Course"); return; }
    setChangingCourse(true);
    try {
      const args = { p_round_id: roundId, p_course_id: slot.layout.golf_course_id, p_layout_ids: courseSlots.map(s => s.layout.id), p_segment: courseOrder, p_new_layout_id: newCourseId };
      let result = await supabase.rpc("change_casual_round_course", { ...args, p_confirm_delete: false });
      if (result.error?.message.includes("DELETE_CONFIRMATION_REQUIRED")) {
        if (!window.confirm(`ยืนยันลบคะแนนผู้เล่นทุกคนเฉพาะหลุม ${slot.start}–${slot.start + slot.layout.hole_count - 1} และเปลี่ยน Course?`)) return;
        result = await supabase.rpc("change_casual_round_course", { ...args, p_confirm_delete: true });
      }
      if (result.error) throw result.error;
      setShowCourseManager(false);
      await loadScorecard();
      setMessage("เปลี่ยน Course เรียบร้อยแล้ว");
    } catch (e) { setShowCourseManager(false); setMessage(`เปลี่ยน Course ไม่สำเร็จ: ${e instanceof Error ? e.message : (e as {message?: string}).message || "Unknown error"}`); }
    finally { setChangingCourse(false); }
  }

  async function beginFinish() {
    if (closedRef.current || finishBusy || saving || changingCourse || staleCourse) return;
    if (hasUnsavedScores()) { setMessage("บันทึกคะแนนที่แก้ไว้ก่อน แล้วค่อยกดจบรอบ"); return; }
    setFinishBusy(true); setFinishError(""); setMessage("");
    try {
      const {data,error} = await supabase.rpc("finish_casual_round",{p_round_id:roundId}).single();
      const result = data as {closed_at:string|null;missing_holes:number;member_missing_holes:number}|null;
      if(error || !result) throw error || new Error("ไม่พบรอบ");
      if(result.closed_at) { closedRef.current=true; await loadScorecard(); return; }
      setMissingHoles(result.missing_holes);
      setMemberMissingHoles(result.member_missing_holes);
      if (finishDialog.current && !finishDialog.current.open) finishDialog.current.showModal();
    } catch { setMessage("ตรวจคะแนนก่อนจบรอบไม่สำเร็จ ลองอีกครั้ง"); }
    finally { setFinishBusy(false); }
  }

  async function confirmFinish() {
    if (closedRef.current || finishBusy || missingHoles===null || memberMissingHoles===null) return;
    setFinishBusy(true); setFinishError("");
    try {
      const {data,error} = await supabase.rpc("finish_casual_round",{p_round_id:roundId,p_expected_missing:missingHoles,p_expected_member_missing:memberMissingHoles}).single();
      const result = data as {closed_at:string|null}|null;
      if(error?.message.includes("ROUND_PROGRESS_CHANGED")) {
        setMissingHoles(null); setFinishError("คะแนนเปลี่ยนจากอีกเครื่อง กดกลับไปตรวจ แล้วกดจบรอบใหม่"); return;
      }
      if(error || !result?.closed_at) throw error || new Error("ยังไม่จบรอบ");
      closedRef.current=true;
      finishDialog.current?.close();
      setRound(current=>current && {...current,closed_at:result.closed_at});
      await loadScorecard();
      setMessage("จบรอบแล้ว เปิดดูได้จากแท็บประวัติรอบ");
    } catch { setFinishError("จบรอบไม่สำเร็จ ลองอีกครั้ง"); }
    finally { setFinishBusy(false); }
  }

  function getPlayerSummary(playerId: string) {
    const completedHoles = holes.filter((hole) => {
      const value = scores[`${playerId}-${hole.number}`];
      return value !== undefined && value !== "";
    });

    const totalStrokes = completedHoles.reduce((total, hole) => {
      return total + Number(scores[`${playerId}-${hole.number}`]);
    }, 0);

    const totalPar = completedHoles.reduce((total, hole) => {
      return total + hole.par;
    }, 0);

    const outHoles = holes.slice(0, 9);
    const inHoles = holes.slice(9, 18);

    const outStrokes = outHoles.reduce((sum, h) => {
      const val = scores[`${playerId}-${h.number}`];
      return val !== undefined && val !== "" ? sum + Number(val) : sum;
    }, 0);
    const hasOut = outHoles.some((h) => {
      const val = scores[`${playerId}-${h.number}`];
      return val !== undefined && val !== "";
    });

    const inStrokes = inHoles.reduce((sum, h) => {
      const val = scores[`${playerId}-${h.number}`];
      return val !== undefined && val !== "" ? sum + Number(val) : sum;
    }, 0);
    const hasIn = inHoles.some((h) => {
      const val = scores[`${playerId}-${h.number}`];
      return val !== undefined && val !== "";
    });

    const highlights: string[] = [];
    holes.forEach((h) => {
      const raw = scores[`${playerId}-${h.number}`];
      if (!raw) return;
      const strokes = Number(raw);
      const diff = strokes - h.par;
      if (strokes === 1) {
        highlights.push(`HIO หลุม ${h.number}`);
      } else if (diff <= -3) {
        highlights.push(`Albatross หลุม ${h.number}`);
      } else if (diff === -2) {
        highlights.push(`Eagle หลุม ${h.number}`);
      } else if (diff === -1) {
        highlights.push(`Birdie หลุม ${h.number}`);
      }
    });

    return {
      totalStrokes,
      totalPar,
      completed: completedHoles.length,
      difference: totalStrokes - totalPar,
      outStrokes: hasOut ? outStrokes : null,
      inStrokes: hasIn ? inStrokes : null,
      highlights,
    };
  }

  function buildShareSummaryText() {
    if (!round) return "";

    const totalCoursePar = holes.reduce((sum, h) => sum + h.par, 0);
    const lines: string[] = [
      `⛳ ${round.round_name}`,
      `📍 ${round.course_name}`,
      `📅 ${round.play_date} · ${holes.length} หลุม (Par ${totalCoursePar})`,
      `━━━━━━━━━━━━━━`,
    ];

    const rankedPlayers = [...players].sort((a, b) => {
      const sumA = getPlayerSummary(a.id);
      const sumB = getPlayerSummary(b.id);
      if (sumA.completed === 0 && sumB.completed === 0) return 0;
      if (sumA.completed === 0) return 1;
      if (sumB.completed === 0) return -1;
      return sumA.totalStrokes - sumB.totalStrokes;
    });

    rankedPlayers.forEach((player, idx) => {
      const s = getPlayerSummary(player.id);
      const medal =
        s.completed > 0
          ? idx === 0
            ? "🥇 "
            : idx === 1
              ? "🥈 "
              : idx === 2
                ? "🥉 "
                : ""
          : "";

      if (s.completed === 0) {
        lines.push(`${medal}${player.player_name}: ยังไม่ลงสกอร์`);
        return;
      }

      const parts: string[] = [];
      if (s.outStrokes !== null) parts.push(`OUT ${s.outStrokes}`);
      if (s.inStrokes !== null) parts.push(`IN ${s.inStrokes}`);
      const splitText = parts.length > 0 ? ` (${parts.join(" / ")})` : "";

      lines.push(
        `${medal}${player.player_name}: ${s.totalStrokes} (${getDifferenceText(s.difference)})${splitText} [${s.completed}/${holes.length} หลุม]`
      );

      if (s.highlights.length > 0) {
        lines.push(`   ✨ ${s.highlights.join(", ")}`);
      }
    });

    return lines.join("\n");
  }

  async function handleCopySummary() {
    const text = buildShareSummaryText();
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setMessage("📋 ก๊อปปี้สรุปสกอร์การ์ดลงคลิปบอร์ดแล้ว พร้อมวางในแชทกลุ่ม!");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setMessage("📋 ก๊อปปี้สรุปสกอร์การ์ดลงคลิปบอร์ดแล้ว พร้อมวางในแชทกลุ่ม!");
      setTimeout(() => setCopied(false), 2500);
    }
  }

  function getDifferenceText(difference: number) {
    if (difference === 0) return "E";
    return difference > 0 ? `+${difference}` : String(difference);
  }

  function getScoreStyle(strokes: number, par: number) {
    const difference = strokes - par;

    if (strokes === 1) return "bg-red-600 text-white";
    if (difference <= -3) return "bg-orange-500 text-white";
    if (difference === -2) return "bg-purple-600 text-white";
    if (difference === -1) return "bg-yellow-400 text-gray-900";
    if (difference === 0) return "bg-sky-500 text-white";
    if (difference === 1) return "bg-gray-200 text-gray-900";
    if (difference === 2) return "bg-gray-600 text-white";

    return "bg-gray-950 text-white";
  }

  const currentHole = holes[currentHoleIndex];

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-6">
        <p className="text-center text-[#24452f]">กำลังโหลดข้อมูล...</p>
      </main>
    );
  }

  if (!round) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-6 text-center">
        <p className="font-semibold text-red-600">
          {message || "ไม่พบข้อมูลรอบกอล์ฟ"}
        </p>
        <button data-golf-button="secondary"
          type="button"
          onClick={() => router.push("/start-round")}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048]"
        >
          <span>←</span>
          กลับหน้าเริ่มออกรอบ
        </button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] p-3 sm:p-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <section className="rounded-3xl bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button data-golf-button="secondary"
              type="button"
              onClick={() => router.push("/")}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048] transition hover:bg-[#d5e6d2]"
            >
              <span>←</span>
              กลับหน้าหลัก
            </button>

            <button data-golf-button="secondary"
              type="button"
              onClick={() => router.push("/start-round")}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048] transition hover:bg-[#d5e6d2]"
            >
              <span>←</span>
              กลับหน้าเริ่มออกรอบ
            </button>
          </div>

          <h1 className="text-xl font-bold text-green-900 sm:text-2xl">
            {round.round_name}
          </h1>

          <p className="mt-1 text-sm text-gray-600">
            📍 {round.course_name}
          </p>

          <p className="text-sm text-gray-500">
            📅 {round.play_date} · {holes.length} หลุม · {players.length} คน
          </p>

          {isClosed ? <p className="mt-3 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-900">จบรอบแล้ว · เปิดดูได้อย่างเดียว</p> : <div className="mt-3 flex flex-wrap gap-2">
            <button data-golf-button="secondary" type="button" disabled={saving || changingCourse || staleCourse || finishBusy} onClick={openCourseManager} className="rounded-xl border border-green-700 bg-green-50 px-3 py-2 text-sm font-bold text-green-800 disabled:opacity-60">🔄 เปลี่ยน Course</button>
            <button data-golf-button="secondary" type="button" disabled={saving || changingCourse || staleCourse || finishBusy} onClick={beginFinish} className="rounded-xl border border-green-200 px-3 py-2 text-sm font-bold text-green-900 disabled:opacity-50">{finishBusy?"กำลังตรวจรอบ...":"จบรอบ"}</button>
          </div>}
          <p className="mt-2 text-xs text-gray-500">สถิติและ EXP นับเฉพาะบัญชีของคุณ ไม่รวม Guest · EXP ต้องจดครบ 9/18 หลุม</p>
          <dialog ref={finishDialog} aria-labelledby="finish-casual-title" onCancel={e=>{if(finishBusy)e.preventDefault();}}
            className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-5 text-gray-900 shadow-xl backdrop:bg-black/50">
            <h2 id="finish-casual-title" className="text-lg font-bold text-green-900">จบรอบนี้ไหม?</h2>
            <p className="mt-2 text-sm">รอบจะย้ายไปประวัติ เปิดดูสกอร์ได้ แต่แก้คะแนนหรือ Course ไม่ได้</p>
            {missingHoles!==null && missingHoles>0 && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">ยังมี {missingHoles} หลุมที่จดสกอร์ไม่ครบ</p>}
            {memberMissingHoles!==null && memberMissingHoles>0 && <p className="mt-2 text-sm text-amber-900">สกอร์ของคุณยังไม่ครบ {memberMissingHoles} หลุม รอบที่ไม่ครบจะไม่นับสกอร์เฉลี่ยหรือ EXP</p>}
            {finishError && <p role="alert" className="mt-3 text-sm text-red-800">{finishError}</p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button data-golf-button="secondary" type="button" autoFocus disabled={finishBusy} onClick={()=>finishDialog.current?.close()} className="min-h-10 rounded-xl px-3 text-sm">กลับไปตรวจ</button>
              <button data-golf-button="primary" type="button" disabled={finishBusy || missingHoles===null} onClick={confirmFinish} className="min-h-10 rounded-xl bg-green-700 px-3 text-sm font-semibold text-white disabled:opacity-50">{finishBusy?"กำลังจบรอบ...":"ยืนยันจบรอบ"}</button>
            </div>
          </dialog>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button data-golf-button="choice" aria-expanded={showSummary}
              type="button"
              onClick={() => setShowSummary(!showSummary)}
              className="w-full rounded-xl bg-green-700 px-3 py-3 text-sm font-semibold text-white transition hover:bg-green-800"
            >
              {showSummary ? "ซ่อนสรุป ▲" : "📊 สรุปคะแนน ▼"}
            </button>

            <button data-golf-button="choice" aria-expanded={showScorecard}
              type="button"
              onClick={() => setShowScorecard(!showScorecard)}
              className="w-full rounded-xl border border-green-700 bg-green-50 px-3 py-3 text-sm font-bold text-green-800 transition hover:bg-green-100"
            >
              {showScorecard ? "ซ่อนสกอร์การ์ด ▲" : "📋 สกอร์การ์ด ▼"}
            </button>
            <button data-golf-button="secondary" type="button" disabled={saving || staleCourse}
              onClick={() => setCalculator({ roundId: round.id, open: true, scores: { ...savedScoresRef.current } })}
              className="col-span-2 rounded-xl px-3 py-3 text-sm font-bold">
              คำนวณเงิน
            </button>
          </div>
        </section>

        {staleCourse && <div className="rounded-xl bg-red-50 p-3 text-red-700">กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก <button data-golf-button="text" type="button" className="underline" onClick={() => { if (!hasUnsavedScores() || window.confirm("ละทิ้งคะแนนที่ยังไม่ได้บันทึก?")) loadScorecard(); }}>โหลดข้อมูลล่าสุด</button></div>}
{!isClosed && showCourseManager && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
    <div className="w-full max-w-md rounded-2xl bg-white p-5 text-gray-900 shadow-xl space-y-3 [color-scheme:light]">
      <h2 className="text-lg font-bold text-green-900">🔄 เปลี่ยน Course</h2>
      <label className="block text-sm font-medium text-gray-700">ช่วงหลุมที่ต้องการเปลี่ยน</label>
      <select className="w-full rounded-xl border border-gray-300 bg-white p-3 text-gray-900 focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-200 disabled:opacity-60" value={courseOrder} disabled={changingCourse} onChange={e=>{setCourseOrder(Number(e.target.value));setNewCourseId("");}}>
        {courseSlots.map(slot=><option key={slot.order} value={slot.order}>{slot.layout.layout_name} · หลุม {slot.start}–{slot.start+slot.layout.hole_count-1}</option>)}
      </select>
      <label className="block text-sm font-medium text-gray-700">Course ใหม่</label>
      <select className="w-full rounded-xl border border-gray-300 bg-white p-3 text-gray-900 focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-200 disabled:opacity-60" value={newCourseId} disabled={changingCourse} onChange={e=>setNewCourseId(e.target.value)}>
        <option value="">เลือก Course ใหม่</option>
        {courseOptions.filter(option=>option.hole_count===courseSlots.find(slot=>slot.order===courseOrder)?.layout.hole_count && !courseSlots.some(slot=>slot.layout.id===option.id) && option.hole_pars?.length===option.hole_count && option.hole_pars.every(p=>Number.isInteger(p)&&p>=3&&p<=6)).map(option=><option key={option.id} value={option.id}>{option.layout_name}</option>)}
      </select>
      <p className="text-xs text-red-700">หากมีคะแนนในช่วงที่เปลี่ยน ระบบจะขอให้ยืนยันลบคะแนนของผู้เล่นทุกคนก่อน คะแนนช่วงอื่นจะคงเดิม</p>
      <div className="flex gap-2"><button data-golf-button="secondary" type="button" disabled={changingCourse} onClick={()=>setShowCourseManager(false)} className="flex-1 rounded-xl bg-gray-100 p-3 font-semibold text-gray-800 disabled:opacity-60">ยกเลิก</button><button data-golf-button="primary" type="button" disabled={changingCourse || staleCourse || !newCourseId} onClick={changeCourse} className="flex-1 rounded-xl bg-green-700 p-3 font-semibold text-white disabled:bg-gray-200 disabled:text-gray-600">{changingCourse?"กำลังเปลี่ยน...":"ยืนยันเปลี่ยน"}</button></div>
    </div>
  </div>
)}
        {calculator?.roundId === round.id && !staleCourse && (
          <RoundGameCalculator key={JSON.stringify([calculatorAccountId, round.id, ...players.map(({ id }) => id).sort()])} roundId={round.id} scope="casual"
            players={players.map((player) => ({ id: player.id, name: player.player_name }))}
            holes={holes}
            scores={calculator.scores}
            accountId={calculatorAccountId}
            readOnly={isClosed}
            open={calculator.open}
            onClose={() => setCalculator((previous) => previous && { ...previous, open: false })}
          />
        )}

        {showScorecard && (
          <RoundScorecard
            course={round.course_name}
            date={round.play_date}
            holes={holes}
            players={players.map((player) => ({ id: player.id, name: player.player_name }))}
            scores={scores}
            getPlayerSummary={getPlayerSummary}
            getScoreStyle={getScoreStyle}
            getDifferenceText={getDifferenceText}
            copied={copied}
            onCopy={handleCopySummary}
            onClose={() => setShowScorecard(false)}
          />
        )}

        {showSummary && (
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-lg font-bold text-green-900">
              สรุปคะแนนทุกคน
            </h2>

            <div className="space-y-3">
              {players.map((player) => {
                const summary = getPlayerSummary(player.id);

                return (
                  <div
                    key={player.id}
                    className="rounded-xl border border-green-100 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-green-900">
                          {player.player_name}
                        </p>
                        {player.is_me && (
                          <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800">
                            ตัวฉัน
                          </span>
                        )}
                      </div>

                      <p className="text-sm font-bold text-green-800">
                        {summary.completed > 0
                          ? `${summary.totalStrokes} (${getDifferenceText(summary.difference)})`
                          : "-"}
                      </p>
                    </div>

                    <div className="mt-1 flex justify-between text-xs text-gray-500">
                      <span>
                        บันทึกแล้ว {summary.completed}/{holes.length} หลุม
                      </span>
                      <span>Par {summary.totalPar || "-"}</span>
                    </div>

                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
                      <div
                        className="h-full rounded-full bg-green-600"
                        style={{
                          width: `${
                            holes.length > 0
                              ? (summary.completed / holes.length) * 100
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="mt-3 text-xs text-gray-500">
              - คะแนนรวมคำนวณจากหลุมที่กรอกคะแนนแล้วเท่านั้น ·
              สถิติส่วนตัวนับเฉพาะ "ตัวฉัน"
            </p>
          </section>
        )}

        {message && (
          <div className="rounded-xl bg-white p-3 text-sm text-green-800 shadow-sm">
            {message}
          </div>
        )}

        {players.length === 0 ? (
          <div className="rounded-2xl bg-white p-6 text-center text-gray-500">
            ยังไม่มีผู้เล่นในรอบนี้
          </div>
        ) : holes.length === 0 || !currentHole ? (
          <div className="rounded-2xl bg-white p-6 text-center text-gray-500">
            ไม่พบข้อมูลหลุมของรอบนี้
          </div>
        ) : (
          <>
            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <button data-golf-button="secondary"
                  type="button"
                  disabled={currentHoleIndex === 0}
                  onClick={() =>
                    setCurrentHoleIndex((index) => Math.max(0, index - 1))
                  }
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 disabled:opacity-30"
                >
                  ← ก่อน
                </button>

                <div className="text-center">
                  <h2 className="text-2xl font-bold text-green-900">
                    Hole {currentHole.number}
                  </h2>
                  <p className="text-sm text-gray-500">
                    หลุมที่ {currentHole.number} จาก {holes.length}
                  </p>
                </div>

                <button data-golf-button="primary"
                  type="button"
                  disabled={currentHoleIndex === holes.length - 1}
                  onClick={() =>
                    setCurrentHoleIndex((index) =>
                      Math.min(holes.length - 1, index + 1)
                    )
                  }
                  className="rounded-xl bg-green-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-30"
                >
                  ถัดไป →
                </button>
              </div>

              <div className="mt-4 flex items-center justify-center gap-3">
                <span className="text-sm text-gray-500">PAR</span>
                <span className="rounded-xl bg-sky-100 px-5 py-2 text-2xl font-bold text-sky-700">
                  {currentHole.par}
                </span>
              </div>


              <div className="mt-4 grid grid-cols-9 gap-1.5">
                {holes.map((hole, index) => (
                  <button data-golf-button="compact-choice" aria-pressed={index === currentHoleIndex}
                    key={hole.number}
                    type="button"
                    onClick={() => setCurrentHoleIndex(index)}
                    className={`aspect-square w-full rounded-lg text-sm font-bold ${
                      index === currentHoleIndex
                        ? "bg-green-700 text-white"
                        : "bg-green-50 text-green-800"
                    }`}
                  >
                    {hole.number}
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-green-900">คะแนนผู้เล่น</h2>
                <span className="text-xs text-gray-500">
                  {players.length} คน
                </span>
              </div>

              <div className="space-y-3">
                {players.map((player) => {
                  const key = `${player.id}-${currentHole.number}`;
                  const value = scores[key] ?? "";
                  const numericValue = Number(value);

                  const scoreClass =
                    value !== ""
                      ? getScoreStyle(numericValue, currentHole.par)
                      : "bg-white text-gray-800 border border-gray-300";

                  return (
                    <div
                      key={player.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-gray-100 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-semibold text-gray-800">
                            {player.player_name}
                          </p>
                          {player.is_me && (
                            <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-800">
                              ตัวฉัน
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-gray-400">
                          {value === ""
                            ? "ยังไม่กรอกคะแนน"
                            : numericValue === 1
                              ? "Hole in One"
                              : numericValue - currentHole.par === -3
                                ? "Albatross"
                                : numericValue - currentHole.par === -2
                                  ? "Eagle"
                                  : numericValue - currentHole.par === -1
                                    ? "Birdie"
                                    : numericValue - currentHole.par === 0
                                      ? "Par"
                                      : numericValue - currentHole.par === 1
                                        ? "Bogey"
                                        : numericValue - currentHole.par === 2
                                          ? "Double Bogey"
                                          : "Triple Bogey ขึ้นไป"}
                        </p>
                      </div>

                      {isClosed ? <span className={`flex h-11 w-14 items-center justify-center rounded-xl text-xl font-bold ${scoreClass}`}>{value || "–"}</span> :
                      <div className="flex shrink-0 items-center gap-2">
                        <button data-golf-button="icon"
                          type="button"
                          onClick={() =>
                            changeScore(player.id, currentHole.number, -1)
                          }
                          disabled={value === "" || numericValue <= 1}
                          className="h-10 w-10 rounded-xl bg-gray-100 text-xl font-bold text-gray-700 disabled:opacity-30"
                        >
                          −
                        </button>

                        <input
                          type="number"
                          min="1"
                          inputMode="numeric"
                          placeholder="-"
                          value={value}
                          onChange={(event) =>
                            updateScore(
                              player.id,
                              currentHole.number,
                              event.target.value
                            )
                          }
                          className={`h-11 w-14 rounded-xl text-center text-xl font-bold outline-none focus:ring-2 focus:ring-green-200 ${scoreClass}`}
                        />

                        <button data-golf-button="icon"
                          type="button"
                          onClick={() =>
                            changeScore(player.id, currentHole.number, 1)
                          }
                          className="h-10 w-10 rounded-xl bg-gray-100 text-xl font-bold text-gray-700"
                        >
                          +
                        </button>
                      </div>}
                    </div>
                  );
                })}
              </div>
            </section>

            {!isClosed && <section className="rounded-2xl bg-white p-4 shadow-sm">
              <button data-golf-button="primary"
                type="button"
                onClick={saveAllScores}
                disabled={saving || finishBusy || staleCourse || changingCourse}
                className="w-full rounded-xl bg-green-700 px-4 py-4 text-base font-bold text-white shadow-sm transition hover:bg-green-800 disabled:opacity-50"
              >
                {saving ? "กำลังบันทึก..." : "💾 บันทึกคะแนนทุกคน"}
              </button>

              <p className="mt-2 text-center text-xs text-gray-500">
                กดบันทึกเพื่อเก็บคะแนนลงระบบ
              </p>
            </section>}
          </>
        )}
      </div>
    </main>
  );
}

export default function CasualScorecardPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#f5f7ef] p-6">
          <p className="text-center text-[#24452f]">กำลังโหลดข้อมูล...</p>
        </main>
      }
    >
      <CasualScorecardContent />
    </Suspense>
  );
}