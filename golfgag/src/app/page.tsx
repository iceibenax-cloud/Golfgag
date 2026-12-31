
"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { recoveryDestination } from "@/lib/passwordRecovery";
import HomeMonsterBadge from "@/components/HomeMonsterBadge";
import HomeRoundQuickStart from "@/components/HomeRoundQuickStart";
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
      icon: "👥",
      title: "ก๊วนของฉัน",
      desc: "จัดการสมาชิกและดูประวัติ",
      path: "/group",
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
      icon: "🎁",
      title: "Game & Lucky Draw",
      desc: "สุ่มแบ่งทีมและจับรางวัล",
      path: "/game-lucky-draw",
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

        <HomeRoundQuickStart onNavigate={goToPage} />

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-green-100 bg-white p-4 shadow-sm sm:p-6">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold">🏆 ทัวร์นาเมนต์</h2>
            <p className="mt-1 text-xs text-gray-500">สร้างการแข่งขัน</p>
          </div>
          <button data-golf-button="secondary" data-home-menu="hero" {...menuFeedback("/tournament")}
            type="button" onClick={()=>goToPage("/tournament")}
            className="shrink-0 rounded-xl border border-green-200 px-3 py-2 text-sm font-bold text-green-800">เข้าสู่ทัวร์</button>
        </section>

        <section>
          <h2 className="mb-4 text-xl font-bold">เมนูหลัก</h2>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
            {menus.map((menu) => (
              <button data-golf-button="card"
                data-home-menu="tile"
                key={menu.title}
                {...menuFeedback(menu.path)}
                type="button"
                onClick={() => goToPage(menu.path)}
                disabled={!menu.path}
                className={`min-w-0 rounded-2xl border border-green-100 bg-white p-3 text-left shadow-sm transition sm:p-5 ${
                  menu.path
                    ? "hover:-translate-y-1 hover:shadow-md"
                    : "cursor-not-allowed opacity-60"
                }`}
              >
                <h3 className="break-words text-sm font-bold sm:text-base"><span aria-hidden="true">{menu.icon}</span> {menu.title}</h3>
                <p className="mt-1 text-xs text-gray-500 sm:text-sm">
                  {menu.desc}
                </p>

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
