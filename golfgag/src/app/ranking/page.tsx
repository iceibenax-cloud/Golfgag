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
        <RankingClient />
      </div>
    </main>
  );
}
