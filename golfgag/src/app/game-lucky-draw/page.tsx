import type { Metadata } from "next";
import Link from "next/link";
import { GameTools } from "./GameTools";

export const metadata: Metadata = {
  title: "Game & Lucky Draw | Golfgag",
  description: "สุ่มแบ่งทีมและจับรางวัลสำหรับกิจกรรมกอล์ฟ",
};

export default function GameLuckyDrawPage() {
  return (
    <main lang="th" className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">
        <Link data-golf-button="secondary" href="/" className="inline-flex items-center px-3 text-sm">
          ← กลับเมนูหลัก
        </Link>
        <header className="rounded-3xl bg-[#244b35] p-6 text-white shadow-sm">
          <p className="text-sm font-semibold text-green-200">กิจกรรมกอล์ฟ</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">🎁 Game &amp; Lucky Draw</h1>
          <p className="mt-2 text-sm text-green-100">สุ่มหรือแบ่งทีมสมดุลตาม Handicap ก่อนเล่น หรือจับรางวัล</p>
        </header>
        <GameTools />
        <p className="px-2 text-sm text-[#55745d]">
          ผลแบ่งทีมและจับรางวัลอยู่ในหน้านี้เท่านั้น ใช้ปุ่มบันทึกผลหรือแชร์ LINE เพื่อเก็บผลแบ่งทีมก่อนปิดหน้า ไม่แก้คะแนนหรือข้อมูลสมาชิก
        </p>
      </div>
    </main>
  );
}
