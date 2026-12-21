"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { createStatisticsPng, type StatisticsPoster } from "@/lib/statisticsPoster";

type Preview = { url: string; file: File };

export function SaveStatisticsImage({ data }: { data: StatisticsPoster }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const alive = useRef(false);
  const inFlight = useRef(false);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    };
  }, []);

  async function openPreview() {
    if (inFlight.current) return;
    setError("");
    if (preview) {
      modal.current?.showModal();
      return;
    }
    inFlight.current = true;
    setCreating(true);
    try {
      const blob = await createStatisticsPng(data);
      if (!alive.current) return;
      const file = new File([blob], `golfgag-statistics-${data.holes}-holes.png`, { type: "image/png" });
      const url = URL.createObjectURL(file);
      urlRef.current = url;
      setPreview({ url, file });
      modal.current?.showModal();
    } catch {
      if (alive.current) setError("สร้างรูปไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      inFlight.current = false;
      if (alive.current) setCreating(false);
    }
  }

  async function share() {
    if (!preview) return;
    setError("");
    try {
      await navigator.share({ files: [preview.file] });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setError("แชร์ไม่สำเร็จ ลองบันทึกรูปแทนได้ครับ");
    }
  }

  const canShare = preview && typeof navigator !== "undefined" && typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" && navigator.canShare({ files: [preview.file] });

  return <div className="mt-3">
    <button data-golf-button="primary" type="button" onClick={openPreview} disabled={creating}
      className="min-h-11 rounded-xl bg-[#246444] px-4 font-semibold text-white disabled:opacity-60">
      {creating ? "กำลังสร้างรูป…" : "บันทึกรูปสถิติ"}
    </button>
    {error && !preview && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
    <dialog ref={modal} aria-labelledby="statistics-image-title" className="m-auto max-h-[92dvh] w-[calc(100%-1.25rem)] max-w-md overflow-auto rounded-2xl bg-white p-3 text-green-950 shadow-xl backdrop:bg-black/65 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="statistics-image-title" className="text-lg font-bold">ตัวอย่างรูปสถิติ</h2>
        <button data-golf-button="secondary" type="button" aria-label="ปิดตัวอย่างรูป" onClick={() => modal.current?.close()}
          className="min-h-10 rounded-xl px-3 text-sm font-semibold">✕</button>
      </div>
      {preview && <>
        <Image src={preview.url} unoptimized width={1080} height={1350}
          alt={`การ์ดสถิติ Golfgag · ${data.period} · ${data.holes} หลุม`}
          className="mt-2 h-auto max-h-[55dvh] w-full rounded-lg object-contain"/>
        <div className="mt-3 flex flex-wrap gap-2">
          <a data-golf-button="primary" href={preview.url} download={preview.file.name}
            className="flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#246444] px-3 font-semibold text-white">บันทึกรูป PNG</a>
          {canShare && <button data-golf-button="secondary" type="button" onClick={share}
            className="min-h-11 flex-1 rounded-xl px-3 font-semibold">แชร์รูป</button>}
        </div>
        <p className="mt-2 text-xs text-gray-600">รูปแนวตั้ง 4:5 ไม่มีชื่อหรืออีเมล ไม่โพสต์อัตโนมัติ</p>
        {error && <p className="mt-1 text-sm text-red-800" role="alert">{error}</p>}
      </>}
    </dialog>
  </div>;
}
