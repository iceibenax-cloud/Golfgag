"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type GroupInfo = {
  id: string;
  group_no: number;
  group_name: string;
  invite_code: string;
  owner_id: string;
};

type GroupMember = {
  id: string;
  user_id: string;
  member_id: string;
  member_name: string;
  nickname?: string | null;
  full_name?: string | null;
  role: "owner" | "member";
  joined_at: string;
};

type GolfRound = {
  id: string;
  round_name: string;
  course_name: string;
  play_date: string;
  hole_count: number;
  round_type: "solo" | "group";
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
const roundFields = "id, round_name, course_name, play_date, hole_count, round_type, created_at, closed_at";

function GroupRoundList({ groupId, version, isOwner, deletingRoundId, onDelete, formatDate }: {
  groupId: string;
  version: number;
  isOwner: boolean;
  deletingRoundId: string | null;
  onDelete: (round: GolfRound) => void;
  formatDate: (date: string) => string;
}) {
  const [view, setView] = useState<"active" | "history">("active");
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const size = view === "active" && !expanded ? 3 : pageSize;
  const key = JSON.stringify([groupId, view, query, page, version, retry, size]);
  const [result, setResult] = useState<{ key: string; rounds: GolfRound[]; more: boolean; error: boolean } | null>(null);
  const [activeCount, setActiveCount] = useState<number | null>(null);
  const ready = result?.key === key;
  const rounds = ready ? result.rounds : [];

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const offset = page * size;
        const response = view === "active"
          ? await supabase.from("golf_rounds").select(roundFields, { count: "exact" })
            .eq("group_id", groupId).is("closed_at", null)
            .order("play_date", { ascending: false }).order("created_at", { ascending: false })
            .order("id", { ascending: false }).range(offset, offset + size - 1)
          : await supabase.rpc("list_golf_group_round_history", {
            p_group_id: groupId, p_query: query.trim(), p_offset: offset,
          });
        if (!current) return;
        if (response.error) throw response.error;
        const rows = (response.data ?? []) as GolfRound[];
        if (view === "active" && response.count !== null) setActiveCount(response.count);
        const more = view === "active" ? (response.count ?? 0) > offset + size : rows.length > size;
        setResult({ key, rounds: rows.slice(0, size), more, error: false });
      } catch {
        if (current) setResult({ key, rounds: [], more: false, error: true });
      }
    }, view === "history" && query ? 220 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [groupId, key, page, query, size, view]);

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
            <a data-golf-button={round.closed_at ? "secondary" : "primary"} href={`/group/${groupId}/round/${round.id}`}
              className={`inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold ${round.closed_at ? "border border-green-200 bg-white text-green-800" : "bg-[#2f7048] text-white"}`}>
              {round.closed_at ? "ดูสกอร์การ์ด →" : "จดคะแนน →"}
            </a>
            {isOwner && !round.closed_at && <button data-golf-button="danger-soft" type="button"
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

export default function GroupDetailClient({
  groupId,
}: {
  groupId: string;
}) {
  const [group, setGroup] = useState<GroupInfo | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [roundListVersion, setRoundListVersion] = useState(0);
  const [currentUserId, setCurrentUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingRoundId, setDeletingRoundId] = useState<string | null>(null);

  const [showInvite, setShowInvite] = useState(false);
  const [copied, setCopied] = useState(false);

  const [showCreateRound, setShowCreateRound] = useState(false);
  const [creatingRound, setCreatingRound] = useState(false);
  const [roundType, setRoundType] = useState<"solo" | "group">("group");
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [roundName, setRoundName] = useState("");
  const [playDate, setPlayDate] = useState(getTodayLocalDate());

  const [roundNameError, setRoundNameError] = useState("");
  const [courseNameError, setCourseNameError] = useState("");

  // ระบบค้นหาสนาม
  const [courseSearch, setCourseSearch] = useState("");
  const [courseResults, setCourseResults] = useState<GolfCourse[]>([]);
  const [selectedGolfCourse, setSelectedGolfCourse] =
    useState<GolfCourse | null>(null);

  const [courseLayouts, setCourseLayouts] = useState<GolfCourseLayout[]>([]);
  const [selectedLayoutIds, setSelectedLayoutIds] = useState<string[]>([]);

  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingLayouts, setLoadingLayouts] = useState(false);
  const [showCourseResults, setShowCourseResults] = useState(false);

  // ระบบเพิ่มสนามใหม่
  const [showAddCourse, setShowAddCourse] = useState(false);
  const [newCourseName, setNewCourseName] = useState("");
  const [newCourseProvince, setNewCourseProvince] = useState("");
  const [newLayoutName, setNewLayoutName] = useState("");
  const [newLayoutHoleCount, setNewLayoutHoleCount] = useState("9");
  const [addingCourse, setAddingCourse] = useState(false);

  useEffect(() => {
    async function loadGroup() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        window.location.href = "/login";
        return;
      }

      setCurrentUserId(user.id);

      const { data: groupData, error: groupError } = await supabase
        .from("golf_groups")
        .select("id, group_no, group_name, invite_code, owner_id")
        .eq("id", groupId)
        .single();

      if (groupError) {
        setMessage("โหลดข้อมูลกลุ่มไม่สำเร็จ: " + groupError.message);
        setLoading(false);
        return;
      }

      setGroup(groupData as GroupInfo);

      const { data: memberData, error: memberError } = await supabase
        .from("golf_group_members")
        .select("id, user_id, member_id, member_name, role, joined_at")
        .eq("group_id", groupId)
        .order("member_id", { ascending: true });

      if (memberError) {
        setMessage("โหลดรายชื่อสมาชิกไม่สำเร็จ: " + memberError.message);
      } else {
       const { data: nameData, error: nameError } =
  await supabase.rpc("get_group_player_names", {
    p_group_id: groupId,
  });

if (nameError) {
  console.warn("โหลดชื่อเล่นไม่สำเร็จ:", nameError.message);
}

const nameMap = new Map<
  string,
  { nickname: string | null; full_name: string | null }
>();

for (const item of nameData || []) {
  nameMap.set(item.user_id, {
    nickname: item.nickname,
    full_name: item.full_name,
  });
}

setMembers(
  ((memberData || []) as GroupMember[]).map((member) => ({
    ...member,
    nickname: nameMap.get(member.user_id)?.nickname ?? null,
    full_name:
      nameMap.get(member.user_id)?.full_name ||
      member.member_name,
  }))
);
      }

      setLoading(false);
    }

    loadGroup();
  }, [groupId]);

  // ค้นหาสนามเมื่อพิมพ์
  useEffect(() => {
    if (!showCreateRound || selectedGolfCourse) {
      setCourseResults([]);
      return;
    }

    const keyword = courseSearch.trim();

    if (keyword.length < 2) {
      setCourseResults([]);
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
  }, [courseSearch, selectedGolfCourse, showCreateRound]);

  const isOwner = group?.owner_id === currentUserId;

  // คำนวณจำนวนหลุมจาก Layout ที่เลือก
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
    setCourseNameError("");
    setShowCourseResults(false);
  }

  async function selectGolfCourse(course: GolfCourse) {
    setSelectedGolfCourse(course);
    setCourseSearch(course.course_name);
    setCourseResults([]);
    setSelectedLayoutIds([]);
    setCourseLayouts([]);
    setShowCourseResults(false);
    setCourseNameError("");
    setLoadingLayouts(true);

    const { data, error } = await supabase
      .from("golf_course_layouts")
      .select("id, golf_course_id, layout_name, hole_count, hole_pars")
      .eq("golf_course_id", course.id)
      .order("layout_name", { ascending: true });

    if (error) {
      setMessage("โหลดคอร์สสนามไม่สำเร็จ: " + error.message);
    } else {
      setCourseLayouts((data || []) as GolfCourseLayout[]);
    }

    setLoadingLayouts(false);
  }

  function openAddCourse() {
    setNewCourseName(courseSearch.trim());
    setNewCourseProvince("");
    setNewLayoutName("");
    setNewLayoutHoleCount("9");
    setShowAddCourse(true);
    setShowCourseResults(false);
  }

  async function addNewCourse() {
    if (!newCourseName.trim()) {
      setMessage("กรุณากรอกชื่อสนาม");
      return;
    }

    if (!newLayoutName.trim()) {
      setMessage("กรุณากรอกชื่อคอร์ส เช่น Course A");
      return;
    }

    if (!currentUserId) {
      setMessage("ไม่พบข้อมูลผู้ใช้งาน");
      return;
    }

    setAddingCourse(true);
    setMessage("");

    try {
      let courseQuery = supabase
        .from("golf_courses")
        .select("id, course_name, province")
        .eq("course_name", newCourseName.trim());

      if (newCourseProvince.trim()) {
        courseQuery = courseQuery.eq("province", newCourseProvince.trim());
      } else {
        courseQuery = courseQuery.is("province", null);
      }

      const { data: existingCourse, error: findError } =
        await courseQuery.maybeSingle();

      if (findError) {
        throw new Error(findError.message);
      }

      let course = existingCourse as GolfCourse | null;

      if (!course) {
        const { data, error } = await supabase
          .from("golf_courses")
          .insert({
            course_name: newCourseName.trim(),
            province: newCourseProvince.trim() || null,
            created_by: currentUserId,
          })
          .select("id, course_name, province")
          .single();

        if (error) {
          throw new Error(error.message);
        }

        course = data as GolfCourse;
      }

      const { data: layout, error: layoutError } = await supabase
        .from("golf_course_layouts")
        .insert({
          golf_course_id: course.id,
          layout_name: newLayoutName.trim(),
          hole_count: Number(newLayoutHoleCount),
        })
        .select("id, golf_course_id, layout_name, hole_count")
        .single();

      if (layoutError) {
        if (layoutError.code === "23505") {
          throw new Error("คอร์สนี้มีอยู่แล้ว กรุณาเลือกสนามจากรายการค้นหา");
        }
        throw new Error(layoutError.message);
      }

      setShowAddCourse(false);
      setSelectedGolfCourse(course);
      setCourseSearch(course.course_name);
      setCourseLayouts([layout as GolfCourseLayout]);
      setSelectedLayoutIds([layout.id]);
      setCourseNameError("");
      setMessage("เพิ่มสนามและคอร์สเรียบร้อยแล้ว");
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "เกิดข้อผิดพลาด";
      setMessage("เพิ่มสนามไม่สำเร็จ: " + errorMessage);
    } finally {
      setAddingCourse(false);
    }
  }

  function openCreateRound() {
    setRoundType("group");
    setSelectedPlayerIds(currentUserId ? [currentUserId] : []);
    setRoundName("");
    setPlayDate(getTodayLocalDate());
    setRoundNameError("");
    resetCourseSelection();
    setMessage("");
    setShowCreateRound(true);
  }

  function changeRoundType(type: "solo" | "group") {
    setRoundType(type);
    if (type === "solo") {
      setSelectedPlayerIds(currentUserId ? [currentUserId] : []);
    }
  }

  function togglePlayer(userId: string) {
    setSelectedPlayerIds((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId]
    );
  }

  function selectAllPlayers() {
    setSelectedPlayerIds(members.map((member) => member.user_id));
  }

  function clearPlayers() {
    setSelectedPlayerIds([]);
  }

  function addLayout(layoutId: string) {
    if (!layoutId) return;

    setSelectedLayoutIds((current) => {
      if (current.includes(layoutId)) return current;
      return [...current, layoutId];
    });
  }

  function removeLayout(index: number) {
    setSelectedLayoutIds((current) =>
      current.filter((_, i) => i !== index)
    );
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

  async function deleteMember(member: GroupMember) {
    if (!isOwner) {
      setMessage("เฉพาะ Owner เท่านั้นที่ลบสมาชิกได้");
      return;
    }

    if (member.role === "owner") {
      setMessage("ไม่สามารถลบเจ้าของกลุ่มได้");
      return;
    }

    const confirmed = window.confirm(
      `ยืนยันลบสมาชิก "${member.member_name}" ออกจากกลุ่มนี้หรือไม่?`
    );

    if (!confirmed) return;

    setDeletingId(member.id);
    setMessage("");

    const { error } = await supabase
      .from("golf_group_members")
      .delete()
      .eq("id", member.id)
      .eq("group_id", groupId)
      .neq("role", "owner");

    if (error) {
      setMessage("ลบสมาชิกไม่สำเร็จ: " + error.message);
    } else {
      setMembers((currentMembers) =>
        currentMembers.filter((item) => item.id !== member.id)
      );
      setMessage(`ลบสมาชิก "${member.member_name}" เรียบร้อยแล้ว`);
    }

    setDeletingId(null);
  }

  async function deleteRound(round: GolfRound) {
    if (round.closed_at) return;
    if (!isOwner) {
      setMessage("เฉพาะ Owner เท่านั้นที่ลบรอบกอล์ฟได้");
      return;
    }

    const confirmed = window.confirm(
      `ยืนยันลบรอบ "${round.round_name}" สนาม ${round.course_name} หรือไม่?\n\nข้อมูลผู้เล่นและคะแนนของรอบนี้จะถูกลบด้วย`
    );

    if (!confirmed) return;

    setDeletingRoundId(round.id);
    setMessage("");

    try {
      const { data, error } = await supabase
        .from("golf_rounds")
        .delete()
        .eq("id", round.id)
        .eq("group_id", groupId)
        .is("closed_at", null)
        .select("id")
        .maybeSingle();

      setRoundListVersion((version) => version + 1);
      if (error || !data) {
        setMessage(error?.message.includes("ROUND_CLOSED")
          ? "จบรอบนี้แล้ว จึงลบไม่ได้"
          : "ลบรอบไม่สำเร็จ รอบอาจจบแล้วหรือไม่มีสิทธิ์ลบ");
        return;
      }

      setMessage(`ลบรอบ "${round.round_name}" เรียบร้อยแล้ว`);
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "เกิดข้อผิดพลาด";
      setMessage("ลบรอบไม่สำเร็จ: " + errorMessage);
    } finally {
      setDeletingRoundId(null);
    }
  }

  async function copyInviteCode() {
    if (!group?.invite_code) return;

    try {
      await navigator.clipboard.writeText(group.invite_code);
      setCopied(true);
    } catch {
      setMessage("คัดลอกรหัสไม่สำเร็จ กรุณาคัดลอกรหัสด้วยตนเอง");
    }
  }

  async function createRound() {
    setRoundNameError("");
    setCourseNameError("");
    setMessage("");

    let hasError = false;

    if (!roundName.trim()) {
      setRoundNameError("กรุณากรอกชื่อรอบกอล์ฟ");
      hasError = true;
    }

    if (!selectedGolfCourse) {
      setCourseNameError("กรุณาค้นหาและเลือกสนามกอล์ฟ");
      hasError = true;
    } else if (courseLayouts.length === 0) {
      setCourseNameError("สนามนี้ยังไม่มีข้อมูลคอร์ส กรุณาเพิ่มคอร์สก่อน");
      hasError = true;
    } else if (selectedLayoutIds.length === 0) {
      setCourseNameError("กรุณาเลือกคอร์สอย่างน้อย 1 ชุด");
      hasError = true;
    }

    if (hasError) return;

    if (!currentUserId) {
      setMessage("ไม่พบข้อมูลผู้ใช้งาน กรุณาเข้าสู่ระบบใหม่");
      return;
    }

    if (!playDate) {
      setMessage("กรุณาเลือกวันที่ออกรอบ");
      return;
    }

    const effectivePlayerIds =
      roundType === "solo"
        ? currentUserId
          ? [currentUserId]
          : []
        : selectedPlayerIds;

    if (effectivePlayerIds.length === 0) {
      setMessage("กรุณาเลือกผู้เล่นอย่างน้อย 1 คน");
      return;
    }

    if (roundType === "solo" && effectivePlayerIds.length !== 1) {
      setMessage("การออกรอบคนเดียวต้องมีผู้เล่นเพียง 1 คน");
      return;
    }

    if (!validHoleCount) {
      setCourseNameError(
        `จำนวนหลุมรวมตอนนี้ ${totalHoleCount} หลุม ต้องเป็น 9, 18, 27 หรือ 36 หลุมเท่านั้น`
      );
      return;
    }

    if (selectedLayouts.length !== selectedLayoutIds.length) {
      setMessage("พบข้อมูลคอร์สไม่ถูกต้อง กรุณาเลือกคอร์สใหม่");
      return;
    }

    if (!selectedGolfCourse) {
      setMessage("กรุณาเลือกสนาม");
      return;
    }

    const displayCourseName =
      `${selectedGolfCourse.course_name} - ` +
      selectedLayouts.map((layout) => layout.layout_name).join(" → ");

    setCreatingRound(true);

    try {
      // 1. สร้างรอบกอล์ฟ
      const { data: roundData, error: roundError } = await supabase
        .from("golf_rounds")
        .insert({
          group_id: groupId,
          round_name: roundName.trim(),
          course_name: displayCourseName,
          golf_course_id: selectedGolfCourse.id,
          golf_course_layout_id: selectedLayouts[0].id,
          play_date: playDate,
          hole_count: totalHoleCount,
          round_type: roundType,
          created_by: currentUserId,
        })
        .select(
          "id, round_name, course_name, play_date, hole_count, round_type, created_at"
        )
        .single();

      if (roundError) {
        throw new Error("สร้างรอบไม่สำเร็จ: " + roundError.message);
      }

      // 2. บันทึก Layout ตามลำดับการเล่น
      const layoutRows = selectedLayouts.map((layout, index) => ({
        round_id: roundData.id,
        golf_course_layout_id: layout.id,
        play_order: index + 1,
      }));

      const { error: layoutError } = await supabase
        .from("golf_round_layouts")
        .insert(layoutRows);

      if (layoutError) {
        await supabase
          .from("golf_rounds")
          .delete()
          .eq("id", roundData.id);

        throw new Error(
          "บันทึกลำดับคอร์สไม่สำเร็จ: " + layoutError.message
        );
      }

      // 3. เพิ่มผู้เล่น (ถ้าเป็น solo บังคับเฉพาะตัวผู้สร้างเอง)
      const selectedMembers =
        roundType === "solo"
          ? members.filter((member) => member.user_id === currentUserId)
          : members.filter((member) =>
              effectivePlayerIds.includes(member.user_id)
            );

      if (selectedMembers.length === 0) {
        await supabase
          .from("golf_rounds")
          .delete()
          .eq("id", roundData.id);

        throw new Error("ไม่พบรายชื่อผู้เล่นที่เลือก");
      }

      const playerRows = selectedMembers.map((member) => ({
        round_id: roundData.id,
        user_id: member.user_id,
        member_name: member.member_name || "ไม่ระบุชื่อ",
      }));

      const { error: playerError } = await supabase
        .from("golf_round_players")
        .upsert(playerRows, {
          onConflict: "round_id,user_id",
          ignoreDuplicates: true,
        });

      if (playerError) {
        await supabase
          .from("golf_rounds")
          .delete()
          .eq("id", roundData.id);

        throw new Error(
          "เพิ่มผู้เล่นไม่สำเร็จ: " + playerError.message
        );
      }

      setRoundListVersion((version) => version + 1);
      setShowCreateRound(false);
      setMessage(
        `สร้างรอบเรียบร้อยแล้ว ${totalHoleCount} หลุม มีผู้เล่น ${selectedMembers.length} คน`
      );
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ";
      setMessage("สร้างรอบไม่สำเร็จ: " + errorMessage);
    } finally {
      setCreatingRound(false);
    }
  }

  function getInitial(name: string) {
    return name?.trim().charAt(0) || "?";
  }

  function formatDate(date: string) {
    return new Date(date + "T00:00:00").toLocaleDateString("th-TH", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-8 text-center text-[#24452f]">
        กำลังโหลดข้อมูลกลุ่ม...
      </main>
    );
  }

  if (!group) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-8 text-center text-red-600">
        {message || "ไม่พบข้อมูลกลุ่ม"}
        <button data-golf-button="secondary"
          onClick={() => (window.location.href = "/")}
          className="mx-auto mt-6 inline-flex items-center gap-2 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048]"
        >
          ← กลับหน้าหลัก
        </button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">
        <button data-golf-button="secondary"
          onClick={() => (window.location.href = "/")}
          className="inline-flex items-center gap-2 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048] transition hover:bg-[#d5e6d2]"
        >
          <span className="text-lg">←</span>
          กลับหน้าหลัก
        </button>

        <section className="rounded-3xl bg-[#2f7048] p-6 text-white">
          <p className="text-sm text-green-100">GROUP NO.</p>
          <p className="text-2xl font-bold tracking-widest">
            {String(group.group_no).padStart(6, "0")}
          </p>
          <h1 className="mt-4 text-2xl font-bold">{group.group_name}</h1>

          <div className="mt-5 rounded-2xl bg-white/10 p-4">
            <p className="text-sm text-green-100">รหัสเชิญเข้ากลุ่ม</p>
            <p className="mt-1 text-2xl font-bold tracking-[0.2em]">
              {group.invite_code}
            </p>
          </div>

          <p className="mt-4 text-sm text-green-100">
            {isOwner ? "👑 คุณเป็นเจ้าของกลุ่ม" : "⛳ คุณเป็นสมาชิกกลุ่ม"}
          </p>
        </section>

        {isOwner && (
          <button data-golf-button="primary"
            type="button"
            onClick={() => {
              setShowInvite(true);
              setCopied(false);
              setMessage("");
            }}
            className="w-full rounded-2xl bg-[#2f7048] px-5 py-4 text-left font-semibold text-white shadow-sm transition hover:bg-[#245b39]"
          >
            <span className="text-xl">＋</span>
            <span className="ml-2">เพิ่มสมาชิกเข้ากลุ่ม</span>
            <span className="float-right">→</span>
          </button>
        )}

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">🏌️ รอบกอล์ฟ</h2>
              <p className="mt-1 text-sm text-gray-500">
                จดคะแนนและดูรอบที่ผ่านมา
              </p>
            </div>

            <button data-golf-button="primary"
              type="button"
              onClick={openCreateRound}
              className="shrink-0 rounded-xl bg-[#2f7048] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#245b39]"
            >
              ＋ สร้างรอบ
            </button>
          </div>

          <GroupRoundList groupId={groupId} version={roundListVersion} isOwner={isOwner}
            deletingRoundId={deletingRoundId} onDelete={deleteRound} formatDate={formatDate} />
        </section>

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold">สมาชิกในกลุ่ม</h2>
              <p className="mt-1 text-sm text-gray-500">
                {isOwner
                  ? "คุณสามารถจัดการสมาชิกในกลุ่มได้"
                  : "รายชื่อผู้เล่นทั้งหมด"}
              </p>
            </div>

            <span className="rounded-full bg-[#e6efe4] px-4 py-2 text-sm font-bold">
              {members.length}/80 คน
            </span>
          </div>

          {members.length === 0 ? (
            <p className="text-sm text-gray-500">ยังไม่มีสมาชิกในกลุ่ม</p>
          ) : (
            <div className="space-y-3">
              {members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center gap-3 rounded-2xl bg-[#f5f7ef] p-4"
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#dcebdc] text-xl font-bold text-[#2f7048]">
                    {getInitial(
  member.nickname ||
  member.full_name ||
  member.member_name
)}
                  </div>

                  <div className="min-w-0 flex-1">
                 <p className="truncate font-bold text-[#2f7048]">
  {member.nickname ||
    member.full_name ||
    member.member_name ||
    "ไม่ระบุชื่อ"}
</p>

{member.nickname && (
  <p className="mt-0.5 text-xs text-gray-500">
    {member.full_name || member.member_name}
  </p>
)}
                    <p className="mt-1 text-xs text-gray-500">
                      Member ID: {member.member_id}
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      เข้าร่วม {formatDate(member.joined_at)}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        member.role === "owner"
                          ? "bg-[#2f7048] text-white"
                          : "bg-white text-[#24452f]"
                      }`}
                    >
                      {member.role === "owner" ? "Owner" : "Member"}
                    </span>

                    {isOwner && member.role !== "owner" && (
                      <button data-golf-button="danger-soft"
                        type="button"
                        onClick={() => deleteMember(member)}
                        disabled={deletingId === member.id}
                        className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-50"
                      >
                        {deletingId === member.id ? "กำลังลบ..." : "🗑 ลบ"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {message && (
          <p
            className={`rounded-xl bg-white p-4 text-center text-sm ${
              message.includes("ไม่สำเร็จ") ||
              message.includes("ไม่สามารถ")
                ? "text-red-600"
                : "text-[#2f7048]"
            }`}
          >
            {message}
          </p>
        )}

        {showCreateRound && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 px-4 py-6">
            <div className="my-auto w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
              <div className="text-center">
                <div className="text-4xl">⛳</div>
                <h2 className="mt-3 text-xl font-bold">สร้างรอบกอล์ฟ</h2>
                <p className="mt-1 text-sm text-gray-500">
                  เลือกรูปแบบการออกรอบของคุณ
                </p>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <button data-golf-button="choice" aria-pressed={roundType === "solo"}
                  type="button"
                  onClick={() => changeRoundType("solo")}
                  className={`rounded-2xl border-2 p-4 text-center transition ${
                    roundType === "solo"
                      ? "border-[#2f7048] bg-[#eaf2e7]"
                      : "border-gray-200 bg-white"
                  }`}
                >
                  <span className="block text-3xl">🏌️</span>
                  <span className="mt-2 block font-bold">คนเดียว</span>
                  <span className="mt-1 block text-xs text-gray-500">
                    เล่นและบันทึกคะแนนตัวเอง
                  </span>
                </button>

                <button data-golf-button="choice" aria-pressed={roundType === "group"}
                  type="button"
                  onClick={() => changeRoundType("group")}
                  className={`rounded-2xl border-2 p-4 text-center transition ${
                    roundType === "group"
                      ? "border-[#2f7048] bg-[#eaf2e7]"
                      : "border-gray-200 bg-white"
                  }`}
                >
                  <span className="block text-3xl">👥</span>
                  <span className="mt-2 block font-bold">เป็นก๊วน</span>
                  <span className="mt-1 block text-xs text-gray-500">
                    เลือกสมาชิกที่จะร่วมเล่น
                  </span>
                </button>
              </div>

              {roundType === "solo" && (
                <div className="mt-5 rounded-xl border border-[#dce8d8] bg-[#f5f7ef] p-3 text-center text-sm text-[#24452f]">
                  🏌️ ออกรอบคนเดียว — บันทึกสกอร์เฉพาะคุณคนเดียวเท่านั้น
                </div>
              )}

              {roundType === "group" && (
                <div className="mt-5">
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <p className="font-bold">เลือกผู้เล่น</p>
                      <p className="text-xs text-gray-500">
                        เลือกได้สูงสุด {members.length} คน
                      </p>
                    </div>

                    <span className="rounded-full bg-[#e2eddf] px-3 py-1.5 text-sm font-bold text-[#2f7048]">
                      {selectedPlayerIds.length} คน
                    </span>
                  </div>

                  <div className="mb-3 flex gap-2">
                    <button data-golf-button="secondary"
                      type="button"
                      onClick={selectAllPlayers}
                      className="flex-1 rounded-lg bg-[#eaf2e7] py-2 text-xs font-semibold text-[#2f7048]"
                    >
                      เลือกทั้งหมด
                    </button>
                    <button data-golf-button="secondary"
                      type="button"
                      onClick={clearPlayers}
                      className="flex-1 rounded-lg bg-gray-100 py-2 text-xs font-semibold text-gray-600"
                    >
                      ยกเลิกทั้งหมด
                    </button>
                  </div>

                  <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-gray-200 p-3">
                    {members.map((member) => (
                      <label
                        key={member.id}
                        className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-[#f5f7ef]"
                      >
                        <input
                          type="checkbox"
                          checked={selectedPlayerIds.includes(member.user_id)}
                          onChange={() => togglePlayer(member.user_id)}
                          className="h-4 w-4 rounded accent-[#2f7048]"
                        />
                     <div className="min-w-0 flex-1">
  <p className="text-sm font-bold text-[#2f7048]">
    {member.nickname ||
      member.full_name ||
      member.member_name ||
      "ไม่ระบุชื่อ"}
  </p>

  {member.nickname && (
    <p className="text-xs text-gray-500">
      {member.full_name || member.member_name}
    </p>
  )}
</div>
                        {member.user_id === currentUserId && (
                          <span className="rounded-full bg-[#e2eddf] px-2 py-0.5 text-[11px] font-semibold text-[#2f7048]">
                            คุณ
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-5 space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-bold">
                    ชื่อรอบกอล์ฟ
                  </label>
                  <input
                    value={roundName}
                    onChange={(e) => {
                      setRoundName(e.target.value);
                      setRoundNameError("");
                    }}
                    placeholder="เช่น ออกรอบวันอาทิตย์"
                    maxLength={80}
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-[#2f7048]"
                  />
                  {roundNameError && (
                    <p className="mt-1 text-xs text-red-600">
                      {roundNameError}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-sm font-bold">
                    วันที่ออกรอบ
                  </label>
                  <input
                    type="date"
                    value={playDate}
                    onChange={(e) => setPlayDate(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-[#2f7048]"
                  />
                </div>

                <div className="relative">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-sm font-bold">สนามกอล์ฟ</label>
                    {selectedGolfCourse ? (
                      <button data-golf-button="text"
                        type="button"
                        onClick={resetCourseSelection}
                        className="text-xs font-semibold text-[#2f7048] hover:underline"
                      >
                        เปลี่ยนสนาม
                      </button>
                    ) : (
                      <button data-golf-button="text"
                        type="button"
                        onClick={openAddCourse}
                        className="text-xs font-semibold text-[#2f7048] hover:underline"
                      >
                        ＋ เพิ่มสนามใหม่
                      </button>
                    )}
                  </div>

                  <input
                    value={courseSearch}
                    disabled={Boolean(selectedGolfCourse)}
                    onChange={(e) => {
                      setCourseSearch(e.target.value);
                      setCourseNameError("");
                    }}
                    placeholder="พิมพ์ชื่อสนามอย่างน้อย 2 ตัวอักษร..."
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-[#2f7048] disabled:bg-gray-50"
                  />

                  {loadingCourses && (
                    <p className="mt-1 text-xs text-gray-400">
                      กำลังค้นหาสนาม...
                    </p>
                  )}

                  {showCourseResults && !selectedGolfCourse && (
                    <div className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-md">
                      {courseResults.length === 0 ? (
                        <div className="p-3 text-center text-xs text-gray-500">
                          ไม่พบสนามที่ค้นหา{" "}
                          <button data-golf-button="text"
                            type="button"
                            onClick={openAddCourse}
                            className="font-bold text-[#2f7048] underline"
                          >
                            เพิ่มสนามใหม่
                          </button>
                        </div>
                      ) : (
                        courseResults.map((course) => (
                          <button data-golf-button="option"
                            key={course.id}
                            type="button"
                            onClick={() => selectGolfCourse(course)}
                            className="block w-full border-b border-gray-50 px-3 py-2.5 text-left text-sm last:border-b-0 hover:bg-[#f5f7ef]"
                          >
                            <p className="font-semibold">{course.course_name}</p>
                            {course.province && (
                              <p className="text-xs text-gray-400">
                                {course.province}
                              </p>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  )}

                  {courseNameError && (
                    <p className="mt-1 text-xs text-red-600">
                      {courseNameError}
                    </p>
                  )}
                </div>

                {selectedGolfCourse && (
                  <div className="rounded-2xl border border-[#e5ecdf] bg-[#f9faf6] p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-[#24452f]">
                        เลือกคอร์ส ({totalHoleCount} หลุม)
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          validHoleCount ? "text-[#2f7048]" : "text-red-500"
                        }`}
                      >
                        {validHoleCount
                          ? "จำนวนหลุมถูกต้อง"
                          : "ต้องรวม 9 / 18 / 27 / 36 หลุม"}
                      </span>
                    </div>

                    {loadingLayouts ? (
                      <p className="text-xs text-gray-400">
                        กำลังโหลดคอร์ส...
                      </p>
                    ) : courseLayouts.length === 0 ? (
                      <p className="text-xs text-gray-500">
                        สนามนี้ยังไม่มีข้อมูลคอร์ส
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {courseLayouts.map((layout) => (
                          <button data-golf-button="secondary"
                            key={layout.id}
                            type="button"
                            onClick={() => addLayout(layout.id)}
                            className="rounded-lg border border-[#cbdcc6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#24452f] hover:bg-[#eaf2e7]"
                          >
                            ＋ {layout.layout_name} ({layout.hole_count})
                          </button>
                        ))}
                      </div>
                    )}

                    {selectedLayouts.length > 0 && (
                      <div className="mt-3 space-y-1.5">
                        {selectedLayouts.map((layout, idx) => (
                          <div
                            key={`${layout.id}-${idx}`}
                            className="flex items-center justify-between rounded-xl bg-white px-3 py-2 text-xs shadow-2xs"
                          >
                            <span className="font-semibold">
                              {idx + 1}. {layout.layout_name} ({layout.hole_count}{" "}
                              หลุม)
                            </span>
                            <div className="flex items-center gap-1">
                              <button data-golf-button="icon"
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveLayout(idx, -1)}
                                className="rounded px-1.5 py-0.5 text-gray-600 hover:bg-gray-100 disabled:opacity-30"
                              >
                                ↑
                              </button>
                              <button data-golf-button="icon"
                                type="button"
                                disabled={idx === selectedLayouts.length - 1}
                                onClick={() => moveLayout(idx, 1)}
                                className="rounded px-1.5 py-0.5 text-gray-600 hover:bg-gray-100 disabled:opacity-30"
                              >
                                ↓
                              </button>
                              <button data-golf-button="icon-danger"
                                type="button"
                                onClick={() => removeLayout(idx)}
                                className="rounded px-1.5 py-0.5 text-red-600 hover:bg-red-50"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-6 flex gap-3">
                <button data-golf-button="secondary"
                  type="button"
                  disabled={creatingRound}
                  onClick={() => setShowCreateRound(false)}
                  className="flex-1 rounded-xl bg-gray-100 py-3 text-sm font-semibold text-gray-700 disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button data-golf-button="primary"
                  type="button"
                  disabled={creatingRound}
                  onClick={createRound}
                  className="flex-1 rounded-xl bg-[#2f7048] py-3 text-sm font-bold text-white disabled:opacity-50"
                >
                  {creatingRound ? "กำลังสร้าง..." : "สร้างรอบ"}
                </button>
              </div>
            </div>
          </div>
        )}

        {showAddCourse && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6">
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-bold">เพิ่มสนามและคอร์สใหม่</h3>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-bold">
                    ชื่อสนาม
                  </label>
                  <input
                    value={newCourseName}
                    onChange={(e) => setNewCourseName(e.target.value)}
                    placeholder="เช่น สนามบางกอก"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold">
                    จังหวัด (ไม่บังคับ)
                  </label>
                  <input
                    value={newCourseProvince}
                    onChange={(e) => setNewCourseProvince(e.target.value)}
                    placeholder="เช่น ปทุมธานี"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold">
                    ชื่อคอร์ส
                  </label>
                  <input
                    value={newLayoutName}
                    onChange={(e) => setNewLayoutName(e.target.value)}
                    placeholder="เช่น Course A"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold">
                    จำนวนหลุมของคอร์ส
                  </label>
                  <select
                    value={newLayoutHoleCount}
                    onChange={(e) => setNewLayoutHoleCount(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="9">9 หลุม</option>
                    <option value="18">18 หลุม</option>
                  </select>
                </div>
              </div>

              <div className="mt-5 flex gap-2">
                <button data-golf-button="secondary"
                  type="button"
                  disabled={addingCourse}
                  onClick={() => setShowAddCourse(false)}
                  className="flex-1 rounded-xl bg-gray-100 py-2.5 text-sm font-semibold text-gray-700"
                >
                  ยกเลิก
                </button>
                <button data-golf-button="primary"
                  type="button"
                  disabled={addingCourse}
                  onClick={addNewCourse}
                  className="flex-1 rounded-xl bg-[#2f7048] py-2.5 text-sm font-bold text-white"
                >
                  {addingCourse ? "กำลังบันทึก..." : "บันทึก"}
                </button>
              </div>
            </div>
          </div>
        )}

        {showInvite && group && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6">
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-xl">
              <div className="text-3xl">🎟️</div>
              <h3 className="mt-2 text-lg font-bold">เชิญเพื่อนเข้ากลุ่ม</h3>
              <p className="mt-1 text-xs text-gray-500">
                ส่งรหัสนี้ให้เพื่อนกรอกที่หน้าเข้าร่วมกลุ่ม
              </p>

              <div className="mt-4 rounded-2xl bg-[#f5f7ef] p-4">
                <p className="text-xs text-gray-500">รหัสเชิญ</p>
                <p className="mt-1 text-2xl font-bold tracking-[0.25em] text-[#2f7048]">
                  {group.invite_code}
                </p>
              </div>

              <button data-golf-button="primary"
                type="button"
                onClick={copyInviteCode}
                className="mt-4 w-full rounded-xl bg-[#2f7048] py-3 text-sm font-bold text-white"
              >
                {copied ? "✓ คัดลอกแล้ว" : "📋 คัดลอกรหัสเชิญ"}
              </button>

              <button data-golf-button="secondary"
                type="button"
                onClick={() => setShowInvite(false)}
                className="mt-2 w-full rounded-xl bg-gray-100 py-2.5 text-sm font-semibold text-gray-700"
              >
                ปิด
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}