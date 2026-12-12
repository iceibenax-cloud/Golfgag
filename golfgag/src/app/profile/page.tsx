"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Profile = {
  id: string;
  member_no: number;
  member_id: string;
  first_name: string;
  last_name: string;
  nickname: string | null;
  birth_date: string;
  phone: string | null;
  username: string;
  handicap_index: number | null;
};

type ScoreStats = {
  hole_in_one: number;
  albatross: number;
  eagle: number;
  birdie: number;
  par_count: number;
  bogey_count: number;
  double_bogey_count: number;
  blowup_count: number;
};

const emptyStats: ScoreStats = {
  hole_in_one: 0,
  albatross: 0,
  eagle: 0,
  birdie: 0,
  par_count: 0,
  bogey_count: 0,
  double_bogey_count: 0,
  blowup_count: 0,
};

function classifyHoleScore(strokes: number, par: number): keyof ScoreStats {
  if (strokes === 1) return "hole_in_one";
  const diff = strokes - par;
  if (diff <= -3) return "albatross";
  if (diff === -2) return "eagle";
  if (diff === -1) return "birdie";
  if (diff === 0) return "par_count";
  if (diff === 1) return "bogey_count";
  if (diff === 2) return "double_bogey_count";
  return "blowup_count";
}

function calculateHandicapIndex(roundDifferentials: number[]): number | null {
  if (roundDifferentials.length === 0) return null;

  // เรียงจากน้อยไปมาก (ผลงานดีสุดอยู่ต้น) แล้วเลือกจำนวนรอบตามมาตรฐานสากลย่อส่วน
  const sorted = [...roundDifferentials].sort((a, b) => a - b);
  const count = sorted.length;

  let takeCount = 1;
  if (count >= 20) takeCount = 8;
  else if (count >= 19) takeCount = 7;
  else if (count >= 17) takeCount = 6;
  else if (count >= 15) takeCount = 5;
  else if (count >= 12) takeCount = 4;
  else if (count >= 9) takeCount = 3;
  else if (count >= 6) takeCount = 2;
  else takeCount = 1;

  const selected = sorted.slice(0, takeCount);
  const avg = selected.reduce((sum, val) => sum + val, 0) / selected.length;

  return Math.round(avg * 10) / 10;
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [scoreStats, setScoreStats] = useState<ScoreStats>(emptyStats);
  const [calculatedHandicap, setCalculatedHandicap] = useState<number | null>(
    null
  );
  const [roundsCountForHcp, setRoundsCountForHcp] = useState<number>(0);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [statsMessage, setStatsMessage] = useState("");

  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [pinMessage, setPinMessage] = useState("");

  useEffect(() => {
    async function loadProfile() {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        window.location.href = "/login";
        return;
      }

      setEmail(user.email || "");

      const { data, error } = await supabase
        .from("profiles")
        .select(
          "id, member_no, member_id, first_name, last_name, nickname, birth_date, phone, username, handicap_index"
        )
        .eq("id", user.id)
        .single();

      if (error) {
        setMessage("โหลดข้อมูลไม่สำเร็จ: " + error.message);
      } else {
        setProfile(data as Profile);
      }

      const combinedStats: ScoreStats = { ...emptyStats };
      const roundDifferentials: number[] = [];

      // 1. ดึงสถิติจากรอบในก๊วน (RPC เดิม)
      const { data: statsData, error: statsError } =
        await supabase.rpc("get_my_golf_statistics");

      if (statsError) {
        setStatsMessage("โหลดสถิติก๊วนไม่สำเร็จ: " + statsError.message);
      } else if (statsData && statsData.length > 0) {
        combinedStats.hole_in_one += Number(statsData[0].hole_in_one || 0);
        combinedStats.albatross += Number(statsData[0].albatross || 0);
        combinedStats.eagle += Number(statsData[0].eagle || 0);
        combinedStats.birdie += Number(statsData[0].birdie || 0);
        combinedStats.par_count += Number(statsData[0].par_count || 0);
        combinedStats.bogey_count += Number(statsData[0].bogey_count || 0);
        combinedStats.double_bogey_count += Number(
          statsData[0].double_bogey_count || 0
        );
        combinedStats.blowup_count += Number(statsData[0].blowup_count || 0);
      }

      // 1b. ดึงคะแนนรายรอบของรอบในก๊วนเพื่อคำนวณ Handicap
      const { data: myGroupPlayers } = await supabase
        .from("golf_round_players")
        .select("id, round_id")
        .eq("user_id", user.id);

      if (myGroupPlayers && myGroupPlayers.length > 0) {
        const groupPlayerIds = myGroupPlayers.map((p) => p.id);
        const groupRoundIds = Array.from(
          new Set(myGroupPlayers.map((p) => p.round_id))
        );

        const playerToRound: Record<string, string> = {};
        myGroupPlayers.forEach((p) => {
          playerToRound[p.id] = p.round_id;
        });

        const { data: groupRoundsData } = await supabase
          .from("golf_rounds")
          .select("id, hole_count")
          .in("id", groupRoundIds);

        const holeCountByRound: Record<string, number> = {};
        (groupRoundsData || []).forEach((r: any) => {
          holeCountByRound[r.id] = Number(r.hole_count || 18);
        });

        // ดึง Par ของแต่ละหลุมจาก golf_round_layouts + golf_course_layouts
        const { data: layoutRows } = await supabase
          .from("golf_round_layouts")
          .select(`
            round_id,
            play_order,
            golf_course_layouts (
              hole_count,
              hole_pars
            )
          `)
          .in("round_id", groupRoundIds)
          .order("play_order", { ascending: true });

        const parByRoundHole: Record<string, Record<number, number>> = {};
        const holeCounterByRound: Record<string, number> = {};

        (layoutRows || []).forEach((item: any) => {
          const rId = item.round_id;
          const layout = Array.isArray(item.golf_course_layouts)
            ? item.golf_course_layouts[0]
            : item.golf_course_layouts;
          if (!layout) return;

          if (!parByRoundHole[rId]) parByRoundHole[rId] = {};
          if (!holeCounterByRound[rId]) holeCounterByRound[rId] = 1;

          const count = Number(layout.hole_count || 9);
          const pars = Array.isArray(layout.hole_pars) ? layout.hole_pars : [];

          for (let i = 0; i < count; i++) {
            const holeNum = holeCounterByRound[rId]++;
            parByRoundHole[rId][holeNum] = Number(pars[i] ?? 4);
          }
        });

        const { data: groupScoresData } = await supabase
          .from("golf_round_scores")
          .select("player_id, hole_number, strokes")
          .in("player_id", groupPlayerIds);

        const perRoundAgg: Record<
          string,
          { strokesSum: number; parSum: number; holesPlayed: number }
        > = {};

        (groupScoresData || []).forEach((sc: any) => {
          const strokes = Number(sc.strokes);
          if (!strokes || strokes <= 0) return;

          const rId = playerToRound[sc.player_id];
          if (!rId) return;

          const holeNum = Number(sc.hole_number);
          const par = parByRoundHole[rId]?.[holeNum] ?? 4;

          if (!perRoundAgg[rId]) {
            perRoundAgg[rId] = { strokesSum: 0, parSum: 0, holesPlayed: 0 };
          }
          perRoundAgg[rId].strokesSum += strokes;
          perRoundAgg[rId].parSum += par;
          perRoundAgg[rId].holesPlayed += 1;
        });

        Object.entries(perRoundAgg).forEach(([rId, agg]) => {
          if (agg.holesPlayed > 0) {
            const diff = agg.strokesSum - agg.parSum;
            const scaledDiff =
              agg.holesPlayed < 18 ? (diff / agg.holesPlayed) * 18 : diff;
            roundDifferentials.push(scaledDiff);
          }
        });
      }

      // 2. ดึงสถิติและคะแนนเฉพาะ "ตัวฉัน" (is_me = true) จากรอบ "เริ่มออกรอบ"
      const { data: casualRounds, error: casualRoundsError } = await supabase
        .from("casual_rounds")
        .select("id, hole_pars")
        .eq("user_id", user.id);

      if (!casualRoundsError && casualRounds && casualRounds.length > 0) {
        const roundIds = casualRounds.map((r) => r.id);
        const parsByRoundId: Record<string, number[]> = {};
        casualRounds.forEach((r) => {
          parsByRoundId[r.id] = Array.isArray(r.hole_pars)
            ? r.hole_pars.map((p: any) => Number(p) || 4)
            : [];
        });

        const { data: myCasualPlayers, error: myPlayersError } = await supabase
          .from("casual_round_players")
          .select("id, round_id")
          .in("round_id", roundIds)
          .eq("is_me", true);

        if (!myPlayersError && myCasualPlayers && myCasualPlayers.length > 0) {
          const myPlayerIds = myCasualPlayers.map((p) => p.id);
          const playerRoundMap: Record<string, string> = {};
          myCasualPlayers.forEach((p) => {
            playerRoundMap[p.id] = p.round_id;
          });

          const { data: casualScores, error: casualScoresError } =
            await supabase
              .from("casual_round_scores")
              .select("player_id, hole_number, strokes")
              .in("player_id", myPlayerIds);

          if (!casualScoresError && casualScores) {
            const casualAgg: Record<
              string,
              { strokesSum: number; parSum: number; holesPlayed: number }
            > = {};

            casualScores.forEach((s) => {
              const rId = playerRoundMap[s.player_id];
              const roundPars = parsByRoundId[rId] || [];
              const par = roundPars[Number(s.hole_number) - 1] ?? 4;
              const strokes = Number(s.strokes);

              if (strokes > 0) {
                const statKey = classifyHoleScore(strokes, par);
                combinedStats[statKey] += 1;

                if (!casualAgg[rId]) {
                  casualAgg[rId] = {
                    strokesSum: 0,
                    parSum: 0,
                    holesPlayed: 0,
                  };
                }
                casualAgg[rId].strokesSum += strokes;
                casualAgg[rId].parSum += par;
                casualAgg[rId].holesPlayed += 1;
              }
            });

            Object.values(casualAgg).forEach((agg) => {
              if (agg.holesPlayed > 0) {
                const diff = agg.strokesSum - agg.parSum;
                const scaledDiff =
                  agg.holesPlayed < 18 ? (diff / agg.holesPlayed) * 18 : diff;
                roundDifferentials.push(scaledDiff);
              }
            });
          }
        }
      }

      setScoreStats(combinedStats);
      setRoundsCountForHcp(roundDifferentials.length);
      const computedHcp = calculateHandicapIndex(roundDifferentials);
      setCalculatedHandicap(computedHcp);
      setLoading(false);
    }

    loadProfile();
  }, []);

  async function saveProfile() {
    if (!profile) return;

    setSaving(true);
    setMessage("");

    const { error } = await supabase
      .from("profiles")
      .update({
        first_name: profile.first_name,
        last_name: profile.last_name,
        nickname: profile.nickname || null,
        birth_date: profile.birth_date,
        phone: profile.phone || null,
      })
      .eq("id", profile.id);

    setMessage(
      error
        ? "บันทึกไม่สำเร็จ: " + error.message
        : "บันทึกข้อมูลเรียบร้อยแล้ว!"
    );

    setSaving(false);
  }

  async function savePin() {
    setPinMessage("");

    if (!/^\d{4}$/.test(pin)) {
      setPinMessage("PIN ต้องเป็นตัวเลข 4 หลัก");
      return;
    }

    if (pin !== confirmPin) {
      setPinMessage("PIN ทั้งสองช่องไม่ตรงกัน");
      return;
    }

    setSavingPin(true);

    const { error } = await supabase.rpc("set_my_pin", {
      p_pin: pin,
    });

    if (error) {
      setPinMessage("บันทึก PIN ไม่สำเร็จ: " + error.message);
    } else {
      setPinMessage("ตั้ง PIN เรียบร้อยแล้ว!");
      setPin("");
      setConfirmPin("");
    }

    setSavingPin(false);
  }

  async function logout() {
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-8 text-center">
        กำลังโหลดข้อมูล...
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-8 text-center">
        {message || "ไม่พบข้อมูลสมาชิก"}
        <button data-golf-button="secondary"
          onClick={() => (window.location.href = "/")}
          className="mt-5 w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white"
        >
          กลับหน้าหลัก
        </button>
      </main>
    );
  }

  const displayHandicap = calculatedHandicap ?? profile.handicap_index;
  const formattedHandicap =
    displayHandicap == null
      ? "—"
      : displayHandicap > 0
        ? `+${displayHandicap.toFixed(1)}`
        : displayHandicap.toFixed(1);

  const stats = [
    {
      label: "Hole in One",
      short: "HIO",
      value: scoreStats.hole_in_one,
      emoji: "🏆",
      color: "bg-amber-50 text-amber-700 border-amber-100",
    },
    {
      label: "Albatross",
      short: "ALBATROSS",
      value: scoreStats.albatross,
      emoji: "🦅",
      color: "bg-purple-50 text-purple-700 border-purple-100",
    },
    {
      label: "Eagle",
      short: "EAGLE",
      value: scoreStats.eagle,
      emoji: "🦅",
      color: "bg-blue-50 text-blue-700 border-blue-100",
    },
    {
      label: "Birdie",
      short: "BIRDIE",
      value: scoreStats.birdie,
      emoji: "🐦",
      color: "bg-cyan-50 text-cyan-700 border-cyan-100",
    },
    {
      label: "Par",
      short: "PAR",
      value: scoreStats.par_count,
      emoji: "⛳",
      color: "bg-green-50 text-green-700 border-green-100",
    },
    {
      label: "Bogey",
      short: "BOGEY",
      value: scoreStats.bogey_count,
      emoji: "➕",
      color: "bg-yellow-50 text-yellow-700 border-yellow-100",
    },
    {
      label: "Double Bogey",
      short: "DOUBLE",
      value: scoreStats.double_bogey_count,
      emoji: "➕➕",
      color: "bg-orange-50 text-orange-700 border-orange-100",
    },
    {
      label: "เละ",
      short: "TRIPLE+",
      value: scoreStats.blowup_count,
      emoji: "💥",
      color: "bg-red-50 text-red-700 border-red-100",
    },
  ];

  const totalScores = stats.reduce(
    (total, stat) => total + stat.value,
    0
  );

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

        <section className="rounded-3xl bg-[#2f7048] p-6 text-white shadow-sm">
          <div className="text-3xl">⛳</div>
          <h1 className="mt-3 text-2xl font-bold">My Profile</h1>
          <p className="mt-1 text-sm text-green-100">กอล์ฟๆ แก๊กๆ</p>

          <div className="mt-5">
            <p className="text-sm text-green-100">Nickname</p>
            <p className="text-2xl font-bold">
              {profile.nickname || "ยังไม่ได้ตั้งชื่อเล่น"}
            </p>
            <p className="mt-1 text-sm text-green-100">
              @{profile.username}
            </p>
            <p className="mt-3 text-sm text-green-100">Member ID</p>
            <p className="text-xl font-bold tracking-widest">
              {profile.member_id}
            </p>
          </div>
        </section>

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="mb-5 text-lg font-bold">ข้อมูลส่วนตัว</h2>

          {[
            { key: "first_name", label: "ชื่อ" },
            { key: "last_name", label: "นามสกุล" },
            { key: "nickname", label: "Nickname" },
            { key: "phone", label: "เบอร์โทรศัพท์" },
          ].map((field) => (
            <div key={field.key} className="mb-4">
              <label className="mb-1 block text-sm font-medium">
                {field.label}
              </label>
              <input
                value={
                  (profile[field.key as keyof Profile] as string) || ""
                }
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    [field.key]: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-gray-200 px-4 py-3"
              />
            </div>
          ))}

          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium">วันเกิด</label>
            <input
              type="date"
              value={profile.birth_date || ""}
              onChange={(e) =>
                setProfile({ ...profile, birth_date: e.target.value })
              }
              className="w-full rounded-xl border border-gray-200 px-4 py-3"
            />
          </div>

          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium">Email</label>
            <input
              disabled
              value={email}
              className="w-full rounded-xl border border-gray-200 bg-gray-100 px-4 py-3"
            />
          </div>

          <button data-golf-button="secondary"
            onClick={saveProfile}
            disabled={saving}
            className="w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white disabled:opacity-50"
          >
            {saving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
          </button>

          {message && (
            <p className="mt-4 text-center text-sm">{message}</p>
          )}
        </section>

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">ตั้ง PIN 4 หลัก</h2>
          <p className="mb-5 text-sm text-gray-500">
            ใช้ PIN สำหรับยืนยันตัวตนภายในแอป
          </p>

          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium">PIN ใหม่</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoComplete="new-password"
              value={pin}
              onChange={(e) =>
                setPin(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              placeholder="กรอกตัวเลข 4 หลัก"
              className="w-full rounded-xl border border-gray-200 px-4 py-3"
            />
          </div>

          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium">
              ยืนยัน PIN อีกครั้ง
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoComplete="new-password"
              value={confirmPin}
              onChange={(e) =>
                setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              placeholder="กรอก PIN อีกครั้ง"
              className="w-full rounded-xl border border-gray-200 px-4 py-3"
            />
          </div>

          <button data-golf-button="primary"
            onClick={savePin}
            disabled={savingPin}
            className="w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white disabled:opacity-50"
          >
            {savingPin ? "กำลังบันทึก..." : "บันทึก PIN"}
          </button>

          {pinMessage && (
            <p className="mt-4 text-center text-sm">{pinMessage}</p>
          )}
        </section>

        <section className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold">Golf Statistics</h2>
              <p className="mt-1 text-xs text-gray-500">
                สรุปผลงานการเล่นกอล์ฟของคุณ (รวมรอบก๊วนและเริ่มออกรอบ)
              </p>
            </div>
            <span className="text-3xl">📊</span>
          </div>

          <div className="mb-5 rounded-2xl bg-[#2f7048] p-5 text-white">
            <p className="text-sm text-green-100">Handicap Index</p>
            <div className="mt-1 flex items-end justify-between">
              <p className="text-4xl font-bold">{formattedHandicap}</p>
              <span className="text-sm text-green-100">
                {displayHandicap == null
                  ? "ยังไม่มีข้อมูล"
                  : `จาก ${roundsCountForHcp} รอบ`}
              </span>
            </div>
          </div>

          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-bold">สถิติแต่ละประเภท</p>
            <p className="text-xs text-gray-400">
              รวม {totalScores.toLocaleString("th-TH")} ครั้ง
            </p>
          </div>

          {statsMessage && (
            <p className="mb-3 text-center text-sm text-red-600">
              {statsMessage}
            </p>
          )}

          <div className="grid grid-cols-3 gap-3">
            {stats.map((stat) => (
              <div
                key={stat.short}
                className={`rounded-2xl border p-4 ${stat.color}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wide">
                    {stat.short}
                  </span>
                  <span className="text-lg">{stat.emoji}</span>
                </div>

                <p className="mt-2 text-3xl font-bold">
                  {stat.value.toLocaleString("th-TH")}
                </p>

                <p className="mt-1 text-xs opacity-80">
                  {stat.label}
                </p>
              </div>
            ))}
          </div>

          <p className="mt-4 text-center text-xs text-gray-400">
            เละ = Triple Bogey ขึ้นไป
          </p>
        </section>

        <button data-golf-button="danger-soft"
          onClick={logout}
          className="w-full rounded-xl border border-red-200 bg-white py-3 font-semibold text-red-600"
        >
          ออกจากระบบ
        </button>
      </div>
    </main>
  );
}