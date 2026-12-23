
"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { recoveryDestination } from "@/lib/passwordRecovery";
import HomeMonsterBadge from "@/components/HomeMonsterBadge";
import "./ranking/experience.css";

export default function Home() {
  const navigationFrame = useRef<number | null>(null);
  const [pressedMenu, setPressedMenu] = useState<string | null>(null);
  const [openingMenu, setOpeningMenu] = useState<string | null>(null);

  useEffect(() => {
    // Supabase can fall back to the configured site URL instead of the
    // requested reset route. Forward only a recognized recovery callback.
    const target = recoveryDestination(window.location.hash);
    if (target) window.location.replace(target);

    // Returning with Back can restore this page without remounting it.
    const resetOpeningMenu = () => {
      if (navigationFrame.current !== null) cancelAnimationFrame(navigationFrame.current);
      navigationFrame.current = null;
      setPressedMenu(null);
      setOpeningMenu(null);
    };
    window.addEventListener("pageshow", resetOpeningMenu);
    return () => {
      window.removeEventListener("pageshow", resetOpeningMenu);
      if (navigationFrame.current !== null) cancelAnimationFrame(navigationFrame.current);
    };
  }, []);
  const menus = [
    {
      icon: "🏌️",
      title: "เริ่มออกรอบ",
      desc: "สร้างรอบและจดคะแนน",
      path: "/start-round",
    },
    {
      icon: "👥",
      title: "ก๊วนของฉัน",
      desc: "เข้าร่วมก๊วนกับเพื่อน",
      path: "/group",
    },
    {
      icon: "🎁",
      title: "Game & Lucky Draw",
      desc: "สุ่มแบ่งทีมและจับรางวัล",
      path: "/game-lucky-draw",
    },
    {
      icon: "📊",
      title: "Golf Statistics",
      desc: "ดูสถิติและแนวโน้มสกอร์ของฉัน",
      path: "/golf-statistics",
    },
    {
      icon: "🏆",
      title: "Ranking",
      desc: "ดูอันดับสกอร์เฉลี่ยในก๊วน",
      path: "/ranking",
    },
    {
      icon: "👤",
      title: "โปรไฟล์",
      desc: "ข้อมูลและ Handicap",
      path: "/profile",
    },
  ];

  function menuFeedback(path: string | null) {
    const resetPress = () => setPressedMenu(null);

    return {
      "data-pressing": path && pressedMenu === path ? "true" : undefined,
      "data-opening": path && openingMenu === path ? "true" : undefined,
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
        if (path && event.isPrimary && event.button === 0) setPressedMenu(path);
      },
      onPointerUp: resetPress,
      onPointerCancel: resetPress,
      onPointerLeave: resetPress,
      onContextMenu: resetPress,
    };
  }

  function goToPage(path: string | null) {
    if (!path || navigationFrame.current !== null) return;

    setOpeningMenu(path);
    // Allow a frame to paint the feedback before a fast page navigation.
    navigationFrame.current = requestAnimationFrame(() => {
      navigationFrame.current = requestAnimationFrame(() => {
        window.location.href = path;
      });
    });
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="rounded-3xl bg-[#244b35] p-6 text-white shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-green-200">WELCOME TO</p>
              <h1 className="text-2xl font-bold">⛳ กอล์ฟๆ แก๊กๆ</h1>
              <p className="mt-1 text-sm text-green-100">
                ตีกอล์ฟให้สนุก จดคะแนนให้แก๊ก!
              </p>
            </div>

            <HomeMonsterBadge />
          </div>
        </header>

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-[#55745d]">
                GOLFGAG TOURNAMENT
              </p>
              <h2 className="mt-2 text-2xl font-bold">ทัวร์นาเมนต์</h2>
              <p className="mt-2 text-sm text-gray-500">
                สร้างการแข่งขันและชวนเพื่อนร่วมสนุก
              </p>
            </div>
            <span aria-hidden="true" className="shrink-0 text-5xl">🏆</span>
          </div>
          <button data-golf-button="primary"
            data-home-menu="hero"
            {...menuFeedback("/tournament")}
            type="button"
            onClick={() => goToPage("/tournament")}
            className="mt-6 w-full rounded-xl bg-[#2f7048] px-6 py-3 font-semibold text-white transition hover:bg-[#244b35] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f7048]"
          >
            เข้าสู่ทัวร์นาเมนต์ →
          </button>
        </section>

        <section>
          <h2 className="mb-4 text-xl font-bold">เมนูหลัก</h2>

          <div className="grid grid-cols-2 gap-4">
            {menus.map((menu) => (
              <button data-golf-button="card"
                data-home-menu="tile"
                key={menu.title}
                {...menuFeedback(menu.path)}
                type="button"
                onClick={() => goToPage(menu.path)}
                disabled={!menu.path}
                className={`rounded-3xl border border-green-100 bg-white p-5 text-left shadow-sm transition ${
                  menu.path
                    ? "hover:-translate-y-1 hover:shadow-md"
                    : "cursor-not-allowed opacity-60"
                }`}
              >
                <div className="text-3xl">{menu.icon}</div>

                <h3 className="mt-3 font-bold">{menu.title}</h3>

                <p className="mt-1 text-sm text-gray-500">
                  {menu.desc}
                </p>

                {menu.path && (
                  <p className="mt-3 text-xs font-semibold text-[#2f7048]">
                    แตะเพื่อเข้าใช้งาน →
                  </p>
                )}

                {!menu.path && (
                  <p className="mt-3 text-xs text-gray-400">
                    เร็วๆ นี้
                  </p>
                )}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-[#e5efdf] p-6">
          <h3 className="font-bold">⛳ Golf Gaek Gaek</h3>

          <p className="mt-2 text-sm text-[#55745d]">
            สนุกกับกอล์ฟในแบบของคุณ
            จดคะแนน แชร์ความสนุก และแข่งขันกับเพื่อนๆ
          </p>
        </section>

        <footer className="py-4 text-center text-xs text-gray-400">
          © 2026 Golf Gaek Gaek
        </footer>
      </div>
    </main>
  );
}
