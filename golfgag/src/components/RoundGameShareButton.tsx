"use client";

import { useState } from "react";

export function RoundGameShareButton({ summary }: { summary: string }) {
  const [feedback, setFeedback] = useState<{ summary: string; state: "copied" | "manual" } | null>(null);
  const current = feedback?.summary === summary ? feedback.state : null;

  async function share() {
    setFeedback(null);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text: summary });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(summary);
      setFeedback({ summary, state: "copied" });
    } catch {
      setFeedback({ summary, state: "manual" });
    }
  }

  return (
    <div className="space-y-2">
      <button data-golf-button="secondary" type="button" onClick={share} className="min-h-11 w-full rounded-xl px-3 py-2 text-sm font-bold">
        สรุปยอดส่ง LINE
      </button>
      <p role="status" className="text-xs text-gray-600">
        {current === "copied" ? "คัดลอกแล้ว เปิด LINE แล้ววางในแชตที่ต้องการ"
          : current === "manual" ? "คัดลอกข้อความด้านล่างแล้วนำไปวางใน LINE"
            : "เลือก LINE ในเมนูแชร์ แล้วเลือกแชตที่จะส่ง"}
      </p>
      {current === "manual" && <textarea
        aria-label="ข้อความสรุปยอดสำหรับ LINE"
        className="w-full rounded-xl border border-gray-300 p-2 text-sm"
        rows={5}
        readOnly
        value={summary}
        onFocus={(event) => event.currentTarget.select()}
      />}
    </div>
  );
}
