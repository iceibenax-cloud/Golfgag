"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { supportsTournamentMatchPlay } from "./matchPlaySupport";
import { supportsTeamScorecard } from "./teamScorecardSupport";
import { supportsTournamentScorecard, tournamentScorecardFormats } from "./strokeScorecardSupport";

type Course = {
  id: string;
  course_name: string;
  province: string | null;
};

type Layout = {
  id: string;
  layout_name: string;
  hole_count: number;
  hole_pars: number[] | null;
};

const field =
  "mt-2 w-full rounded-xl border border-green-200 bg-white p-3 text-sm text-[#24452f]";

const section =
  "space-y-4 rounded-3xl bg-white p-5 shadow-sm";
const minCourseSearchLength = 2;
const maxCourseSearchResults = 8;

const formats = [
  { value: "stroke_play", label: "Stroke Play" },
  { value: "scramble", label: "Scramble" },
  { value: "match_play", label: "Match Play" },
  { value: "stableford", label: "Stableford" },
  { value: "four_ball", label: "Four-Ball" },
  { value: "foursomes", label: "Foursomes" },
  { value: "custom", label: "Custom" },
];

const scoringOptions: Record<string, string[]> = {
  stroke_play: [
    "gross", "net", "system_36", "double_peoria"
  ],
  scramble: ["gross", "net"],
  four_ball: ["gross", "net"],
  foursomes: ["gross", "net"],
  match_play: ["match_play"],
  stableford: ["stableford"],
  custom: ["custom"],
};

const scoringLabels: Record<string, string> = {
  gross: "Gross Score",
  net: "Net Score",
  system_36: "System 36",
  double_peoria: "Double Peoria",
  match_play: "Match Play",
  stableford: "Stableford",
  custom: "Custom",
};

export default function TournamentForm({
  tournamentId
}: {
  tournamentId?: string;
}) {
  const isEdit = Boolean(tournamentId);
  const [initialLoading, setInitialLoading] = useState(isEdit);
  const [initialError, setInitialError] = useState("");
  const [coverImage, setCoverImage] = useState<string | null>(null);


  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [description, setDescription] = useState("");

  const [courses, setCourses] = useState<Course[]>([]);
  const [layouts, setLayouts] = useState<Layout[]>([]);
  const [search, setSearch] = useState("");
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const courseId = selectedCourse?.id ?? "";
  const courseKeyword = search.trim();
  const showCourseResults = !selectedCourse && courseKeyword.length >= minCourseSearchLength;
  const [selected, setSelected] = useState<string[]>([]);

  const [type, setType] = useState("");
  const [format, setFormat] = useState("");
  const [scoring, setScoring] = useState("");
  const [teamSize, setTeamSize] = useState(0);
  const teamScorecardSupported = supportsTeamScorecard(type, format, scoring);
  const matchPlaySupported = supportsTournamentMatchPlay(type, format, scoring);
  const scorecardSupported = supportsTournamentScorecard(type, format, scoring) || matchPlaySupported || teamScorecardSupported;
  const manualCustom = format === "custom" && scoring === "custom";
  const scorecardUnsupported = Boolean(scoring) && !scorecardSupported && !manualCustom;

  const [flight, setFlight] = useState("");
  const [lady, setLady] = useState<boolean | null>(null);
  const [flightA, setFlightA] = useState("");
  const [flightB, setFlightB] = useState("");

  const [maxPlayers, setMaxPlayers] = useState("");
  const [fee, setFee] = useState("");
  const [deadline, setDeadline] = useState("");
  const [startType, setStartType] = useState("");
  const [visibility, setVisibility] = useState("");

  const [loading, setLoading] = useState(false);
  const [courseSearchError, setCourseSearchError] = useState("");
  const [layoutLoading, setLayoutLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!tournamentId) return;

    let active = true;

    async function loadTournament() {
      setInitialLoading(true);
      setInitialError("");

      try {
        const { data: auth, error: authError } =
          await supabase.auth.getUser();

        if (authError || !auth.user) {
          throw new Error("กรุณาเข้าสู่ระบบก่อน");
        }

        const { data: t, error: tError } = await supabase
          .from("golf_tournaments")
          .select("id,tournament_name,tournament_date,tee_off_time,description,cover_image_url,golf_course_id,competition_type,competition_format,scoring_method,team_size,max_players,entry_fee,registration_deadline,start_type,visibility,flight_enabled,flight_lady_enabled,flight_assignment_method,flight_a_max,flight_b_max,status,created_by")
          .eq("id", tournamentId)
          .eq("created_by", auth.user.id)
          .eq("status", "draft")
          .single();

        if (tError || !t) {
          throw new Error(
            "ไม่พบการแข่งขัน หรือคุณไม่มีสิทธิ์แก้ไข"
          );
        }

        const [courseResult, layoutResult] = await Promise.all([
          supabase
            .from("golf_courses")
            .select("id,course_name,province")
            .eq("id", t.golf_course_id)
            .single(),

          supabase
            .from("golf_tournament_layouts")
            .select("golf_course_layout_id,play_order")
            .eq("tournament_id", tournamentId)
            .order("play_order")
        ]);

        if (courseResult.error) throw courseResult.error;
        if (layoutResult.error) throw layoutResult.error;

        if (!active) return;

        setName(t.tournament_name);
        setDate(t.tournament_date);
        setTime(t.tee_off_time.slice(0, 5));
        setDescription(t.description ?? "");
        setCoverImage(t.cover_image_url ?? null);

        setSelectedCourse(courseResult.data as Course);
        setSearch("");
        setCourses([]);

        setSelected(
          (layoutResult.data ?? []).map(
            l => l.golf_course_layout_id
          )
        );

        setType(t.competition_type);
        setFormat(t.competition_format);
        setScoring(t.scoring_method);
        setTeamSize(t.team_size);

        setFlight(
          t.flight_enabled
            ? t.flight_assignment_method
            : "none"
        );

        setLady(t.flight_lady_enabled);
        setFlightA(String(t.flight_a_max));
        setFlightB(String(t.flight_b_max));

        setMaxPlayers(String(t.max_players));
        setFee(String(t.entry_fee));

        setDeadline(
          t.registration_deadline
            ? new Date(
                new Date(t.registration_deadline).getTime()
                + 7 * 60 * 60 * 1000
              ).toISOString().slice(0, 16)
            : ""
        );

        setStartType(t.start_type);
        setVisibility(t.visibility);

      } catch (err) {
        console.error(err);

        if (active) {
          setInitialError(
            typeof err === "object" &&
            err !== null &&
            "message" in err
              ? String(err.message)
              : "ไม่สามารถโหลดข้อมูลการแข่งขันได้"
          );
        }
      } finally {
        if (active) setInitialLoading(false);
      }
    }

    loadTournament();

    return () => {
      active = false;
    };
  }, [tournamentId]);


  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  useEffect(() => {
    if (initialLoading || initialError || !showCourseResults) return;

    let active = true;

    const timer = setTimeout(async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();

        if (!auth.user) {
          throw new Error("กรุณาเข้าสู่ระบบก่อน");
        }

        const keyword = courseKeyword;

        const provinceAliases: Record<string, string> = {
          "bangkok": "กรุงเทพมหานคร",
          "bkk": "กรุงเทพมหานคร",
          "krungthep": "กรุงเทพมหานคร",
          "am natcharoen": "อำนาจเจริญ",
          "amnatcharoen": "อำนาจเจริญ",
          "angthong": "อ่างทอง",
          "ayutthaya": "พระนครศรีอยุธยา",
          "phranakhonsiayutthaya": "พระนครศรีอยุธยา",
          "buengkan": "บึงกาฬ",
          "buriram": "บุรีรัมย์",
          "chachoengsao": "ฉะเชิงเทรา",
          "chainat": "ชัยนาท",
          "chaiyaphum": "ชัยภูมิ",
          "chanthaburi": "จันทบุรี",
          "chiangmai": "เชียงใหม่",
          "chiangrai": "เชียงราย",
          "chonburi": "ชลบุรี",
          "chumphon": "ชุมพร",
          "kalasin": "กาฬสินธุ์",
          "kamphaengphet": "กำแพงเพชร",
          "kanchanaburi": "กาญจนบุรี",
          "khonkaen": "ขอนแก่น",
          "krabi": "กระบี่",
          "lampang": "ลำปาง",
          "lamphun": "ลำพูน",
          "loei": "เลย",
          "lopburi": "ลพบุรี",
          "maehongson": "แม่ฮ่องสอน",
          "mahasarakham": "มหาสารคาม",
          "mukdahan": "มุกดาหาร",
          "nakhonnayok": "นครนายก",
          "nakhonpathom": "นครปฐม",
          "nakhonphanom": "นครพนม",
          "nakhonratchasima": "นครราชสีมา",
          "korat": "นครราชสีมา",
          "nakhonsawan": "นครสวรรค์",
          "nakhonsithammarat": "นครศรีธรรมราช",
          "nan": "น่าน",
          "narathiwat": "นราธิวาส",
          "nongbualamphu": "หนองบัวลำภู",
          "nongkhai": "หนองคาย",
          "nonthaburi": "นนทบุรี",
          "pathumthani": "ปทุมธานี",
          "pattani": "ปัตตานี",
          "phangnga": "พังงา",
          "phatthalung": "พัทลุง",
          "phayao": "พะเยา",
          "phetchabun": "เพชรบูรณ์",
          "phetchaburi": "เพชรบุรี",
          "phichit": "พิจิตร",
          "phitsanulok": "พิษณุโลก",
          "phrae": "แพร่",
          "phuket": "ภูเก็ต",
          "prachinburi": "ปราจีนบุรี",
          "prachuapkhirikhan": "ประจวบคีรีขันธ์",
          "ranong": "ระนอง",
          "ratchaburi": "ราชบุรี",
          "rayong": "ระยอง",
          "roiet": "ร้อยเอ็ด",
          "sakaeo": "สระแก้ว",
          "sakonnakhon": "สกลนคร",
          "samutprakan": "สมุทรปราการ",
          "samutsakhon": "สมุทรสาคร",
          "samutsongkhram": "สมุทรสงคราม",
          "saraburi": "สระบุรี",
          "satun": "สตูล",
          "singburi": "สิงห์บุรี",
          "sisaket": "ศรีสะเกษ",
          "srisaket": "ศรีสะเกษ",
          "songkhla": "สงขลา",
          "sukhothai": "สุโขทัย",
          "suphanburi": "สุพรรณบุรี",
          "suratthani": "สุราษฎร์ธานี",
          "surin": "สุรินทร์",
          "tak": "ตาก",
          "trang": "ตรัง",
          "trat": "ตราด",
          "ubonratchathani": "อุบลราชธานี",
          "udonthani": "อุดรธานี",
          "uthaithani": "อุทัยธานี",
          "uttaradit": "อุตรดิตถ์",
          "yala": "ยะลา",
          "yasothon": "ยโสธร"
        };

        const normalizedKeyword = keyword
          .toLowerCase()
          .replace(/[\s-]+/g, "");

        const provinceKeyword =
          provinceAliases[normalizedKeyword] ?? keyword;

        const baseQuery = () => supabase
          .from("golf_courses")
          .select("id,course_name,province")
          .order("course_name")
          .order("id")
          .limit(maxCourseSearchResults);

        const contains = (value: string) =>
          "%" + value.replace(/[\\%_]/g, "\\$&") + "%";

        const [byName, byProvince] = await Promise.all([
          baseQuery().ilike("course_name", contains(keyword)),
          baseQuery().ilike("province", contains(provinceKeyword)),
        ]);

        if (byName.error) throw byName.error;
        if (byProvince.error) throw byProvince.error;

        if (active) {
          const byId = new Map(
            [...(byName.data ?? []), ...(byProvince.data ?? [])].map(course => [course.id, course])
          );
          setCourses(Array.from(byId.values()).slice(0, maxCourseSearchResults));
        }

      } catch (err) {
        console.error(err);
        if (active) {
          setCourses([]);
          setCourseSearchError("ค้นหาสนามไม่สำเร็จ ลองพิมพ์ใหม่อีกครั้ง");
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [courseKeyword, showCourseResults, initialLoading, initialError]);

  useEffect(() => {
    let active = true;

    async function loadLayouts() {
      if (!courseId) {
        setLayouts([]);
        setLayoutLoading(false);
        return;
      }

      setLayoutLoading(true);

      try {
        const { data, error } = await supabase
          .from("golf_course_layouts")
          .select("id,layout_name,hole_count,hole_pars")
          .eq("golf_course_id", courseId)
          .order("layout_name");

        if (error) throw error;

        if (active) {
          setLayouts((data ?? []) as Layout[]);
        }
      } catch (err) {
        console.error(err);

        if (active) {
          setError("ไม่สามารถโหลด Course ได้");
        }
      } finally {
        if (active) setLayoutLoading(false);
      }
    }

    loadLayouts();

    return () => {
      active = false;
    };
  }, [courseId]);

  const chosenLayouts = selected
    .map(id => layouts.find(l => l.id === id))
    .filter((l): l is Layout => Boolean(l));

  const totalHoles = chosenLayouts.reduce(
    (sum, l) => sum + l.hole_count, 0
  );

  const totalPar = chosenLayouts.reduce(
    (sum, l) =>
      sum + (l.hole_pars ?? []).reduce(
        (a, b) => a + b, 0
      ), 0
  );

  function validLayout(l: Layout) {
    return (
      [9, 18].includes(l.hole_count) &&
      Array.isArray(l.hole_pars) &&
      l.hole_pars.length === l.hole_count &&
      l.hole_pars.every(
        p => Number.isInteger(p) && p >= 3 && p <= 6
      )
    );
  }

  function toggleLayout(id: string) {
    setSelected(old =>
      old.includes(id)
        ? old.filter(x => x !== id)
        : [...old, id]
    );
  }

  function changeType(value: string) {
    setType(value);
    setFormat("");
    setScoring("");
    setTeamSize(0);
  }

  function changeFormat(value: string) {
    setFormat(value);
    setScoring("");

    if (["four_ball", "foursomes"].includes(value)) {
      setTeamSize(2);
    } else {
      setTeamSize(0);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || initialLoading || initialError) return;

    setError("");

    function fail(message: string) {
      setError(message);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    if (!name.trim() || !date || !time) {
      return fail("กรุณากรอกข้อมูลการแข่งขันให้ครบ");
    }

    if (!courseId || !selected.length) {
      return fail("กรุณาเลือกสนามและ Course");
    }

    if (layoutLoading ||
        chosenLayouts.length !== selected.length ||
        chosenLayouts.some(l => !validLayout(l))) {
      return fail("ข้อมูล Course ไม่สมบูรณ์");
    }

    if (![9, 18, 27, 36].includes(totalHoles)) {
      return fail("รองรับ 9, 18, 27 และ 36 หลุม");
    }

    if (["system_36", "double_peoria"].includes(scoring)
        && totalHoles !== 18) {
      return fail("ระบบคะแนนนี้รองรับเฉพาะ 18 หลุม");
    }

    if (scoring === "double_peoria") {
      const pars = chosenLayouts.flatMap(l => l.hole_pars ?? []);
      if (![pars.slice(0, 9), pars.slice(9, 18)].every(nine => [3, 4, 5].every(par => nine.includes(par)))) {
        return fail("Double Peoria ต้องมีพาร์ 3, 4 และ 5 ครบทั้งสองครึ่ง");
      }
    }

    if (!type || !format || !scoring || !flight || !startType || !visibility) {
      return fail("กรุณาเลือกประเภทการแข่งขัน รูปแบบ ระบบคะแนน Flight การปล่อยตัว และการมองเห็นให้ครบ");
    }
    if (!(scoringOptions[format] ?? []).includes(scoring)) {
      return fail("กรุณาเลือกระบบคะแนนให้ถูกต้อง");
    }
    if (flight !== "none" && lady === null) {
      return fail("กรุณาเลือกว่าจะแยก Flight Lady หรือไม่");
    }
    if (type === "team" && ![2, 3, 4].includes(teamSize)) {
      return fail("กรุณาเลือกจำนวนสมาชิกต่อทีม");
    }
    const players = Number(maxPlayers);
    const size = type === "team" ? teamSize : 1;

    if (!Number.isInteger(players) ||
        players < size || players % size !== 0) {
      return fail("จำนวนผู้แข่งขันไม่ถูกต้อง");
    }

    if (!fee.trim() ||
        !Number.isFinite(Number(fee)) ||
        Number(fee) < 0) {
      return fail("ค่าสมัครไม่ถูกต้อง");
    }

    if (flight === "handicap_range") {
      const a = Number(flightA);
      const b = Number(flightB);

      if (!flightA.trim() || !flightB.trim() ||
          !Number.isFinite(a) || !Number.isFinite(b) ||
          a < -54 || b > 54 || a >= b) {
        return fail("ช่วง Handicap ไม่ถูกต้อง");
      }
    }

    setSaving(true);

    try {
      const { data, error } = await supabase.rpc(
        isEdit
          ? "update_golf_tournament"
          : "create_golf_tournament_v2",
        {
          ...(tournamentId
            ? { p_tournament_id: tournamentId }
            : {}),
          p_tournament_name: name.trim(),
          p_tournament_date: date,
          p_tee_off_time: time,
          p_golf_course_id: courseId,
          p_layout_ids: selected,

          p_competition_type: type,
          p_competition_format: format,
          p_scoring_method: scoring,
          p_team_size: size,

          p_max_players: players,
          p_entry_fee: Number(fee),

          p_registration_deadline: deadline
            ? `${deadline}:00+07:00`
            : null,

          p_start_type: startType,
          p_visibility: visibility,
          p_description: description.trim() || null,
          p_cover_image_url: coverImage,

          p_flight_enabled: flight !== "none",
          p_flight_lady_enabled:
            flight !== "none" && lady === true,

          p_flight_assignment_method:
            flight === "none"
              ? "handicap_range"
              : flight,

          p_flight_a_max:
            flight === "handicap_range"
              ? Number(flightA) : 12,

          p_flight_b_max:
            flight === "handicap_range"
              ? Number(flightB) : 24,
        }
      );

      if (error) throw error;
      if (!data) throw new Error("ไม่พบ Tournament ID");

      setName(""); setDate(""); setTime(""); setDescription("");
      setSearch(""); setSelectedCourse(null); setCourses([]);
      setCourseSearchError(""); setSelected([]); setLayouts([]);
      setType(""); setFormat(""); setScoring(""); setTeamSize(0);
      setFlight(""); setLady(null); setFlightA(""); setFlightB("");
      setMaxPlayers(""); setFee(""); setDeadline("");
      setStartType(""); setVisibility("");
      alert(
        isEdit
          ? "บันทึกการแก้ไขสำเร็จ!"
          : "สร้างการแข่งขันสำเร็จ!"
      );
      window.location.replace("/tournament");

    } catch (err) {
      console.error(err);

      const message =
        typeof err === "object" &&
        err !== null &&
        "message" in err
          ? String(err.message)
          : "ไม่สามารถบันทึกการแข่งขันได้";

      fail(message);
    } finally {
      setSaving(false);
    }
  }

  if (initialLoading || initialError) {
    return (
      <main className="min-h-screen bg-[#f5f7ef] p-6 text-[#24452f]">
        <div className="mx-auto max-w-2xl space-y-4">
          <a data-golf-button="secondary"
            href="/tournament"
            className="inline-block rounded-xl bg-white px-4 py-2 shadow-sm"
          >
            ← กลับ
          </a>
          <div className="rounded-2xl bg-white p-6 text-center">
            {initialError || "กำลังโหลดข้อมูลการแข่งขัน..."}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">

        <div className="flex items-center gap-3">
          <Link data-golf-button="secondary"
            href="/tournament"
            className="rounded-xl bg-white px-4 py-2 shadow-sm"
          >
            ←
          </Link>
          <h1 className="text-xl font-bold">
            {isEdit ? "แก้ไขการแข่งขัน" : "สร้างการแข่งขัน"}
          </h1>
        </div>

        <header className="rounded-3xl bg-[#244b35] p-6 text-white">
          <h2 className="text-2xl font-bold">
            {isEdit
              ? "✏️ Edit Tournament"
              : "🏆 Create Tournament"}
          </h2>
          <p className="mt-2 text-sm text-green-100">
            {isEdit
              ? "แก้ไขรายละเอียดการแข่งขันของคุณ"
              : "กำหนดรายละเอียดการแข่งขันของคุณ"}
          </p>
        </header>

        {error && (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        <form autoComplete="off" onSubmit={submit} className="space-y-5">

          <section className={section}>
            <h2 className="text-lg font-bold">
              1. ข้อมูลการแข่งขัน
            </h2>

            <label className="block text-sm font-semibold">
              ชื่อการแข่งขัน *
              <input
                required
                className={field}
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Golfgag Tournament"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0 text-sm font-semibold">
                วันที่แข่งขัน *
                <input
                  required
                  type="date"
                  className={field}
                  value={date}
                  onChange={e => setDate(e.target.value)}
                />
              </label>

              <label className="block min-w-0 text-sm font-semibold">
                เวลา Tee Off *
                <input
                  required
                  type="time"
                  className={field}
                  value={time}
                  onChange={e => setTime(e.target.value)}
                />
              </label>
            </div>

            <label className="block text-sm font-semibold">
              รายละเอียดการแข่งขัน
              <textarea
                rows={3}
                className={field}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="รายละเอียดเพิ่มเติม..."
              />
            </label>
          </section>

          <section className={section}>
            <h2 className="text-lg font-bold">
              2. สนามกอล์ฟ
            </h2>

            {selectedCourse ? (
              <div className="flex items-start justify-between gap-3 rounded-xl border border-green-200 bg-green-50 p-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-bold">{selectedCourse.course_name}</p>
                  {selectedCourse.province && <p className="mt-1 text-xs text-gray-600">{selectedCourse.province}</p>}
                </div>
                <button data-golf-button="text"
                  type="button"
                  className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-green-800 underline underline-offset-2"
                  onClick={() => {
                    setSelectedCourse(null);
                    setSearch("");
                    setCourses([]);
                    setSelected([]);
                    setLayouts([]);
                    setCourseSearchError("");
                    setError("");
                  }}
                >
                  เปลี่ยนสนาม
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <input
                  type="search"
                  aria-label="ค้นหาชื่อสนามหรือจังหวัด"
                  className={field}
                  placeholder="🔍 ค้นหาชื่อสนามหรือจังหวัด"
                  value={search}
                  onChange={e => {
                    const value = e.target.value;
                    const keyword = value.trim();
                    setSearch(value);
                    if (keyword === courseKeyword) return;
                    setCourses([]);
                    setCourseSearchError("");
                    setLoading(keyword.length >= minCourseSearchLength);
                  }}
                />
                {!showCourseResults ? null : loading ? (
                  <p role="status" className="text-sm text-gray-500">กำลังค้นหาสนาม...</p>
                ) : courseSearchError ? (
                  <p role="alert" className="text-sm text-red-700">{courseSearchError}</p>
                ) : !courses.length ? (
                  <p role="status" className="text-sm text-gray-500">ไม่พบสนาม ลองชื่อสนามหรือจังหวัดอื่น</p>
                ) : (
                  <>
                    <ul aria-label="ผลค้นหาสนามกอล์ฟ" className="max-h-48 space-y-1 overflow-y-auto overscroll-contain rounded-xl border border-green-100 p-1">
                      {courses.map(course => (
                        <li key={course.id}>
                          <button data-golf-button="option"
                            type="button"
                            onClick={() => {
                              setSelectedCourse(course);
                              setSearch("");
                              setCourses([]);
                              setSelected([]);
                              setLayouts([]);
                              setLayoutLoading(true);
                              setError("");
                            }}
                            className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-green-50 focus:bg-green-50"
                          >
                            <span className="block break-words font-semibold">{course.course_name}</span>
                            {course.province && <span className="block text-xs text-gray-600">{course.province}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                    {courses.length === maxCourseSearchResults && (
                      <p className="text-xs text-gray-500">ถ้าไม่เจอสนามที่ต้องการ ลองพิมพ์ชื่อให้เจาะจงขึ้น</p>
                    )}
                  </>
                )}
              </div>
            )}

            {layoutLoading && (
              <p className="text-sm">กำลังโหลด Course...</p>
            )}

            {courseId && !layoutLoading && !layouts.length && (
              <p className="text-sm text-gray-500">
                ไม่พบ Course ของสนามนี้
              </p>
            )}

            {layouts.map(l => (
              <button data-golf-button="choice" aria-pressed={selected.includes(l.id)}
                key={l.id}
                type="button"
                disabled={!validLayout(l)}
                onClick={() => toggleLayout(l.id)}
                className={`w-full rounded-xl border p-3 text-left text-sm ${
                  selected.includes(l.id)
                    ? "border-green-600 bg-green-50"
                    : "border-gray-200 bg-white"
                } disabled:opacity-50`}
              >
                {selected.includes(l.id) ? "✅ " : "⬜ "}
                {l.layout_name} ({l.hole_count} หลุม)

                {!validLayout(l) && (
                  <span className="block text-xs text-red-600">
                    ข้อมูล PAR ไม่สมบูรณ์
                  </span>
                )}
              </button>
            ))}

            {chosenLayouts.length > 0 && (
              <div className="rounded-xl bg-green-50 p-4">
                <p className="font-bold">
                  {totalHoles} หลุม • PAR {totalPar}
                </p>
                <p className="mt-2 text-sm">
                  {chosenLayouts.map(l => l.layout_name).join(" → ")}
                </p>
              </div>
            )}
          </section>

          <section className={section}>
            <h2 className="text-lg font-bold">
              3. รูปแบบการแข่งขัน
            </h2>

            <div className="grid grid-cols-2 gap-2">
              {[
                ["individual", "👤 บุคคล"],
                ["team", "👥 ทีม"]
              ].map(([value, label]) => (
                <button data-golf-button="choice" aria-pressed={type === value}
                  key={value}
                  type="button"
                  onClick={() => changeType(value)}
                  className={`rounded-xl p-3 font-semibold ${
                    type === value
                      ? "bg-[#2f7048] text-white"
                      : "bg-green-50 text-[#24452f]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <label className="block text-sm font-semibold">
              รูปแบบการแข่งขัน
              <select
                className={field}
                required
                disabled={!type}
                value={format}
                onChange={e => changeFormat(e.target.value)}
              >
                <option value="">เลือกรูปแบบการแข่งขัน</option>
                {formats.filter(f =>
                  type === "team" ||
                  !["scramble", "four_ball", "foursomes"]
                    .includes(f.value)
                ).map(f => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            {type === "team" && (
              <label className="block text-sm font-semibold">
                จำนวนสมาชิกต่อทีม
                <select
                  className={field}
                  required
                  value={teamSize}
                  onChange={e => setTeamSize(Number(e.target.value))}
                  disabled={["four_ball", "foursomes"].includes(format)}
                >
                  <option value={0} disabled>เลือกจำนวนสมาชิก</option>
                  {[2, 3, 4].map(n => (
                    <option key={n} value={n}>
                      {n} คน
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block text-sm font-semibold">
              ระบบคิดคะแนน
              <select
                className={field}
                required
                disabled={!format}
                aria-describedby="tournament-scorecard-support"
                value={scoring}
                onChange={e => setScoring(e.target.value)}
              >
                <option value="">เลือกระบบคะแนน</option>
                {(scoringOptions[format] ?? []).map(s => (
                  <option key={s} value={s}>
                    {scoringLabels[s]}{s === "custom" ? " (ผู้จัดลงผลเอง)" : (supportsTournamentScorecard(type, format, s) || supportsTournamentMatchPlay(type, format, s) || supportsTeamScorecard(type, format, s)) ? "" : " (ยังไม่รองรับการจดในแอป)"}
                  </option>
                ))}
              </select>
            </label>
            <div id="tournament-scorecard-support" role="status"
              className={`rounded-xl px-3 py-2 text-sm ${scorecardUnsupported ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-900"}`}>
              {manualCustom ? <p>Custom: ผู้จัดกำหนดกติกาและลงคะแนนรวมเอง แล้วประกาศอันดับในแอป</p> : scorecardSupported ? (
                <>
                  <p className="font-semibold">{matchPlaySupported ? "รูปแบบนี้บันทึกผลคู่แข่งในแอปได้" : "รูปแบบนี้จดสกอร์ในแอปได้"}</p>
                  {matchPlaySupported && <p>{type === "team" ? "ผู้จัดตั้งทีมและจับคู่หลังเช็กอิน กัปตันทั้งสองฝ่ายยืนยันผลหลุม ใช้จำนวนตีจริงโดยไม่หักแต้มต่อ" : "ผู้จัดจับคู่ผู้เล่นหลังเช็กอิน ทั้งสองฝ่ายยืนยันผลหลุม ใช้จำนวนตีจริงโดยไม่หักแต้มต่อ"}</p>}
                  {scoring === "net" && !teamScorecardSupported && <p>ผู้จัดกรอกแต้มต่อให้ครบก่อนเริ่มแข่ง ผู้เล่นกรอกจำนวนตีจริง</p>}
                  {teamScorecardSupported && <p>ผู้จัดตั้งทีมแยกจากก๊วนออกรอบ แล้วเลือกผู้จดสกอร์ของแต่ละทีม</p>}
                  {scoring === "system_36" && <p>รองรับ 18 หลุม ระบบคิดแต้มต่อจากจำนวนตีจริงเมื่อกรอกครบ ไม่ต้องกรอกแต้มต่อเอง</p>}
                  {scoring === "stableford" && <p>{type === "team" ? "รวมแต้ม Stableford ของสมาชิกทุกคน ทีมที่ได้แต้มมากที่สุดชนะ" : "Stableford แบบ Gross ไม่หักแต้มต่อ คนที่ได้แต้มมากที่สุดขึ้นอันดับแรก"}</p>}
                  {scoring === "double_peoria" && <p>ใช้สนาม 18 หลุมที่มีพาร์ 3, 4 และ 5 ครบทั้งสองครึ่ง ระบบสุ่มและซ่อนหลุมที่ใช้จนปิดรอบ</p>}
                </>
              ) : (
                <>
                  {scorecardUnsupported && <p className="font-semibold">รูปแบบนี้ไม่มีสกอร์การ์ดหรือตารางอันดับในแอป</p>}
                  <p>{tournamentScorecardFormats} และบันทึกผลคู่แข่งได้ใน Match Play แบบบุคคลหรือทีม</p>
                </>
              )}
            </div>
          </section>

          <section className={section}>
            <h2 className="text-lg font-bold">
              4. การแบ่ง Flight
            </h2>

            {[
              ["none", "ไม่แบ่ง Flight", "แข่งขันรวมกันทุกคน"],
              ["handicap_range", "แบ่งตามช่วง Handicap", "กำหนดช่วง A / B / C"],
              ["equal_players", "แบ่งจำนวนผู้เล่นเท่าๆ กัน", "เรียง Handicap แล้วหารจำนวนคน"],
              ["manual", "ผู้จัดกำหนดเอง", "เลือก Flight ให้ผู้แข่งขันเอง"]
            ].map(([value, label, desc]) => (
              <label
                key={value}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${
                  flight === value
                    ? "border-green-600 bg-green-50"
                    : "border-gray-200"
                }`}
              >
                <input
                  type="radio"
                  name="flight"
                  checked={flight === value}
                  onChange={() => { setFlight(value); setLady(null); setFlightA(""); setFlightB(""); }}
                  className="accent-green-700"
                />
                <div>
                  <p className="text-sm font-bold">{label}</p>
                  <p className="text-xs text-gray-500">{desc}</p>
                </div>
              </label>
            ))}

            {flight && flight !== "none" && (
              <>
                <p className="text-sm font-bold">
                  ประเภท Flight
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <button data-golf-button="choice" aria-pressed={lady === false}
                    type="button"
                    onClick={() => setLady(false)}
                    className={`rounded-xl border p-3 text-sm font-bold ${
                      lady === false
                        ? "border-green-600 bg-green-50"
                        : "border-gray-200"
                    }`}
                  >
                    A / B / C
                  </button>

                  <button data-golf-button="choice" aria-pressed={lady === true}
                    type="button"
                    onClick={() => setLady(true)}
                    className={`rounded-xl border p-3 text-sm font-bold ${
                      lady === true
                        ? "border-pink-400 bg-pink-50 text-pink-700"
                        : "border-gray-200"
                    }`}
                  >
                    A / B / C + Lady
                  </button>
                </div>

                {flight === "handicap_range" && (
                  <div className="space-y-3">
                    <label className="block rounded-xl bg-green-50 p-3 text-sm font-bold">
                      🟢 Flight A — Handicap ไม่เกิน
                      <input
                        required
                        type="number"
                        step="0.1"
                        min="-54"
                        max="54"
                        className={field}
                        value={flightA}
                        onChange={e => setFlightA(e.target.value)}
                      />
                    </label>

                    <label className="block rounded-xl bg-blue-50 p-3 text-sm font-bold text-blue-800">
                      🔵 Flight B — มากกว่า {flightA} ถึง
                      <input
                        required
                        type="number"
                        step="0.1"
                        min="-54"
                        max="54"
                        className={field}
                        value={flightB}
                        onChange={e => setFlightB(e.target.value)}
                      />
                    </label>

                    <div className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-800">
                      🟠 Flight C — มากกว่า {flightB}
                    </div>
                  </div>
                )}

                {flight === "equal_players" && (
                  <div className="rounded-xl bg-green-50 p-4 text-sm">
                    <p className="font-bold">
                      แบ่ง Flight อัตโนมัติ
                    </p>
                    <p className="mt-2">
                      ระบบจะเรียง Handicap จากน้อยไปมาก
                      แล้วแบ่งผู้สมัครจริงออกเป็น 3 Flight
                      ให้มีจำนวนใกล้เคียงกัน
                    </p>
                    <p className="mt-2 text-xs text-gray-600">
                      จัด Flight หลังปิดรับสมัคร
                    </p>
                  </div>
                )}

                {flight === "manual" && (
                  <p className="rounded-xl bg-green-50 p-3 text-sm">
                    ผู้จัดจะกำหนด Flight หลังรับสมัคร
                  </p>
                )}

                {lady === true && (
                  <div className="rounded-xl bg-pink-50 p-3 text-sm text-pink-700">
                    🌸 Flight Lady — แยกผู้แข่งขันหญิงทุก Handicap
                  </div>
                )}

                {type === "team" && (
                  <p className="text-xs text-amber-700">
                    กติกาการจัด Flight แบบทีมจะกำหนดเพิ่มเติม
                    ในระบบจัดการผู้สมัคร
                  </p>
                )}
              </>
            )}
          </section>

          <section className={section}>
            <h2 className="text-lg font-bold">
              5. การรับสมัคร
            </h2>

            <label className="block text-sm font-semibold">
              จำนวนผู้แข่งขันสูงสุด (คน)
              <input
                required
                type="number"
                min="1"
                step="1"
                className={field}
                value={maxPlayers}
                onChange={e => setMaxPlayers(e.target.value)}
              />
            </label>

            {type === "team" && teamSize > 0 && maxPlayers !== "" && (
              <p className="text-sm text-green-700">
                รองรับ {Math.floor(Number(maxPlayers) / teamSize)} ทีม
              </p>
            )}

            <label className="block text-sm font-semibold">
              ค่าสมัคร (บาท/คน)
              <input
                required
                type="number"
                min="0"
                step="0.01"
                className={field}
                value={fee}
                onChange={e => setFee(e.target.value)}
              />
            </label>

            <label className="block text-sm font-semibold">
              วันและเวลาปิดรับสมัคร
              <input
                type="datetime-local"
                className={field}
                value={deadline}
                onChange={e => setDeadline(e.target.value)}
              />
            </label>

            <label className="block text-sm font-semibold">
              รูปแบบการปล่อยตัว
              <select
                className={field}
                required
                value={startType}
                onChange={e => setStartType(e.target.value)}
              >
                <option value="">เลือกรูปแบบการปล่อยตัว</option>
                <option value="normal">Normal Tee Off</option>
                <option value="shotgun">Shotgun</option>
              </select>
            </label>

            <label className="block text-sm font-semibold">
              การมองเห็นการแข่งขัน
              <select
                className={field}
                required
                value={visibility}
                onChange={e => setVisibility(e.target.value)}
              >
                <option value="">เลือกการมองเห็นการแข่งขัน</option>
                <option value="private">🔒 ส่วนตัว</option>
                <option value="public">🌐 สาธารณะ</option>
              </select>
            </label>
          </section>

          <div className="rounded-2xl bg-green-50 p-4 text-center text-sm">
            {isEdit
              ? "บันทึกการเปลี่ยนแปลงโดยคงการแข่งขันเดิมไว้"
              : "การแข่งขันจะถูกบันทึกเป็นฉบับร่าง ก่อนเปิดรับสมัคร"}
          </div>

          <button data-golf-button="primary"
            type="submit"
            disabled={saving || loading || layoutLoading}
            className="w-full rounded-2xl bg-[#2f7048] p-4 font-bold text-white shadow-sm disabled:opacity-50"
          >
            {saving
              ? "กำลังบันทึก..."
              : isEdit
                ? "💾 บันทึกการแก้ไข"
                : "🏆 สร้างการแข่งขัน"}
          </button>

        </form>

        <footer className="py-4 text-center text-xs text-gray-500">
          © 2026 Golf Gaek Gaek
        </footer>

      </div>
    </main>
  );
}
