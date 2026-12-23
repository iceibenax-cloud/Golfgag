import type { Metadata } from "next";
import Link from "next/link";
import RankingClient from "./RankingClient";
import "./experience.css";

export const metadata: Metadata = { title: "Ranking ในก๊วน | Golfgag" };

export default function RankingPage() {
  return (
    <main lang="th" className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">
        <Link data-golf-button="secondary" href="/" className="inline-flex items-center px-3 text-sm">← กลับเมนูหลัก</Link>
        <header className="rounded-3xl bg-[#244b35] p-6 text-white">
          <p className="text-sm font-semibold text-green-200">GOLFGAG RANKING</p>
          <h1 className="mt-1 text-2xl font-bold">🏆 อันดับในก๊วน</h1>
          <p className="mt-2 text-sm text-green-100">อันดับสกอร์จริง (Gross) และ EXP วิวัฒนาการมอนสเตอร์</p>
        </header>
        <RankingClient />
      </div>
    </main>
  );
}
