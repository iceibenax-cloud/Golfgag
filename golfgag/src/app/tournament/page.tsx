"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type Tournament = {
  id: string;
  tournament_name: string;
  tournament_date: string;
  tee_off_time: string;
  competition_type: string;
  competition_format: string;
  status: string;
  created_by: string;
  visibility: string;
};

const columns =
  "id,tournament_name,tournament_date,tee_off_time,competition_type,competition_format,status,created_by,visibility";

const tabs = [
  { id: "upcoming", label: "กำลังจะมาถึง" },
  { id: "live", label: "กำลังแข่งขัน" },
  { id: "history", label: "ประวัติ" },
];

const statusLabels: Record<string, string> = {
  draft: "ฉบับร่าง",
  registration_open: "เปิดรับสมัคร",
  registration_closed: "ปิดรับสมัคร",
  in_progress: "กำลังแข่งขัน",
  completed: "จบการแข่งขัน",
  cancelled: "ยกเลิก",
};

export default function TournamentPage() {
  const [tab, setTab] = useState("upcoming");
  const [mine, setMine] = useState<Tournament[]>([]);
  const [published, setPublished] = useState<Tournament[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const { data, error: authError } =
          await supabase.auth.getUser();

        if (authError || !data.user) {
          setError("กรุณาเข้าสู่ระบบก่อนใช้งาน");
          return;
        }

        const userId = data.user.id;

        const [a, b] = await Promise.all([
          supabase
            .from("golf_tournaments")
            .select(columns)
            .eq("created_by", userId)
            .order("tournament_date"),

          supabase
            .from("golf_tournaments")
            .select(columns)
            .eq("visibility", "public")
            .eq("status", "registration_open")
            .neq("created_by", userId)
            .order("tournament_date"),
        ]);

        if (a.error) throw a.error;
        if (b.error) throw b.error;

        setMine((a.data ?? []) as Tournament[]);
        setPublished((b.data ?? []) as Tournament[]);
      } catch (err) {
        console.error(err);
        setError("ไม่สามารถโหลดข้อมูลการแข่งขันได้");
      } finally {
        setLoading(false);
      }
    }

    load();
  }, []);

  const filtered = mine.filter((item) => {
    if (tab === "live") {
      return item.status === "in_progress";
    }

    if (tab === "history") {
      return ["completed", "cancelled"].includes(item.status);
    }

    return [
      "draft",
      "registration_open",
      "registration_closed",
    ].includes(item.status);
  });

  function renderTournament(item: Tournament) {
    return (
      <div
        key={item.id}
        className="rounded-2xl border border-green-100 bg-[#f8faf5] p-4"
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-bold text-[#24452f]">
            {item.tournament_name}
          </h3>

          <span className="rounded-full bg-green-100 px-3 py-1 text-xs text-green-800">
            {statusLabels[item.status] ?? item.status}
          </span>
        </div>

        <p className="mt-2 text-sm text-[#55745d]">
          📅 {new Date(
            item.tournament_date + "T00:00:00"
          ).toLocaleDateString("th-TH")}
          {" • "}
          {item.tee_off_time.slice(0, 5)} น.
        </p>

        <p className="mt-1 text-sm text-gray-500">
          {item.competition_type === "team"
            ? "แข่งขันแบบทีม"
            : "แข่งขันแบบบุคคล"}
          {" • "}
          {item.competition_format.replace(/_/g, " ")}
        </p>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">

        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="rounded-xl bg-white px-4 py-2 font-bold shadow-sm"
          >
            ←
          </Link>

          <h1 className="text-xl font-bold">
            ทัวร์นาเมนต์
          </h1>
        </div>

        <header className="rounded-3xl bg-[#244b35] p-6 text-white shadow-sm">
          <p className="text-sm text-green-200">
            GOLFGAG TOURNAMENT
          </p>

          <h2 className="mt-2 text-2xl font-bold">
            🏆 Golfgag Tournament
          </h2>

          <p className="mt-2 text-sm text-green-100">
            สร้างการแข่งขัน ชวนเพื่อน
            และลุ้นแชมป์ไปด้วยกัน
          </p>
        </header>

        <div className="grid grid-cols-2 gap-3">

          <a
            href="/tournament/create"
            className="rounded-2xl bg-[#2f7048] p-5 text-center text-white shadow-sm"
          >
            <div className="text-3xl">＋</div>
            <p className="mt-2 font-bold">
              สร้างการแข่งขัน
            </p>
            <p className="mt-1 text-xs text-green-100">
              Create Tournament
            </p>
          </a>

          <button
            type="button"
            disabled
            className="cursor-not-allowed rounded-2xl border border-green-100 bg-white p-5 text-center opacity-60 shadow-sm"
          >
            <div className="text-3xl">🎟️</div>
            <p className="mt-2 font-bold">
              เข้าร่วมการแข่งขัน
            </p>
            <p className="mt-1 text-xs text-gray-500">
              เร็วๆ นี้
            </p>
          </button>

        </div>

        {error && (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        <section className="rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold">
            การแข่งขันของฉัน
          </h2>

          <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-[#f5f7ef] p-1">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-lg px-2 py-3 text-xs font-semibold ${
                  tab === item.id
                    ? "bg-[#2f7048] text-white"
                    : "text-[#55745d]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-3">
            {loading ? (
              <p className="py-8 text-center text-sm text-gray-500">
                กำลังโหลดข้อมูล...
              </p>
            ) : error ? null : filtered.length === 0 ? (
              <div className="py-8 text-center">
                <div className="text-4xl">🏆</div>
                <p className="mt-3 font-semibold text-[#55745d]">
                  ยังไม่มีการแข่งขัน
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  รายการการแข่งขันจะแสดงที่นี่
                </p>
              </div>
            ) : (
              filtered.map(renderTournament)
            )}
          </div>
        </section>

        <section className="rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold">
            🌐 การแข่งขันสาธารณะ
          </h2>

          <div className="mt-4 space-y-3">
            {loading ? (
              <p className="text-sm text-gray-500">
                กำลังโหลดข้อมูล...
              </p>
            ) : error ? null : published.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-500">
                ยังไม่มีการแข่งขันที่เปิดรับสมัคร
              </p>
            ) : (
              published.map(renderTournament)
            )}
          </div>
        </section>

        <footer className="py-4 text-center text-xs text-gray-400">
          © 2026 Golf Gaek Gaek
        </footer>

      </div>
    </main>
  );
}
