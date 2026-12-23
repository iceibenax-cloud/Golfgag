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

export default function StartRoundPage() {
  const router = useRouter();
  const [currentUserId, setCurrentUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deletingRoundId, setDeletingRoundId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const [pastRounds, setPastRounds] = useState<CasualRound[]>([]);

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

      const { data: rounds } = await supabase
        .from("casual_rounds")
        .select("id, round_name, course_name, play_date, hole_count")
        .eq("user_id", user.id)
        .order("play_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(10);

      setPastRounds(rounds || []);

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

    const { error } = await supabase
      .from("casual_rounds")
      .delete()
      .eq("id", round.id)
      .eq("user_id", currentUserId);

    if (error) {
      setMessage(`ลบรอบไม่สำเร็จ: ${error.message}`);
    } else {
      setPastRounds((current) =>
        current.filter((item) => item.id !== round.id)
      );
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

        {pastRounds.length > 0 && (
          <section className="rounded-3xl border border-[#e2eddf] bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-bold text-[#24452f]">
              📋 รอบที่เคยบันทึกไว้
            </h2>
            <div className="space-y-2.5">
              {pastRounds.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[#e5ecdf] bg-[#f9faf6] p-3.5 transition hover:border-[#2f7048]"
                >
                  <div
                    onClick={() => router.push(`/start-round/${r.id}`)}
                    className="min-w-0 flex-1 cursor-pointer"
                  >
                    <p className="truncate font-bold text-[#24452f]">
                      {r.round_name}
                    </p>
                    <p className="truncate text-xs text-gray-600">
                      📍 {r.course_name} · {r.hole_count} หลุม
                    </p>
                    <p className="text-[11px] text-gray-400">📅 {r.play_date}</p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <button data-golf-button="primary"
                      type="button"
                      onClick={() => router.push(`/start-round/${r.id}`)}
                      className="rounded-xl bg-[#2f7048] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#245b39]"
                    >
                      เปิดการ์ด →
                    </button>

                    <button data-golf-button="danger-soft"
                      type="button"
                      onClick={() => deleteCasualRound(r)}
                      disabled={deletingRoundId === r.id}
                      className="rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-50"
                    >
                      {deletingRoundId === r.id ? "กำลังลบ..." : "🗑 ลบรอบ"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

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
                ผู้เล่น (คุณจดคะแนนให้ทุกคนได้ แต่สถิติเข้า Profile เฉพาะตัวคุณ)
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
                  placeholder="พิมพ์ชื่อเพื่อน/คนร่วมก๊วน (ถ้ามี)..."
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
                      {g}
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