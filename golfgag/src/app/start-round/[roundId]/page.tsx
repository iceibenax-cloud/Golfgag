"use client";

import { Suspense, useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type CasualRound = {
  id: string;
  user_id?: string;
  round_name: string;
  course_name: string;
  play_date: string;
  hole_count: number;
  hole_pars: number[] | null;
};

type CasualPlayer = {
  id: string;
  player_name: string;
  is_me: boolean;
  sort_order: number;
};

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

  const [showParEditor, setShowParEditor] = useState(false);
  const [editingPars, setEditingPars] = useState<number[]>([]);
  const [savingPars, setSavingPars] = useState(false);

  const loadScorecard = useCallback(async () => {
    if (!roundId) {
      setMessage("ไม่พบรหัส Round บน URL");
      setLoading(false);
      return;
    }

    setLoading(true);
    setMessage("");

    const { data: roundData, error: roundError } = await supabase
      .from("casual_rounds")
      .select("*")
      .eq("id", roundId)
      .maybeSingle();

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
    };

    setRound(normalizedRound);

    const holeTotal = Number(normalizedRound.hole_count || 18);
    const rawPars = Array.isArray(normalizedRound.hole_pars)
      ? normalizedRound.hole_pars.map((n: any) => Number(n) || 4)
      : [];

    const generatedHoles: Hole[] = Array.from({ length: holeTotal }, (_, idx) => ({
      number: idx + 1,
      par: rawPars[idx] ?? 4,
    }));

    setHoles(generatedHoles);
    setEditingPars(generatedHoles.map((hole) => hole.par));

    const { data: playerData } = await supabase
      .from("casual_round_players")
      .select("id, player_name, is_me, sort_order")
      .eq("round_id", roundId)
      .order("sort_order", { ascending: true });

    setPlayers((playerData || []) as CasualPlayer[]);

    const { data: scoreData } = await supabase
      .from("casual_round_scores")
      .select("player_id, hole_number, strokes")
      .eq("round_id", roundId);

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

  function updateScore(playerId: string, holeNumber: number, value: string) {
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
    setSaving(true);
    setMessage("");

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

  function openParEditor() {
    setEditingPars(holes.map((hole) => hole.par));
    setShowParEditor(true);
    setMessage("");
  }

  async function savePars() {
    if (
      editingPars.length !== holes.length ||
      editingPars.some((par) => !Number.isInteger(par) || par < 3 || par > 6)
    ) {
      setMessage("กรุณากำหนด Par แต่ละหลุมเป็น 3, 4, 5 หรือ 6");
      return;
    }

    setSavingPars(true);
    setMessage("");

    const { error } = await supabase
      .from("casual_rounds")
      .update({ hole_pars: editingPars })
      .eq("id", roundId);

    if (error) {
      setMessage(`บันทึก Par ไม่สำเร็จ: ${error.message}`);
      setSavingPars(false);
      return;
    }

    setHoles((current) =>
      current.map((hole, index) => ({
        ...hole,
        par: editingPars[index],
      }))
    );

    setShowParEditor(false);
    setMessage("บันทึก Par เรียบร้อยแล้ว");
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

  const holeSegments: { label: string; holes: Hole[] }[] = [];
  for (let i = 0; i < holes.length; i += 9) {
    const chunk = holes.slice(i, i + 9);
    const segmentIndex = Math.floor(i / 9) + 1;
    holeSegments.push({
      label:
        holes.length <= 9
          ? "TOT"
          : segmentIndex === 1
            ? "OUT"
            : segmentIndex === 2
              ? "IN"
              : `N${segmentIndex * 9}`,
      holes: chunk,
    });
  }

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
        <button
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
            <button
              type="button"
              onClick={() => router.push("/")}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048] transition hover:bg-[#d5e6d2]"
            >
              <span>←</span>
              กลับหน้าหลัก
            </button>

            <button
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

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setShowSummary(!showSummary)}
              className="w-full rounded-xl bg-green-700 px-3 py-3 text-sm font-semibold text-white transition hover:bg-green-800"
            >
              {showSummary ? "ซ่อนสรุป ▲" : "📊 สรุปคะแนน ▼"}
            </button>

            <button
              type="button"
              onClick={() => setShowScorecard(!showScorecard)}
              className="w-full rounded-xl border border-green-700 bg-green-50 px-3 py-3 text-sm font-bold text-green-800 transition hover:bg-green-100"
            >
              {showScorecard ? "ซ่อนสกอร์การ์ด ▲" : "📋 สกอร์การ์ด ▼"}
            </button>
          </div>
        </section>

        {showScorecard && (
          <section className="rounded-3xl border border-green-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-green-900">
                  📋 Scorecard
                </h2>
                <p className="text-xs text-gray-500">
                  {round.course_name} · {round.play_date}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="rounded-lg bg-green-700 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-green-800"
                >
                  {copied ? "✓ ก๊อปแล้ว!" : "📋 ก๊อปสรุปส่งแชท"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowScorecard(false)}
                  className="rounded-lg bg-gray-100 px-2.5 py-1.5 text-xs font-semibold text-gray-600"
                >
                  ปิด ✕
                </button>
              </div>
            </div>

            <div className="space-y-4">
              {holeSegments.map((seg, segIdx) => {
                const segPar = seg.holes.reduce((sum, h) => sum + h.par, 0);

                return (
                  <div
                    key={segIdx}
                    className="overflow-x-auto rounded-2xl border border-gray-200"
                  >
                    <table className="w-full border-collapse text-center text-xs">
                      <thead>
                        <tr className="bg-green-800 text-white">
                          <th className="sticky left-0 z-10 bg-green-800 px-2.5 py-2 text-left font-bold">
                            HOLE
                          </th>
                          {seg.holes.map((h) => (
                            <th
                              key={h.number}
                              className="px-2 py-2 font-bold"
                            >
                              {h.number}
                            </th>
                          ))}
                          <th className="bg-green-900 px-2 py-2 font-bold">
                            {seg.label}
                          </th>
                          {segIdx === holeSegments.length - 1 &&
                            holes.length > 9 && (
                              <th className="bg-green-950 px-2 py-2 font-bold">
                                TOT
                              </th>
                            )}
                        </tr>
                        <tr className="bg-sky-50 font-semibold text-sky-900">
                          <td className="sticky left-0 z-10 bg-sky-50 px-2.5 py-1.5 text-left font-bold">
                            PAR
                          </td>
                          {seg.holes.map((h) => (
                            <td key={h.number} className="px-2 py-1.5">
                              {h.par}
                            </td>
                          ))}
                          <td className="bg-sky-100 px-2 py-1.5 font-bold">
                            {segPar}
                          </td>
                          {segIdx === holeSegments.length - 1 &&
                            holes.length > 9 && (
                              <td className="bg-sky-200 px-2 py-1.5 font-bold">
                                {holes.reduce((sum, h) => sum + h.par, 0)}
                              </td>
                            )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {players.map((player) => {
                          const segStrokes = seg.holes.reduce((sum, h) => {
                            const val = scores[`${player.id}-${h.number}`];
                            return val ? sum + Number(val) : sum;
                          }, 0);
                          const hasSegScore = seg.holes.some((h) => {
                            const val = scores[`${player.id}-${h.number}`];
                            return val !== undefined && val !== "";
                          });

                          const summary = getPlayerSummary(player.id);

                          return (
                            <tr key={player.id} className="bg-white">
                              <td className="sticky left-0 z-10 bg-white px-2.5 py-2 text-left font-bold text-gray-800">
                                {player.player_name}
                              </td>
                              {seg.holes.map((h) => {
                                const raw =
                                  scores[`${player.id}-${h.number}`] ?? "";
                                const num = Number(raw);
                                const hasVal = raw !== "";
                                return (
                                  <td key={h.number} className="p-1">
                                    <span
                                      className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${
                                        hasVal
                                          ? getScoreStyle(num, h.par)
                                          : "text-gray-300"
                                      }`}
                                    >
                                      {hasVal ? num : "-"}
                                    </span>
                                  </td>
                                );
                              })}
                              <td className="bg-gray-50 px-2 py-2 font-bold text-gray-800">
                                {hasSegScore ? segStrokes : "-"}
                              </td>
                              {segIdx === holeSegments.length - 1 &&
                                holes.length > 9 && (
                                  <td className="bg-green-50 px-2 py-2 font-bold text-green-900">
                                    {summary.completed > 0 ? (
                                      <div>
                                        <div>{summary.totalStrokes}</div>
                                        <div className="text-[10px] font-semibold text-green-700">
                                          (
                                          {getDifferenceText(
                                            summary.difference
                                          )}
                                          )
                                        </div>
                                      </div>
                                    ) : (
                                      "-"
                                    )}
                                  </td>
                                )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          </section>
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
                <button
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

                <button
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

              <button
                type="button"
                onClick={openParEditor}
                className="mt-3 w-full rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-sm font-semibold text-green-800"
              >
                ⚙️ แก้ไข Par ของสนาม
              </button>

              <div className="mt-4 grid grid-cols-9 gap-1.5">
                {holes.map((hole, index) => (
                  <button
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

            {showParEditor && (
              <section className="rounded-2xl border border-green-200 bg-white p-4 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-green-900">
                    ตั้งค่า Par ทุกหลุม
                  </h2>

                  <button
                    type="button"
                    onClick={() => setShowParEditor(false)}
                    className="text-sm font-semibold text-gray-500"
                  >
                    ปิด ✕
                  </button>
                </div>

                <p className="mb-4 text-xs text-gray-500">
                  ปรับ Par ของแต่ละหลุมในรอบนี้ได้ตามจริง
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
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowParEditor(false)}
                    disabled={savingPars}
                    className="flex-1 rounded-xl border border-gray-200 px-4 py-3 font-semibold text-gray-600 disabled:opacity-50"
                  >
                    ยกเลิก
                  </button>

                  <button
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

                      <div className="flex shrink-0 items-center gap-2">
                        <button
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

                        <button
                          type="button"
                          onClick={() =>
                            changeScore(player.id, currentHole.number, 1)
                          }
                          className="h-10 w-10 rounded-xl bg-gray-100 text-xl font-bold text-gray-700"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <button
                type="button"
                onClick={saveAllScores}
                disabled={saving}
                className="w-full rounded-xl bg-green-700 px-4 py-4 text-base font-bold text-white shadow-sm transition hover:bg-green-800 disabled:opacity-50"
              >
                {saving ? "กำลังบันทึก..." : "💾 บันทึกคะแนนทุกคน"}
              </button>

              <p className="mt-2 text-center text-xs text-gray-500">
                กดบันทึกเพื่อเก็บคะแนนลงระบบ
              </p>
            </section>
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