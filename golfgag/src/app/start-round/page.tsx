"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { sharedPlayerName } from "@/lib/sharedPlayerName";

type CasualRound = {
  id: string;
  round_name: string;
  course_name: string;
  play_date: string;
  hole_count: number;
  created_at: string;
  closed_at: string | null;
};

type GolfCourse = {
  id: string;
  course_name: string;
  province: string | null;
};

type GolfCourseLayout = {
  id: string;
  golf_course_id: string;
  layout_name: string;
  hole_count: number;
  hole_pars: number[] | null;
};

function getTodayLocalDate() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const pageSize = 12;
const roundFields = "id, round_name, course_name, play_date, hole_count, created_at, closed_at";

function CasualRoundList({ userId, version, deletingRoundId, onDelete, formatDate }: {
  userId: string;
  version: number;
  deletingRoundId: string | null;
  onDelete: (round: CasualRound) => void;
  formatDate: (date: string) => string;
}) {
  const [view, setView] = useState<"active" | "history">("active");
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const size = view === "active" && !expanded ? 3 : pageSize;
  const key = JSON.stringify([userId, view, query, page, version, retry, size]);
  const [result, setResult] = useState<{ key: string; rounds: CasualRound[]; more: boolean; error: boolean } | null>(null);
  const [activeCount, setActiveCount] = useState<number | null>(null);
  const ready = result?.key === key;
  const rounds = ready ? result.rounds : [];

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const offset = page * size;
        const response = view === "active"
          ? await supabase.from("casual_rounds").select(roundFields, { count: "exact" })
            .eq("user_id", userId).is("closed_at", null)
            .order("play_date", { ascending: false }).order("created_at", { ascending: false })
            .order("id", { ascending: false }).range(offset, offset + size - 1)
          : await supabase.rpc("list_casual_round_history", {
            p_query: query.trim(), p_offset: offset,
          });
        if (!current) return;
        if (response.error) throw response.error;
        const rows = (response.data ?? []) as CasualRound[];
        if (view === "active" && response.count !== null) setActiveCount(response.count);
        const more = view === "active" ? (response.count ?? 0) > offset + size : rows.length > size;
        setResult({ key, rounds: rows.slice(0, size), more, error: false });
      } catch {
        if (current) setResult({ key, rounds: [], more: false, error: true });
      }
    }, view === "history" && query ? 220 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [userId, key, page, query, size, view]);

  function changeView(next: "active" | "history") {
    setPage(0);
    setExpanded(false);
    setView(next);
  }

  return <>
    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#edf3ea] p-1" aria-label="รายการรอบกอล์ฟ">
      <button data-golf-button="choice" type="button" aria-pressed={view === "active"} onClick={() => changeView("active")}
        className={`min-h-10 rounded-lg px-2 text-sm font-semibold ${view === "active" ? "bg-white text-[#24452f] shadow-sm" : "text-gray-600"}`}>
        ยังไม่จบ{activeCount !== null ? ` (${activeCount})` : ""}
      </button>
      <button data-golf-button="choice" type="button" aria-pressed={view === "history"} onClick={() => changeView("history")}
        className={`min-h-10 rounded-lg px-2 text-sm font-semibold ${view === "history" ? "bg-white text-[#24452f] shadow-sm" : "text-gray-600"}`}>
        ประวัติรอบ
      </button>
    </div>
    {view === "history" && <label className="mt-3 block">
      <span className="sr-only">ค้นหาชื่อรอบหรือสนาม</span>
      <input type="search" value={query} maxLength={100} placeholder="ค้นหาชื่อรอบหรือสนาม"
        onChange={(event) => { setQuery(event.target.value); setPage(0); }}
        className="w-full rounded-xl border border-[#d4e2d3] px-3 py-2 text-sm text-gray-900" />
    </label>}
    <div className="mt-3 space-y-3" aria-busy={!ready}>
      {!ready ? <p role="status" className="text-sm text-gray-600">กำลังโหลดรอบกอล์ฟ…</p>
        : result.error ? <p role="alert" className="text-sm text-red-700">โหลดรายการรอบไม่สำเร็จ{" "}
            <button data-golf-button="text" type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>ลองใหม่</button></p>
        : rounds.length === 0 ? <p className="rounded-xl bg-[#f5f7ef] p-4 text-sm text-gray-600">
          {view === "history" ? (query.trim() ? "ไม่พบรอบที่ตรงกับคำค้น" : "ยังไม่มีรอบที่จบแล้ว") : (page ? "ไม่มีรอบในหน้านี้" : "ไม่มีรอบที่ยังไม่จบ")}
        </p>
        : rounds.map((round) => <div key={round.id} className="rounded-2xl border border-[#e5ecdf] bg-[#f9faf6] p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 break-words font-bold text-[#24452f]">{round.round_name}</p>
            <span className="shrink-0 rounded-full bg-[#e2eddf] px-2.5 py-1 text-xs font-bold text-[#2f7048]">
              {round.closed_at ? "จบรอบแล้ว" : `${round.hole_count} หลุม`}
            </span>
          </div>
          <p className="mt-1 break-words text-sm text-gray-600">{round.course_name} · {formatDate(round.play_date)}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <a data-golf-button={round.closed_at ? "secondary" : "primary"} href={`/start-round/${round.id}`}
              className={`inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold ${round.closed_at ? "border border-green-200 bg-white text-green-800" : "bg-[#2f7048] text-white"}`}>
              {round.closed_at ? "ดูสกอร์การ์ด →" : "จดคะแนน →"}
            </a>
            {!round.closed_at && <button data-golf-button="danger-soft" type="button"
              onClick={() => onDelete(round)} disabled={deletingRoundId === round.id}
              className="min-h-10 rounded-lg px-3 text-xs font-semibold text-red-700 disabled:opacity-50">
              {deletingRoundId === round.id ? "กำลังลบ..." : "ลบรอบ"}
            </button>}
          </div>
        </div>)}
    </div>
    {ready && !result.error && (view === "active" && !expanded ? result.more &&
      <button data-golf-button="text" type="button" onClick={() => setExpanded(true)}
        className="mt-3 w-full rounded-lg p-2 text-sm font-bold text-[#2f7048]">
        ดูรอบที่ยังไม่จบทั้งหมด ({activeCount}) →
      </button>
      : (page > 0 || result.more || expanded) && <div className="mt-3 flex flex-wrap justify-center gap-2">
        {expanded && <button data-golf-button="secondary" type="button" onClick={() => { setExpanded(false); setPage(0); }}
          className="min-h-10 rounded-xl px-3 text-sm">แสดง 3 รอบล่าสุด</button>}
        {page > 0 && <button data-golf-button="secondary" type="button" onClick={() => setPage((n) => n - 1)}
          className="min-h-10 rounded-xl px-3 text-sm">← ก่อนหน้า</button>}
        {result.more && <button data-golf-button="secondary" type="button" onClick={() => setPage((n) => n + 1)}
          className="min-h-10 rounded-xl px-3 text-sm">{view === "history" ? "ดูรอบเก่ากว่านี้ →" : "หน้าถัดไป →"}</button>}
      </div>)}
  </>;
}


export default function StartRoundPage() {
  const router = useRouter();
  const [currentUserId, setCurrentUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deletingRoundId, setDeletingRoundId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const [roundListVersion, setRoundListVersion] = useState(0);

  // ข้อมูลรอบ
  const [myName, setMyName] = useState("ฉัน");
  const [roundName, setRoundName] = useState("");
  const [playDate, setPlayDate] = useState("");
  const [guests, setGuests] = useState<string[]>([]);
  const [guestInput, setGuestInput] = useState("");

  // ระบบค้นหาสนามและเลือก Layout
  const [courseSearch, setCourseSearch] = useState("");
  const [courseResults, setCourseResults] = useState<GolfCourse[]>([]);
  const [selectedGolfCourse, setSelectedGolfCourse] =
    useState<GolfCourse | null>(null);
  const [courseLayouts, setCourseLayouts] = useState<GolfCourseLayout[]>([]);
  const [selectedLayoutIds, setSelectedLayoutIds] = useState<string[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingLayouts, setLoadingLayouts] = useState(false);
  const [showCourseResults, setShowCourseResults] = useState(false);
  const [courseError, setCourseError] = useState("");


  useEffect(() => {
    async function init() {
      setLoading(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      setCurrentUserId(user.id);

      const { data: profile } = await supabase
        .from("profiles")
        .select("nickname, first_name")
        .eq("id", user.id)
        .maybeSingle();

      const defaultName = sharedPlayerName(profile?.nickname, profile?.first_name, "ฉัน");
      setMyName(defaultName);

      setPlayDate(getTodayLocalDate());

      const dateStr = new Date().toLocaleDateString("th-TH", {
        day: "numeric",
        month: "short",
      });
      setRoundName(`ออกรอบ ${dateStr}`);

      setLoading(false);
    }

    init();
  }, [router]);

  // ค้นหาสนามเมื่อพิมพ์
  useEffect(() => {
    if (selectedGolfCourse) {
      setCourseResults([]);
      return;
    }

    const keyword = courseSearch.trim();
    if (keyword.length < 2) {
      setCourseResults([]);
      setShowCourseResults(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLoadingCourses(true);

      const { data, error } = await supabase
        .from("golf_courses")
        .select("id, course_name, province")
        .ilike("course_name", `%${keyword}%`)
        .order("course_name", { ascending: true })
        .limit(10);

      if (error) {
        setMessage("ค้นหาสนามไม่สำเร็จ: " + error.message);
        setCourseResults([]);
      } else {
        setCourseResults((data || []) as GolfCourse[]);
      }

      setLoadingCourses(false);
      setShowCourseResults(true);
    }, 350);

    return () => clearTimeout(timer);
  }, [courseSearch, selectedGolfCourse]);

  const selectedLayouts = selectedLayoutIds
    .map((id) => courseLayouts.find((layout) => layout.id === id))
    .filter((layout): layout is GolfCourseLayout => Boolean(layout));

  const totalHoleCount = selectedLayouts.reduce(
    (total, layout) => total + layout.hole_count,
    0
  );

  const validHoleCount = [9, 18, 27, 36].includes(totalHoleCount);

  function resetCourseSelection() {
    setCourseSearch("");
    setCourseResults([]);
    setSelectedGolfCourse(null);
    setCourseLayouts([]);
    setSelectedLayoutIds([]);
    setCourseError("");
    setShowCourseResults(false);
  }

  async function selectGolfCourse(course: GolfCourse) {
    setSelectedGolfCourse(course);
    setCourseSearch(course.course_name);
    setCourseResults([]);
    setSelectedLayoutIds([]);
    setCourseLayouts([]);
    setShowCourseResults(false);
    setCourseError("");
    setLoadingLayouts(true);

    const { data, error } = await supabase
      .from("golf_course_layouts")
      .select("id, golf_course_id, layout_name, hole_count, hole_pars")
      .eq("golf_course_id", course.id)
      .order("layout_name", { ascending: true });

    if (error) {
      setMessage("โหลดคอร์สสนามไม่สำเร็จ: " + error.message);
    } else {
      const loaded = (data || []) as GolfCourseLayout[];
      setCourseLayouts(loaded);
      if (loaded.length === 2) {
        setSelectedLayoutIds([loaded[0].id, loaded[1].id]);
      } else if (loaded.length === 1) {
        setSelectedLayoutIds([loaded[0].id]);
      }
    }

    setLoadingLayouts(false);
  }

  function addLayout(layoutId: string) {
    if (!layoutId) return;
    setSelectedLayoutIds((current) =>
      current.includes(layoutId) ? current : [...current, layoutId]
    );
    setCourseError("");
  }

  function removeLayout(index: number) {
    setSelectedLayoutIds((current) => current.filter((_, i) => i !== index));
  }

  function moveLayout(index: number, direction: -1 | 1) {
    setSelectedLayoutIds((current) => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function addGuest() {
    const trimmed = guestInput.trim();
    if (!trimmed) return;
    if (guests.length >= 5) {
      setMessage("เพิ่มเพื่อนร่วมก๊วนได้สูงสุด 5 คน");
      return;
    }
    setGuests([...guests, trimmed]);
    setGuestInput("");
    setMessage("");
  }

  function removeGuest(index: number) {
    setGuests(guests.filter((_, i) => i !== index));
  }

  async function deleteCasualRound(round: CasualRound) {
    const confirmed = window.confirm(
      `ยืนยันลบรอบ "${round.round_name}" สนาม ${round.course_name} หรือไม่?\n\nคะแนนของรอบนี้จะถูกลบด้วย`
    );

    if (!confirmed) return;

    setDeletingRoundId(round.id);
    setMessage("");

    const { data, error } = await supabase
      .from("casual_rounds")
      .delete()
      .eq("id", round.id)
      .eq("user_id", currentUserId)
      .is("closed_at", null)
      .select("id")
      .maybeSingle();

    if (error || !data) {
      setMessage(`ลบรอบไม่สำเร็จ: ${error?.message || "รอบนี้จบแล้วหรือถูกลบไปแล้ว"}`);
      setRoundListVersion(v => v+1);
    } else {
      setRoundListVersion(v => v+1);
      setMessage(`ลบรอบ "${round.round_name}" เรียบร้อยแล้ว`);
    }

    setDeletingRoundId(null);
  }

  async function handleCreateRound(e: React.FormEvent) {
    e.preventDefault();
    setCourseError("");
    setMessage("");

    if (!selectedGolfCourse) {
      setCourseError("กรุณาค้นหาและเลือกสนามกอล์ฟ");
      return;
    }
    if (courseLayouts.length === 0) {
      setCourseError("สนามนี้ยังไม่มีข้อมูลคอร์ส กรุณาเลือกสนามอื่น");
      return;
    }
    if (selectedLayoutIds.length === 0) {
      setCourseError("กรุณาเลือกคอร์สอย่างน้อย 1 ชุด");
      return;
    }
    if (!validHoleCount) {
      setCourseError(
        `จำนวนหลุมรวมตอนนี้ ${totalHoleCount} หลุม ต้องเป็น 9, 18, 27 หรือ 36 หลุมเท่านั้น`
      );
      return;
    }

    setCreating(true);

    const displayCourseName =
      `${selectedGolfCourse.course_name} - ` +
      selectedLayouts.map((layout) => layout.layout_name).join(" → ");

    const finalPars: number[] = [];
    selectedLayouts.forEach((layout) => {
      for (let i = 0; i < layout.hole_count; i++) {
        finalPars.push(Number(layout.hole_pars?.[i] ?? 4));
      }
    });

    const effectiveDate = playDate || getTodayLocalDate();

    const { data: newRound, error: roundError } = await supabase
      .from("casual_rounds")
      .insert({
        user_id: currentUserId,
        round_name: roundName.trim() || `ออกรอบ ${effectiveDate}`,
        course_name: displayCourseName,
        play_date: effectiveDate,
        hole_count: totalHoleCount,
        hole_pars: finalPars,
      })
      .select("id")
      .single();

    if (roundError || !newRound) {
      setMessage(`สร้างรอบไม่สำเร็จ: ${roundError?.message}`);
      setCreating(false);
      return;
    }

    const playersToInsert = [
      {
        round_id: newRound.id,
        player_name: myName.trim() || "ฉัน",
        is_me: true,
        sort_order: 0,
      },
      ...guests.map((gName, idx) => ({
        round_id: newRound.id,
        player_name: gName,
        is_me: false,
        sort_order: idx + 1,
      })),
    ];

    const { error: playerError } = await supabase
      .from("casual_round_players")
      .insert(playersToInsert);

    if (playerError) {
      setMessage(`เพิ่มรายชื่อผู้เล่นไม่สำเร็จ: ${playerError.message}`);
      setCreating(false);
      return;
    }

    router.push(`/start-round/${newRound.id}`);
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-6 text-center text-[#24452f]">
        กำลังโหลดข้อมูล...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-xl space-y-5">
        <button data-golf-button="secondary"
          type="button"
          onClick={() => router.push("/")}
          className="inline-flex items-center gap-2 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048] transition hover:bg-[#d5e6d2]"
        >
          <span className="text-lg">←</span>
          กลับหน้าหลัก
        </button>

        <section className="rounded-3xl border border-[#e2eddf] bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-bold text-[#24452f]">📋 รอบที่บันทึกไว้</h2>
          <CasualRoundList userId={currentUserId} version={roundListVersion} deletingRoundId={deletingRoundId}
            onDelete={deleteCasualRound} formatDate={date => new Date(date+"T00:00:00").toLocaleDateString("th-TH")} />
        </section>

        <section className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
          <h1 className="text-xl font-bold text-[#24452f]">
            🏌️ เริ่มออกรอบ (ไม่ต้องเข้าก๊วน)
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            เลือกสนามและคอร์สเหมือนหน้ากลุ่ม สถิติของคุณจะรวมเข้า Profile อัตโนมัติ
          </p>

          {message && (
            <div className="mt-3 rounded-xl bg-[#eef5eb] p-3 text-sm font-medium text-[#2f7048]">
              {message}
            </div>
          )}

          <form onSubmit={handleCreateRound} className="mt-5 space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-semibold">
                ชื่อรอบ
              </label>
              <input
                type="text"
                value={roundName}
                onChange={(e) => setRoundName(e.target.value)}
                placeholder="เช่น ออกรอบชิลๆ ตอนเช้า"
                className="w-full rounded-xl border border-gray-200 p-3 text-sm outline-none focus:border-[#2f7048]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold">
                วันที่ออกรอบ
              </label>
              <input
                type="date"
                value={playDate}
                onChange={(e) => setPlayDate(e.target.value)}
                className="w-full rounded-xl border border-gray-200 p-3 text-sm outline-none focus:border-[#2f7048]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-sm font-semibold">สนามกอล์ฟ *</label>
                {selectedGolfCourse ? (
                  <button data-golf-button="text"
                    type="button"
                    onClick={resetCourseSelection}
                    className="text-xs font-semibold text-[#2f7048] hover:underline"
                  >
                    เปลี่ยนสนาม
                  </button>
                ) : null}
              </div>

              <div className="relative">
                <input
                  type="text"
                  value={courseSearch}
                  readOnly={Boolean(selectedGolfCourse)}
                  onChange={(e) => {
                    setCourseSearch(e.target.value);
                    setCourseError("");
                  }}
                  placeholder="พิมพ์ชื่อสนามอย่างน้อย 2 ตัวอักษร..."
                  className={`w-full rounded-xl border p-3 text-sm outline-none ${
                    selectedGolfCourse
                      ? "border-[#2f7048] bg-[#f4f9f2] font-semibold text-[#24452f]"
                      : "border-gray-200 focus:border-[#2f7048]"
                  }`}
                />

                {loadingCourses && (
                  <p className="mt-1 text-xs text-gray-400">กำลังค้นหาสนาม...</p>
                )}

                {showCourseResults && !selectedGolfCourse && (
                  <div className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-md">
                    {courseResults.length === 0 ? (
                      <div className="p-3 text-center text-xs text-gray-500">
                        ไม่พบสนาม &quot;{courseSearch}&quot;
                      </div>
                    ) : (
                      courseResults.map((course) => (
                        <button data-golf-button="option"
                          key={course.id}
                          type="button"
                          onClick={() => selectGolfCourse(course)}
                          className="block w-full border-b border-gray-50 px-3.5 py-2.5 text-left text-sm transition last:border-b-0 hover:bg-[#f4f9f2]"
                        >
                          <span className="font-semibold text-[#24452f]">
                            {course.course_name}
                          </span>
                          {course.province && (
                            <span className="ml-2 text-xs text-gray-400">
                              ({course.province})
                            </span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {courseError && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {courseError}
                </p>
              )}
            </div>

            {selectedGolfCourse && (
              <div className="space-y-3 rounded-2xl border border-[#e2eddf] bg-[#f9faf6] p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-[#24452f]">
                    เลือกคอร์สและลำดับการเล่น
                  </p>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                      validHoleCount
                        ? "bg-[#e2eddf] text-[#2f7048]"
                        : "bg-red-50 text-red-600"
                    }`}
                  >
                    รวม {totalHoleCount} หลุม
                  </span>
                </div>

                {loadingLayouts ? (
                  <p className="text-xs text-gray-400">กำลังโหลดคอร์ส...</p>
                ) : courseLayouts.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    สนามนี้ยังไม่มีคอร์ส กรุณาเลือกสนามอื่น
                  </p>
                ) : (
                  <>
                    <select
                      value=""
                      onChange={(e) => addLayout(e.target.value)}
                      className="w-full rounded-xl border border-gray-200 bg-white p-2.5 text-sm outline-none"
                    >
                      <option value="">+ เพิ่มคอร์สเข้าลำดับการเล่น...</option>
                      {courseLayouts.map((layout) => (
                        <option
                          key={layout.id}
                          value={layout.id}
                          disabled={selectedLayoutIds.includes(layout.id)}
                        >
                          {layout.layout_name} ({layout.hole_count} หลุม)
                        </option>
                      ))}
                    </select>

                    {selectedLayouts.length > 0 && (
                      <div className="space-y-2">
                        {selectedLayouts.map((layout, idx) => (
                          <div
                            key={`${layout.id}-${idx}`}
                            className="flex items-center justify-between rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
                          >
                            <span className="font-semibold text-[#24452f]">
                              {idx + 1}. {layout.layout_name}{" "}
                              <span className="text-xs font-normal text-gray-500">
                                ({layout.hole_count} หลุม)
                              </span>
                            </span>

                            <div className="flex items-center gap-1">
                              <button data-golf-button="icon"
                                type="button"
                                onClick={() => moveLayout(idx, -1)}
                                disabled={idx === 0}
                                className="rounded bg-gray-100 px-2 py-1 text-xs font-bold disabled:opacity-30"
                              >
                                ↑
                              </button>
                              <button data-golf-button="icon"
                                type="button"
                                onClick={() => moveLayout(idx, 1)}
                                disabled={idx === selectedLayouts.length - 1}
                                className="rounded bg-gray-100 px-2 py-1 text-xs font-bold disabled:opacity-30"
                              >
                                ↓
                              </button>
                              <button data-golf-button="icon-danger"
                                type="button"
                                onClick={() => removeLayout(idx)}
                                className="rounded bg-red-50 px-2 py-1 text-xs font-bold text-red-600"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="rounded-2xl border border-[#e2eddf] bg-[#f9faf6] p-4">
              <label className="mb-2 block text-sm font-bold text-[#24452f]">
                ผู้เล่น (สถิติและ EXP นับเฉพาะบัญชีของคุณ ไม่รวม Guest)
              </label>

              <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#cce0c8] bg-white p-2.5">
                <span className="rounded-lg bg-[#2f7048] px-2 py-1 text-xs font-bold text-white">
                  ตัวฉัน
                </span>
                <input
                  type="text"
                  value={myName}
                  onChange={(e) => setMyName(e.target.value)}
                  className="w-full text-sm font-semibold text-[#24452f] outline-none"
                />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="พิมพ์ชื่อ Guest (ถ้ามี)..."
                  value={guestInput}
                  onChange={(e) => setGuestInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addGuest();
                    }
                  }}
                  className="flex-1 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#2f7048]"
                />
                <button data-golf-button="primary"
                  type="button"
                  onClick={addGuest}
                  className="rounded-xl bg-[#2f7048] px-4 py-2 text-sm font-bold text-white"
                >
                  + เพิ่ม
                </button>
              </div>

              {guests.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {guests.map((g, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-semibold text-gray-700"
                    >
                      {g} (Guest)
                      <button data-golf-button="icon-danger"
                        type="button"
                        onClick={() => removeGuest(idx)}
                        className="text-red-500 hover:text-red-700"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button data-golf-button="primary"
              type="submit"
              disabled={creating}
              className="w-full rounded-xl bg-[#2f7048] py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-[#245b39] disabled:opacity-50"
            >
              {creating ? "กำลังเปิดการ์ด..." : "⛳ เริ่มจดคะแนนเลย"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}