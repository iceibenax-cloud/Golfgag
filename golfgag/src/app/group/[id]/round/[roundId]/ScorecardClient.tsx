"use client";

import { GroupRoundGuestEditor } from "@/components/GroupRoundGuestEditor";
import { groupRoundPlayerName } from "@/lib/groupRoundGuests";

import { RoundGameCalculator } from "@/components/RoundGameCalculator";
import { RoundScorecard } from "@/components/RoundScorecard";
import { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { sharedPlayerName } from "@/lib/sharedPlayerName";

type RoundData = {
  id: string;
  round_name: string;
  course_name: string;
  play_date: string;
  hole_count: number;
  course_revision: number;
  closed_at: string | null;
  closed_hole_pars: number[] | null;
  golf_course_id: string | null;
  round_type?: "solo" | "group" | null;
};

type Player = {
  id: string;
  user_id?: string | null;
  guest_name?: string | null;
  member_name: string;
  nickname?: string | null;
  full_name?: string | null;
};

type GroupPlayerName = {
  user_id: string;
  nickname: string | null;
  full_name: string | null;
};

type Hole = {
  number: number;
  layoutId: string | null;
  layoutName: string;
  localNumber: number;
  par: number;
};

type LayoutData = {
  id: string;
  layout_name: string;
  hole_count: number;
  hole_pars: number[] | null;
};

export default function ScorecardClient({
  groupId,
  roundId,
}: {
  groupId: string;
  roundId: string;
}) {
  const [calculatorAccountId, setCalculatorAccountId] = useState<string | null>(null);
  const [round, setRound] = useState<RoundData | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [holes, setHoles] = useState<Hole[]>([]);
  const [scores, setScores] = useState<Record<string, string>>({});
  const savedScoresRef = useRef<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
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

  const [canChangeCourse, setCanChangeCourse] = useState(false);
  const [courseOptions, setCourseOptions] = useState<LayoutData[]>([]);
  const [courseSlots, setCourseSlots] = useState<{order:number; layout:LayoutData; start:number}[]>([]);
  const [showCourseManager, setShowCourseManager] = useState(false);
  const [courseOrder, setCourseOrder] = useState(0);
  const [newCourseId, setNewCourseId] = useState("");
  const [changingCourse, setChangingCourse] = useState(false);
  const [staleCourse, setStaleCourse] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [canManagePlayers, setCanManagePlayers] = useState(false);
const [showPlayerManager, setShowPlayerManager] = useState(false);
const [groupMembers, setGroupMembers] = useState<
  {
    user_id: string;
    member_name: string;
    nickname?: string | null;
    full_name?: string | null;
  }[]
>([]);
const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
const [newGuestNames, setNewGuestNames] = useState<string[]>([]);
const [removedGuestIds, setRemovedGuestIds] = useState<string[]>([]);
const [savingPlayers, setSavingPlayers] = useState(false);
  const [showParEditor, setShowParEditor] = useState(false);
  const [editingPars, setEditingPars] = useState<number[]>([]);
  const [savingPars, setSavingPars] = useState(false);
  const closedRef = useRef(false);
  const finishDialog = useRef<HTMLDialogElement>(null);
  const [canFinish, setCanFinish] = useState(false);
  const [finishBusy, setFinishBusy] = useState(false);
  const [missingHoles, setMissingHoles] = useState<number | null>(null);
  const [finishError, setFinishError] = useState("");
  const isClosed = Boolean(round?.closed_at);

  const refreshPars = useCallback(async () => {
    if (showParEditor || closedRef.current) return;

    const { data: layoutData, error } = await supabase
      .from("golf_round_layouts")
      .select(`
        play_order,
        golf_course_layouts (
          id,
          layout_name,
          hole_count,
          hole_pars
        )
      `)
      .eq("round_id", roundId)
      .order("play_order", { ascending: true });

    if (error || !layoutData || closedRef.current) return;

    const parMap: Record<string, number[]> = {};

    for (const item of layoutData as any[]) {
      const layout = Array.isArray(item.golf_course_layouts)
        ? item.golf_course_layouts[0]
        : item.golf_course_layouts;

      if (!layout) continue;

      parMap[layout.id] = layout.hole_pars || [];
    }

    setHoles((current) =>
      current.map((hole) => {
        if (!hole.layoutId) return hole;

        const pars = parMap[hole.layoutId];
        if (!pars) return hole;

        return {
          ...hole,
          par: Number(pars[hole.localNumber - 1] ?? hole.par),
        };
      })
    );
  }, [roundId, showParEditor]);

  const loadScorecard = useCallback(async () => {
    setLoading(true);
    setMessage("");

    function fail(message: string) {
      setStaleCourse(true);
      setMessage(message);
      return false;
    }

    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (!authData?.user) {
        const signInRequired =
          !authError || authError.name === "AuthSessionMissingError" ||
          authError.status === 401 || authError.status === 403;
        return fail(signInRequired
          ? "กรุณาเข้าสู่ระบบ Golfgag แล้วเปิดรอบเดิมอีกครั้ง"
          : "ตรวจสอบบัญชีไม่สำเร็จ ลองกด Update อีกครั้ง");
      }
      if (authError) return fail("ตรวจสอบบัญชีไม่สำเร็จ ลองกด Update อีกครั้ง");

      const userId = authData.user.id;
      const { data: roundData, error: roundError } = await supabase
        .from("golf_rounds")
        .select("id, group_id, round_name, course_name, play_date, hole_count, round_type, created_by, course_revision, golf_course_id, closed_at, closed_hole_pars")
        .eq("id", roundId)
        .eq("group_id", groupId)
        .maybeSingle();

      if (roundError) return fail("โหลดข้อมูลรอบไม่สำเร็จ ลองกด Update อีกครั้ง");
      if (!roundData) {
        return fail("บัญชีนี้เปิดรอบนี้ไม่ได้ หรือรอบไม่อยู่แล้ว กรุณาเปิดจากเมนูก๊วนของฉันด้วยบัญชีสมาชิก");
      }

      const [
        { data: groupData, error: groupError },
        { data: playerData, error: playersError },
        { data: nameData, error: nameError },
        { data: layoutData, error: layoutError },
        { data: scoreData, error: scoresError },
      ] = await Promise.all([
        supabase.from("golf_groups").select("owner_id").eq("id", groupId).maybeSingle(),
        supabase.from("golf_round_players").select("id, user_id, guest_name")
          .eq("round_id", roundId).order("joined_at", { ascending: true }),
        supabase.rpc("get_group_player_names", { p_group_id: groupId }),
        supabase.from("golf_round_layouts")
          .select("play_order, golf_course_layouts (id, layout_name, hole_count, hole_pars)")
          .eq("round_id", roundId).order("play_order", { ascending: true }),
        supabase.from("golf_round_scores").select("player_id, hole_number, strokes")
          .eq("round_id", roundId),
      ]);

      if (groupError || !groupData || playersError || layoutError || scoresError) {
        return fail("โหลดข้อมูลล่าสุดไม่สำเร็จ คะแนนบนหน้านี้ยังไม่ได้อัปเดต");
      }
      if (nameError) console.warn("โหลดชื่อเล่นไม่สำเร็จ:", nameError.message);

      const allPlayers = (playerData || []) as Player[];
      const visiblePlayers = roundData.round_type === "solo"
        ? allPlayers.filter((player) => player.user_id === userId)
        : allPlayers;
      const nameMap = new Map<string, GroupPlayerName>(
        ((nameData || []) as GroupPlayerName[]).map((item) => [item.user_id, item])
      );
      const nextPlayers = visiblePlayers.map((player) => {
        const info = nameMap.get(player.user_id || "");
        return {
          ...player,
          nickname: info?.nickname ?? null,
          full_name: info?.full_name ?? null,
          member_name: groupRoundPlayerName({ ...player, nickname: info?.nickname, full_name: info?.full_name }),
        };
      });

      const generatedHoles: Hole[] = [];
      const slots: {order:number; layout:LayoutData; start:number}[] = [];

      if (layoutData && layoutData.length > 0) {
        let holeNumber = 1;

        for (const item of layoutData as any[]) {
          const layout = Array.isArray(item.golf_course_layouts)
            ? item.golf_course_layouts[0]
            : item.golf_course_layouts;

          if (!layout) continue;

          const layoutInfo = layout as LayoutData;
          slots.push({order:item.play_order, layout:layoutInfo, start:holeNumber});

          for (let i = 1; i <= layoutInfo.hole_count; i++) {
            generatedHoles.push({
              number: holeNumber,
              layoutId: layoutInfo.id,
              layoutName: layoutInfo.layout_name,
              localNumber: i,
              par: Number(layoutInfo.hole_pars?.[i - 1] ?? 4),
            });

            holeNumber++;
          }
        }
      }

      if (generatedHoles.length === 0) {
        for (let i = 1; i <= Number(roundData.hole_count || 18); i++) {
          generatedHoles.push({
            number: i,
            layoutId: null,
            layoutName: "",
            localNumber: i,
            par: 4,
          });
        }
      }

      if (roundData.closed_at && Array.isArray(roundData.closed_hole_pars)) {
        generatedHoles.splice(roundData.hole_count);
        for (let index = 0; index < roundData.hole_count; index++) {
          const par = Number(roundData.closed_hole_pars[index] ?? 4);
          const hole = generatedHoles[index];
          if (hole) hole.par = par;
          else generatedHoles.push({ number: index + 1, layoutId: null, layoutName: "", localNumber: index + 1, par });
        }
      }

      const scoreMap: Record<string, string> = {};

      (scoreData || []).forEach((score) => {
        scoreMap[`${score.player_id}-${score.hole_number}`] =
          score.strokes === null ? "" : String(score.strokes);
      });

      const { data: check, error: checkError } = await supabase
        .from("golf_rounds").select("course_revision, closed_at")
        .eq("id", roundId).eq("group_id", groupId).maybeSingle();
      if (check?.closed_at) closedRef.current = true;
      if (checkError || !check || check.course_revision !== roundData.course_revision || check.closed_at !== roundData.closed_at) {
        return fail("ข้อมูล Course เปลี่ยนหรือโหลดไม่ครบ กรุณากด Update อีกครั้ง");
      }

      const owner = groupData.owner_id === userId;
      const canManage = owner || roundData.created_by === userId;
      setCalculatorAccountId(userId);
      closedRef.current = Boolean(roundData.closed_at);
      setRound(roundData as RoundData);
      setCanFinish(canManage);
      if (closedRef.current) {
        setShowPlayerManager(false);
        setShowCourseManager(false);
        setShowParEditor(false);
        setCalculator(null);
      }
      setIsOwner(owner);
      setCanChangeCourse(canManage);
      setCanManagePlayers(canManage && roundData.round_type === "group");
      setPlayers(nextPlayers);
      setHoles(generatedHoles);
      setCurrentHoleIndex((index) => Math.min(index, generatedHoles.length - 1));
      setEditingPars(generatedHoles.map((hole) => hole.par));
      setCourseSlots(slots);
      savedScoresRef.current = { ...scoreMap };
      setScores(scoreMap);
      setStaleCourse(false);
      return true;
    } catch {
      return fail("เชื่อมต่อ Golfgag ไม่สำเร็จ คะแนนบนหน้านี้ยังไม่ได้อัปเดต");
    } finally {
      setLoading(false);
    }
  }, [groupId, roundId]);

  useEffect(() => {
    loadScorecard();
  }, [loadScorecard]);

  useEffect(() => {
    if (round?.closed_at) return;
    const interval = setInterval(() => {
      void (async () => {
        const {data} = await supabase.from("golf_rounds").select("course_revision, closed_at").eq("id", roundId).eq("group_id", groupId).single();
        if (data?.closed_at) {
          closedRef.current = true;
          if (finishDialog.current?.open) finishDialog.current.close();
          if (await loadScorecard()) setMessage("รอบนี้จบแล้ว คะแนนเปิดดูได้อย่างเดียว");
          return;
        }
        if (data && round && data.course_revision !== round.course_revision) setStaleCourse(true);
        else refreshPars();
      })();
    }, 5000);

    return () => clearInterval(interval);
  }, [groupId, loadScorecard, refreshPars, round, roundId]);

  function updateScore(playerId: string, holeNumber: number, value: string) {
    if (closedRef.current || finishBusy || staleCourse || saving || refreshing || changingCourse) return;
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

  function hasUnsavedScores() {
    return Object.keys(scores).some(key => (scores[key] ?? "") !== (savedScoresRef.current[key] ?? ""));
  }
  async function refreshScores() {
    if (saving || changingCourse || refreshing || savingPlayers || savingPars) return;
    if (hasUnsavedScores() && !window.confirm("โหลดข้อมูลล่าสุดและทิ้งคะแนนที่ยังไม่ได้บันทึก?")) return;
    setRefreshing(true);
    try {
      if (await loadScorecard()) {
        setMessage("อัปเดตคะแนนล่าสุดแล้ว");
      }
    } finally {
      setRefreshing(false);
    }
  }
  async function openCourseManager() {
    if (closedRef.current || !canChangeCourse || !round?.golf_course_id || staleCourse || saving || refreshing || savingPlayers) return;
    if (hasUnsavedScores()) { alert("กรุณาบันทึกคะแนนก่อนเปลี่ยน Course"); return; }
    const {data,error} = await supabase.from("golf_course_layouts").select("id,layout_name,hole_count,hole_pars").eq("golf_course_id",round.golf_course_id).order("layout_name");
    if (error) { alert(error.message); return; }
    setCourseOptions((data || []) as LayoutData[]);
    setCourseOrder(courseSlots[0]?.order ?? 0);
    setNewCourseId("");
    setShowCourseManager(true);
  }
  async function changeCourse() {
    if (closedRef.current) return;
    if (!round || !canChangeCourse || staleCourse || changingCourse || !newCourseId || hasUnsavedScores()) return;
    const slot = courseSlots.find(x => x.order === courseOrder);
    if (!slot) return;
    setChangingCourse(true);
    try {
      const args = {p_round_id:roundId,p_play_order:courseOrder,p_new_layout_id:newCourseId,p_expected_revision:round.course_revision};
      let result = await supabase.rpc("change_round_course", {...args,p_confirm_delete:false});
      if (result.error?.message.includes("DELETE_CONFIRMATION_REQUIRED")) {
        if (!window.confirm(`ยืนยันลบคะแนนผู้เล่นทุกคนเฉพาะหลุม ${slot.start}–${slot.start+slot.layout.hole_count-1} เพื่อเปลี่ยน Course? คะแนนที่ลบจะกู้คืนผ่านหน้านี้ไม่ได้`)) return;
        result = await supabase.rpc("change_round_course", {...args,p_confirm_delete:true});
      }
      if (result.error) { if(result.error.message.includes("COURSE_CHANGED")) setStaleCourse(true); alert(result.error.message); return; }
      setShowCourseManager(false);
      await loadScorecard();
    } finally { setChangingCourse(false); }
  }

  async function saveAllScores() {
    if (!round || closedRef.current || finishBusy || staleCourse || saving || refreshing || changingCourse) return;
    setSaving(true);
    setMessage("");

    const { data: authData } = await supabase.auth.getUser();
    const userId = authData.user?.id;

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
          updated_by: userId || null,
        }))
    );

    if (rows.length === 0) {
      setMessage("ไม่มีคะแนนที่เปลี่ยนแปลงให้บันทึก");
      setSaving(false);
      return;
    }

    const { error } = await supabase.rpc("save_round_scores_checked", {
      p_round_id: roundId, p_expected_revision: round.course_revision, p_scores: rows,
    });

    if (error) {
      if (error.message.includes("ROUND_CLOSED")) {
        closedRef.current = true;
        await loadScorecard();
        setMessage("รอบนี้จบแล้ว ระบบไม่ได้บันทึกคะแนนที่เพิ่งแก้");
        setSaving(false);
        return;
      }
      if (error.message.includes("COURSE_CHANGED")) setStaleCourse(true);
      setMessage(`บันทึกคะแนนไม่สำเร็จ: ${error.message}`);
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
async function openPlayerManager() {
  if (closedRef.current || !canManagePlayers) return;

  setMessage("");

  const { data, error } = await supabase
    .from("golf_group_members")
    .select("user_id")
    .eq("group_id", groupId)
    .order("user_id", { ascending: true });

  if (error) {
    setMessage(`โหลดรายชื่อสมาชิกไม่สำเร็จ: ${error.message}`);
    return;
  }

  const { data: nameData, error: nameError } =
  await supabase.rpc("get_group_player_names", {
    p_group_id: groupId,
  });

if (nameError) {
  console.warn("โหลดชื่อเล่นไม่สำเร็จ:", nameError.message);
}

const nameMap = new Map<string, GroupPlayerName>();

for (const item of (nameData || []) as GroupPlayerName[]) {
  nameMap.set(item.user_id, item);
}

setGroupMembers(
  (data || []).map((member) => {
    const info = nameMap.get(member.user_id);

    return {
      ...member,
      nickname: info?.nickname ?? null,
      full_name: info?.full_name ?? null,
      member_name: sharedPlayerName(info?.nickname, info?.full_name),
    };
  }).sort((a,b)=>a.member_name.localeCompare(b.member_name,"th"))
);

  setSelectedPlayerIds(
    players
      .map((player) => player.user_id)
      .filter((id): id is string => Boolean(id))
  );

  setNewGuestNames([]);
  setRemovedGuestIds([]);
  setShowPlayerManager(true);
}

function toggleManagePlayer(userId: string) {
  setSelectedPlayerIds((current) =>
    current.includes(userId)
      ? current.filter((id) => id !== userId)
      : [...current, userId]
  );
}
async function saveManagedPlayers() {
  if (closedRef.current || !canManagePlayers || savingPlayers) return;

  if (selectedPlayerIds.length === 0) {
    alert("ต้องมีผู้เล่นอย่างน้อย 1 คน");
    return;
  }

  const hasUnsavedScores = Object.keys(scores).some(
    (key) =>
      (scores[key] ?? "") !==
      (savedScoresRef.current[key] ?? "")
  );

  if (hasUnsavedScores) {
    alert("กรุณาบันทึกคะแนนก่อนจัดการผู้เล่น");
    return;
  }

  const removedPlayers = players.filter(
    (player) =>
      player.user_id ? !selectedPlayerIds.includes(player.user_id) : removedGuestIds.includes(player.id)
  );

  let confirmDelete = false;

  if (removedPlayers.length > 0) {
    const removedNames = removedPlayers
.map((player) =>
  groupRoundPlayerName(player)
)
      .join("\n");

    confirmDelete = window.confirm(
      "ยืนยันนำผู้เล่นออกจากรอบนี้?\n\n" +
      removedNames +
      "\n\nคะแนนทั้งหมดของผู้เล่นที่ถูกนำออกจะถูกลบด้วย"
    );

    if (!confirmDelete) return;
  }

  setSavingPlayers(true);
  setMessage("");

  try {
    const { error } = await supabase.rpc(
      "manage_group_round_roster",
      {
        p_round_id: roundId,
        p_user_ids: selectedPlayerIds,
        p_new_guest_names: newGuestNames,
        p_remove_guest_ids: removedGuestIds,
        p_confirm_delete: confirmDelete,
      }
    );

    if (error) {
      alert(`จัดการผู้เล่นไม่สำเร็จ: ${error.message}`);
      return;
    }

    setShowPlayerManager(false);

    await loadScorecard();

    setMessage("✅ จัดการผู้เล่นเรียบร้อยแล้ว");
  } catch {
    alert("เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  } finally {
    setSavingPlayers(false);
  }
}
  function openParEditor() {
    setEditingPars(holes.map((hole) => hole.par));
    setShowParEditor(true);
    setMessage("");
  }

  async function savePars() {
    if (closedRef.current) return;
    if (!isOwner) {
      setMessage("เฉพาะ Owner ของกลุ่มเท่านั้นที่แก้ไข Par ได้");
      return;
    }

    if (holes.some((hole) => !hole.layoutId)) {
      setMessage("รอบนี้ไม่มีข้อมูล Layout จึงไม่สามารถบันทึก Par ได้");
      return;
    }

    if (
      editingPars.length !== holes.length ||
      editingPars.some((par) => !Number.isInteger(par) || par < 3 || par > 6)
    ) {
      setMessage("กรุณากำหนด Par แต่ละหลุมเป็น 3, 4, 5 หรือ 6");
      return;
    }

    setSavingPars(true);
    setMessage("");

    const layoutPars: Record<string, { pars: number[]; layoutName: string }> =
      {};

    holes.forEach((hole, index) => {
      if (!hole.layoutId) return;

      if (!layoutPars[hole.layoutId]) {
        layoutPars[hole.layoutId] = {
          pars: [],
          layoutName: hole.layoutName,
        };
      }

      layoutPars[hole.layoutId].pars[hole.localNumber - 1] =
        editingPars[index];
    });

    for (const [layoutId, layoutData] of Object.entries(layoutPars)) {
      const { error } = await supabase
        .from("golf_course_layouts")
        .update({ hole_pars: layoutData.pars })
        .eq("id", layoutId);

      if (error) {
        setMessage(`บันทึก Par ไม่สำเร็จ: ${error.message}`);
        setSavingPars(false);
        return;
      }
    }

    setHoles((current) =>
      current.map((hole, index) => ({
        ...hole,
        par: editingPars[index],
      }))
    );

    setShowParEditor(false);
    setMessage("บันทึก Par เรียบร้อยแล้ว มีผลกับทุกรอบที่ใช้ Layout นี้");
    setSavingPars(false);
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
        lines.push(`${medal}${groupRoundPlayerName(player)}: ยังไม่ลงสกอร์`);
        return;
      }

      const parts: string[] = [];
      if (s.outStrokes !== null) parts.push(`OUT ${s.outStrokes}`);
      if (s.inStrokes !== null) parts.push(`IN ${s.inStrokes}`);
      const splitText = parts.length > 0 ? ` (${parts.join(" / ")})` : "";

      lines.push(
        `${medal}${groupRoundPlayerName(player)}: ${s.totalStrokes} (${getDifferenceText(s.difference)})${splitText} [${s.completed}/${holes.length} หลุม]`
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

  async function beginFinish() {
    if (!canFinish || closedRef.current || finishBusy || saving || savingPlayers || savingPars || changingCourse || staleCourse || refreshing) return;
    if (hasUnsavedScores()) {
      setMessage("บันทึกคะแนนที่แก้ไว้ก่อน แล้วค่อยกดจบรอบ");
      return;
    }
    setFinishBusy(true);
    setFinishError("");
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("finish_golf_group_round", { p_round_id: roundId, p_group_id: groupId }).single();
      const result = data as { closed_at: string | null; missing_holes: number } | null;
      if (error || !result) { setMessage("ตรวจคะแนนก่อนจบรอบไม่สำเร็จ ลองอีกครั้ง"); return; }
      if (result.closed_at) {
        closedRef.current = true;
        await loadScorecard();
        return;
      }
      setMissingHoles(result.missing_holes);
      if (finishDialog.current && !finishDialog.current.open) finishDialog.current.showModal();
    } catch {
      setMessage("ตรวจคะแนนก่อนจบรอบไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      setFinishBusy(false);
    }
  }

  async function confirmFinish() {
    if (!canFinish || closedRef.current || finishBusy || missingHoles === null) return;
    setFinishBusy(true);
    setFinishError("");
    try {
      const { data, error } = await supabase.rpc("finish_golf_group_round", {
        p_round_id: roundId, p_group_id: groupId, p_expected_missing: missingHoles,
      }).single();
      const result = data as { closed_at: string | null } | null;
      if (error?.message.includes("ROUND_PROGRESS_CHANGED")) {
        setMissingHoles(null);
        setFinishError("คะแนนเปลี่ยนจากอีกเครื่อง กดกลับไปตรวจ แล้วกดจบรอบใหม่");
        return;
      }
      if (error || !result?.closed_at) { setFinishError("จบรอบไม่สำเร็จ ลองอีกครั้ง"); return; }
      closedRef.current = true;
      finishDialog.current?.close();
      setRound((current) => current && { ...current, closed_at: result.closed_at });
      await loadScorecard();
      setMessage("จบรอบแล้ว เปิดดูได้จากแท็บประวัติรอบ");
    } catch {
      setFinishError("เชื่อมต่อไม่สำเร็จ ลองโหลดข้อมูลรอบอีกครั้ง");
    } finally {
      setFinishBusy(false);
    }
  }

  const currentHole = holes[currentHoleIndex];

  if (loading) {
    return (
      <main className="min-h-screen bg-green-50 p-6">
        <p className="text-center text-green-800">กำลังโหลดข้อมูล...</p>
      </main>
    );
  }

  if (!round) {
    return (
      <main className="min-h-screen bg-green-50 p-6 text-center">
        <p className="font-semibold text-red-600">
          {message || "ไม่พบข้อมูลรอบกอล์ฟ"}
        </p>
        <button data-golf-button="secondary" type="button" onClick={refreshScores} disabled={refreshing}
          className="mt-3 rounded-lg border border-green-200 px-4 py-2 text-green-800">
          ลองโหลดข้อมูลอีกครั้ง
        </button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-green-50 p-3 sm:p-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <section className="rounded-3xl bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button data-golf-button="secondary"
              type="button"
              onClick={() => {
                window.location.href = "/";
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048] transition hover:bg-[#d5e6d2]"
            >
              <span>←</span>
              กลับหน้าหลัก
            </button>

            <button data-golf-button="secondary"
              type="button"
              onClick={() => {
                window.location.href = `/group/${groupId}`;
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048] transition hover:bg-[#d5e6d2]"
            >
              <span>←</span>
              กลับหน้ากลุ่ม
            </button>
          </div>

          <h1 className="text-xl font-bold text-green-900 sm:text-2xl">
            {round.round_name}
          </h1>

          <p className="mt-1 text-sm text-gray-600">
            📍 {round.course_name}
          </p>

<div className="flex flex-wrap items-center justify-between gap-2">
  <p className="text-sm text-gray-500">
    📅 {round.play_date} · {holes.length} หลุม · {players.length} คน
  </p>

  {!isClosed && canChangeCourse && courseSlots.length > 0 && round.golf_course_id && (
    <button data-golf-button="secondary" type="button" onClick={openCourseManager} disabled={staleCourse || saving || refreshing || savingPlayers || changingCourse} className="rounded-lg border border-green-200 bg-green-50 px-2.5 py-1.5 text-xs font-semibold text-green-800 disabled:opacity-50">🔄 เปลี่ยน Course</button>
  )}
  {!isClosed && canManagePlayers && (
    <button data-golf-button="secondary"
      type="button"
      onClick={openPlayerManager}
      disabled={saving || refreshing || savingPlayers}
      className="rounded-lg border border-green-200 bg-green-50 px-2.5 py-1.5 text-xs font-semibold text-green-800 disabled:opacity-50"
    >
      👥 จัดการผู้เล่น
    </button>
  )}
</div>

          {isClosed && <p className="mt-3 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-900">
            จบรอบแล้ว · เปิดดูได้อย่างเดียว
          </p>}
          {!isClosed && canFinish && <button data-golf-button="secondary" type="button"
            onClick={beginFinish}
            disabled={finishBusy || saving || savingPlayers || savingPars || changingCourse || staleCourse || refreshing}
            className="mt-3 min-h-10 rounded-xl border border-green-200 px-3 text-sm font-semibold text-green-900 disabled:opacity-50">
            {finishBusy ? "กำลังตรวจรอบ..." : "จบรอบ"}
          </button>}
          <dialog ref={finishDialog} aria-labelledby="finish-round-title"
            onCancel={(event) => { if (finishBusy) event.preventDefault(); }}
            className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-5 text-gray-900 shadow-xl backdrop:bg-black/50">
            <h2 id="finish-round-title" className="text-lg font-bold text-green-900">จบรอบนี้ไหม?</h2>
            <p className="mt-2 text-sm">รอบจะย้ายไปประวัติ สมาชิกยังดูสกอร์ได้ แต่แก้คะแนนไม่ได้</p>
            {missingHoles !== null && missingHoles > 0 && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
              ยังมี {missingHoles} หลุมที่จดสกอร์ไม่ครบ
            </p>}
            {finishError && <p role="alert" className="mt-3 text-sm text-red-800">{finishError}</p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button data-golf-button="secondary" type="button" autoFocus onClick={() => finishDialog.current?.close()}
                disabled={finishBusy} className="min-h-10 rounded-xl px-3 text-sm">กลับไปตรวจ</button>
              <button data-golf-button="primary" type="button" onClick={confirmFinish} disabled={finishBusy || missingHoles === null}
                className="min-h-10 rounded-xl bg-green-700 px-3 text-sm font-semibold text-white disabled:opacity-50">
                {finishBusy ? "กำลังจบรอบ..." : "ยืนยันจบรอบ"}
              </button>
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
{staleCourse && <div className="rounded-xl bg-red-50 p-3 text-red-700">Course มีการเปลี่ยนแปลงหรือข้อมูลไม่ครบ กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก <button data-golf-button="text" type="button" onClick={refreshScores} className="underline">โหลดข้อมูลล่าสุด</button></div>}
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
{!isClosed && showPlayerManager && canManagePlayers && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
    <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">

      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-lg font-bold text-green-900">
          👥 จัดการผู้เล่น
        </h2>

        <button data-golf-button="icon"
          type="button"
          disabled={savingPlayers}
          onClick={() => setShowPlayerManager(false)}
          className="rounded-lg bg-gray-100 px-3 py-1 text-sm text-gray-600"
        >
          ✕
        </button>
      </div>

      <p className="mb-4 text-xs text-gray-500">
        เลือกสมาชิกและเพิ่ม Guest ที่ต้องการให้เข้าร่วมรอบนี้
      </p>

      <div className="max-h-[50vh] space-y-2 overflow-y-auto">
        {groupMembers.map((member) => {
          const isSelected = selectedPlayerIds.includes(
            member.user_id
          );

          const isCurrentPlayer = players.some(
            (player) => player.user_id === member.user_id
          );

          return (
            <label
              key={member.user_id}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 ${
                isSelected
                  ? "border-green-300 bg-green-50"
                  : "border-gray-200 bg-white"
              }`}
            >
              <div className="min-w-0">
                <p className="font-bold text-green-800">
  {sharedPlayerName(member.nickname, member.full_name)}
</p>

                <p className="text-xs text-gray-500">
                  {isCurrentPlayer
                    ? isSelected
                      ? "ผู้เล่นในรอบปัจจุบัน"
                      : "จะถูกนำออกจากรอบ"
                    : isSelected
                      ? "จะเพิ่มเข้ารอบ"
                      : "สมาชิกในก๊วน"}
                </p>
              </div>

              <input
                type="checkbox"
                checked={isSelected}
                disabled={savingPlayers}
                onChange={() =>
                  toggleManagePlayer(member.user_id)
                }
                className="h-5 w-5 shrink-0 accent-green-700"
              />
            </label>
          );
        })}
      </div>

      {players.filter(player => player.guest_name).map(player => (
        <label key={player.id} className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-green-200 p-3 text-sm">
          <span className="min-w-0 break-words">{groupRoundPlayerName(player)}</span>
          <input aria-label={`เก็บ ${player.guest_name} ในรอบ`} type="checkbox" checked={!removedGuestIds.includes(player.id)}
            disabled={savingPlayers} onChange={() => setRemovedGuestIds(ids => ids.includes(player.id) ? ids.filter(id => id !== player.id) : [...ids, player.id])}
            className="h-5 w-5 shrink-0 accent-green-700" />
        </label>
      ))}
      <GroupRoundGuestEditor names={newGuestNames} onChange={setNewGuestNames} disabled={savingPlayers}
        existing={players.filter(p => p.guest_name && !removedGuestIds.includes(p.id)).map(p => p.guest_name!)} />
      <div className="mt-4 rounded-xl bg-green-50 p-3 text-center text-sm font-semibold text-green-800">
        เลือกทั้งหมด {selectedPlayerIds.length + players.filter(p => p.guest_name && !removedGuestIds.includes(p.id)).length + newGuestNames.length} คน
      </div>

      {players.some(
        (player) =>
          player.user_id ? !selectedPlayerIds.includes(player.user_id) : removedGuestIds.includes(player.id)
      ) && (
        <p className="mt-3 text-xs font-semibold text-red-600">
          ⚠️ คะแนนของผู้เล่นที่ถูกนำออกจะถูกลบด้วย
        </p>
      )}

      <div className="mt-4 flex gap-2">
        <button data-golf-button="secondary"
          type="button"
          disabled={savingPlayers}
          onClick={() => setShowPlayerManager(false)}
          className="flex-1 rounded-xl border border-gray-200 px-3 py-3 text-sm font-semibold text-gray-600"
        >
          ยกเลิก
        </button>

        <button data-golf-button="primary"
          type="button"
          disabled={
            savingPlayers ||
            selectedPlayerIds.length === 0
          }
          onClick={saveManagedPlayers}
          className="flex-1 rounded-xl bg-green-700 px-3 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {savingPlayers
            ? "กำลังบันทึก..."
            : "บันทึก"}
        </button>
      </div>

    </div>
  </div>
)}
        {calculator?.roundId === round.id && !staleCourse && (
          <RoundGameCalculator key={JSON.stringify([calculatorAccountId, round.id, ...players.map(({ id }) => id).sort()])} roundId={round.id} scope="group"
            players={players.map((player) => ({ id: player.id, name: groupRoundPlayerName(player) }))}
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
            players={players.map((player) => ({ id: player.id, name: groupRoundPlayerName(player) }))}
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
                      <p className="font-bold text-green-900">
                        {groupRoundPlayerName(player)}
                      </p>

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
              - คะแนนรวมคำนวณจากหลุมที่กรอกคะแนนแล้วเท่านั้น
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
                    {currentHole.layoutName
                      ? `${currentHole.layoutName} · หลุม ${currentHole.localNumber}`
                      : `หลุมที่ ${currentHole.number}`}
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

            {!isClosed && showParEditor && isOwner && (
              <section className="rounded-2xl border border-green-200 bg-white p-4 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-green-900">
                    ตั้งค่า Par ทุกหลุม
                  </h2>

                  <button data-golf-button="secondary"
                    type="button"
                    onClick={() => setShowParEditor(false)}
                    className="text-sm font-semibold text-gray-500"
                  >
                    ปิด ✕
                  </button>
                </div>

                <p className="mb-4 text-xs text-gray-500">
                  แก้ไขได้เฉพาะ Owner การเปลี่ยนแปลงจะมีผลกับทุกรอบที่ใช้ Layout นี้
                </p>

                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {holes.map((hole, index) => (
                    <div
                      key={hole.number}
                      className="rounded-xl border border-gray-100 p-2 text-center"
                    >
                      <p className="mb-2 text-xs font-semibold text-gray-500">
                        Hole {hole.number}
                      </p>

                      <select
                        value={editingPars[index] ?? hole.par}
                        onChange={(event) => {
                          const value = Number(event.target.value);

                          setEditingPars((current) =>
                            current.map((par, i) =>
                              i === index ? value : par
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-gray-200 bg-white p-2 text-center text-lg font-bold text-green-800"
                      >
                        {[3, 4, 5, 6].map((par) => (
                          <option key={par} value={par}>
                            {par}
                          </option>
                        ))}
                      </select>

                      {hole.layoutName && (
                        <p className="mt-1 truncate text-[10px] text-gray-400">
                          {hole.layoutName}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex gap-2">
                  <button data-golf-button="secondary"
                    type="button"
                    onClick={() => setShowParEditor(false)}
                    disabled={savingPars}
                    className="flex-1 rounded-xl border border-gray-200 px-4 py-3 font-semibold text-gray-600 disabled:opacity-50"
                  >
                    ยกเลิก
                  </button>

                  <button data-golf-button="primary"
                    type="button"
                    onClick={savePars}
                    disabled={savingPars}
                    className="flex-1 rounded-xl bg-green-700 px-4 py-3 font-bold text-white disabled:opacity-50"
                  >
                    {savingPars ? "กำลังบันทึก..." : "💾 บันทึก Par"}
                  </button>
                </div>
              </section>
            )}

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
                        <p className="truncate font-semibold text-gray-800">
                          {groupRoundPlayerName(player)}
                        </p>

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

                      {isClosed ? <span className={`flex h-11 w-14 items-center justify-center rounded-xl text-xl font-bold ${scoreClass}`}>
                        {value || "–"}
                      </span> :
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

            {!isClosed &&
            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <button data-golf-button="secondary"
                type="button"
                onClick={refreshScores}
                disabled={refreshing}
                className="mb-3 w-full rounded-xl border border-green-200 bg-green-50 px-4 py-3 font-bold text-green-800 transition active:scale-95 disabled:opacity-50"
              >
                {refreshing ? "กำลัง Update..." : "🔄 Update คะแนนล่าสุด"}
              </button>

              <button data-golf-button="primary"
                type="button"
                onClick={saveAllScores}
                disabled={saving || staleCourse || refreshing || changingCourse}
                className="w-full rounded-xl bg-green-700 px-4 py-4 text-base font-bold text-white shadow-sm transition hover:bg-green-800 disabled:opacity-50"
              >
                {saving ? "กำลังบันทึก..." : "💾 บันทึกคะแนนทุกคน"}
              </button>

              <p className="mt-2 text-center text-xs text-gray-500">
                Update เพื่อดึงคะแนนล่าสุด และบันทึกคะแนนที่กรอกไว้
              </p>
            </section>}
          </>
        )}
      </div>
    </main>
  );
}