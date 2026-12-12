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
  is_owner: boolean;
};

const columns =
  "id,tournament_name,tournament_date,tee_off_time,competition_type,competition_format,status";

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
  const [refresh, setRefresh] = useState(0);
  const [mine, setMine] = useState<Tournament[]>([]);
  const [published, setPublished] = useState<Tournament[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [deleteTarget, setDeleteTarget] =
    useState<Tournament | null>(null);

  const [pin, setPin] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  function openDelete(item: Tournament) {
    if (!item.is_owner ||
        item.status !== "draft") return;

    setPin("");
    setDeleteError("");
    setDeleteTarget(item);
  }

  function closeDelete() {
    if (deleting) return;

    setDeleteTarget(null);
    setPin("");
    setDeleteError("");
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;

    if (!/^[0-9]{4}$/.test(pin)) {
      setDeleteError("กรุณากรอก PIN 4 หลัก");
      return;
    }

    setDeleting(true);
    setDeleteError("");

    const targetId = deleteTarget.id;

    try {
      const { error } = await supabase.rpc(
        "delete_golf_tournament",
        {
          p_tournament_id: targetId,
          p_pin: pin
        }
      );

      if (error) throw error;

      setMine(old =>
        old.filter(item => item.id !== targetId)
      );

      setDeleteTarget(null);
      setPin("");
      setDeleteError("");

      alert("ลบการแข่งขันสำเร็จ!");

    } catch (err) {
      setDeleteError(
        typeof err === "object" &&
        err !== null &&
        "message" in err
          ? String(err.message)
          : "ไม่สามารถลบการแข่งขันได้"
      );

      setPin("");

    } finally {
      setDeleting(false);
    }
  }


  useEffect(() => {
    const recheck = () => setRefresh(value => value + 1);
    window.addEventListener("focus", recheck);
    window.addEventListener("pageshow", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      window.removeEventListener("pageshow", recheck);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error: authError } =
          await supabase.auth.getUser();

        if (!active) return;
        if (authError || !data.user) {
          setMine([]);
          setPublished([]);
          setError("กรุณาเข้าสู่ระบบก่อนใช้งาน");
          return;
        }

        const userId = data.user.id;

        const [a, b] = await Promise.all([
          supabase.rpc("list_my_golf_tournaments"),

          supabase
            .from("golf_tournaments")
            .select(columns)
            .eq("visibility", "public")
            .eq("status", "registration_open")
            .neq("created_by", userId)
            .order("tournament_date"),
        ]);

        if (!active) return;
        if (a.error) throw a.error;
        if (b.error) throw b.error;

        const myTournaments = (a.data ?? []) as Tournament[];
        const myIds = new Set(myTournaments.map(item => item.id));
        setMine(myTournaments);
        setPublished((b.data ?? [])
          .filter(item => !myIds.has(item.id))
          .map(item => ({ ...item, is_owner: false })));
        setError("");
      } catch (err) {
        if (!active) return;
        console.error(err);
        setError("ไม่สามารถโหลดข้อมูลการแข่งขันได้");
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => { active = false; };
  }, [refresh]);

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

  function renderTournament(item: Tournament, joined = false) {
    return (
      <div
        key={item.id}
        className="rounded-2xl border border-green-100 bg-[#f8faf5] p-4"
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-bold text-[#24452f]">
            <Link href={`/tournament/${item.id}`} className="underline-offset-4 hover:underline">
              {item.tournament_name}
            </Link>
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

        {joined && !item.is_owner && (
          <p className="mt-1 text-xs font-semibold text-green-800">สมัครแล้ว</p>
        )}

        <Link data-golf-button="secondary"
          href={`/tournament/${item.id}`}
          className="mt-3 inline-flex rounded-xl border border-green-200 bg-white px-3 py-2 text-sm font-semibold text-green-800"
        >
          ดูรายละเอียด
        </Link>

        {item.is_owner &&
          item.status === "draft" && (
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-green-100 pt-3">

              <button data-golf-button="secondary"
                type="button"
                onClick={() => {
                  window.location.href =
                    `/tournament/edit/${item.id}`;
                }}
                className="rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-sm font-semibold text-[#2f7048] hover:bg-green-100"
              >
                ✏️ แก้ไข
              </button>

              <button data-golf-button="danger-soft"
                type="button"
                onClick={() => openDelete(item)}
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100"
              >
                🗑️ ลบ
              </button>

            </div>
          )}
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">

        <div className="flex items-center gap-3">
          <Link data-golf-button="secondary"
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

          <a data-golf-button="card"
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

          <a data-golf-button="card"
            href="#public-tournaments"
            className="rounded-2xl border border-green-100 bg-white p-5 text-center shadow-sm"
          >
            <div className="text-3xl">🎟️</div>
            <p className="mt-2 font-bold">
              เข้าร่วมการแข่งขัน
            </p>
            <p className="mt-1 text-xs text-gray-500">
              ดูรายการสาธารณะ
            </p>
          </a>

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
              <button data-golf-button="choice" aria-pressed={tab === item.id}
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setRefresh(value => value + 1);
                }}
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
                  รายการที่คุณสร้างหรือสมัครไว้จะแสดงที่นี่
                </p>
              </div>
            ) : (
              filtered.map(item => renderTournament(item, true))
            )}
          </div>
        </section>

        <section id="public-tournaments" className="scroll-mt-4 rounded-3xl bg-white p-5 shadow-sm">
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
              published.map(item => renderTournament(item))
            )}
          </div>
        </section>

        {deleteTarget && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-title"
              className="w-full max-w-sm rounded-3xl bg-white p-6 text-[#24452f] shadow-xl"
            >

              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-3xl">
                🗑️
              </div>

              <h2
                id="delete-title"
                className="mt-4 text-center text-xl font-bold"
              >
                ยืนยันการลบการแข่งขัน
              </h2>

              <p className="mt-3 break-words text-center font-semibold">
                {deleteTarget.tournament_name}
              </p>

              <div className="mt-4 rounded-xl bg-red-50 p-3 text-center text-sm text-red-700">
                ข้อมูลการแข่งขันจะถูกลบถาวร
                และไม่สามารถกู้คืนได้
              </div>

              <form
                autoComplete="off"
                onSubmit={e => {
                  e.preventDefault();
                  void confirmDelete();
                }}
              >

                <label className="mt-5 block text-center text-sm font-bold">
                  กรุณากรอก PIN 4 หลัก

                  <input
                    autoFocus
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    value={pin}
                    disabled={deleting}
                    onChange={e => {
                      setPin(
                        e.target.value
                          .replace(/[^0-9]/g, "")
                          .slice(0, 4)
                      );
                      setDeleteError("");
                    }}
                    placeholder="••••"
                    className="mt-3 w-full rounded-xl border border-green-200 bg-white p-4 text-center text-2xl tracking-[0.5em] text-[#24452f]"
                  />
                </label>

                {deleteError && (
                  <div
                    role="alert"
                    className="mt-3 rounded-xl bg-red-50 p-3 text-center text-sm text-red-700"
                  >
                    {deleteError}
                  </div>
                )}

                <div className="mt-5 grid grid-cols-2 gap-3">

                  <button data-golf-button="secondary"
                    type="button"
                    disabled={deleting}
                    onClick={closeDelete}
                    className="rounded-xl border border-gray-200 bg-gray-100 p-3 font-semibold text-gray-700 disabled:opacity-50"
                  >
                    ยกเลิก
                  </button>

                  <button data-golf-button="danger"
                    type="submit"
                    disabled={deleting || pin.length !== 4}
                    className="rounded-xl bg-red-600 p-3 font-bold text-white disabled:opacity-50"
                  >
                    {deleting
                      ? "กำลังลบ..."
                      : "ยืนยันการลบ"}
                  </button>

                </div>

              </form>
            </div>
          </div>
        )}

        <footer className="py-4 text-center text-xs text-gray-400">
          © 2026 Golf Gaek Gaek
        </footer>

      </div>
    </main>
  );
}
