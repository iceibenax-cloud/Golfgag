"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Flight = { flight_number: number; tee_time?: string | null; start_hole?: number | null; players: { nickname: string; is_me: boolean }[] };

export default function TournamentMyFlight({ id }: { id: string }) {
  const [flight, setFlight] = useState<Flight | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "unsupported">("loading");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc("get_my_golf_tournament_flight", { p_tournament_id: id });
        if (!active) return;
        if (error) {
          setFlight(null);
          setState(error.code === "PGRST202" ? "unsupported" : "error");
          return;
        }
        setFlight(data as Flight | null);
        setState("ready");
      } catch {
        if (active) {
          setFlight(null);
          setState("error");
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [id, refresh]);

  if (state === "unsupported") return null;
  return (
    <section aria-label="ก๊วนของฉัน" className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">ก๊วนของฉัน</h2>
        <button data-golf-button="text" type="button" disabled={state === "loading"} onClick={() => { setState("loading"); setRefresh(n => n + 1); }}
          className="min-h-11 text-sm font-semibold underline disabled:opacity-50">อัปเดตก๊วน</button>
      </div>
      {state === "loading" ? <p role="status" className="text-sm">กำลังโหลดก๊วน...</p>
        : state === "error" ? <p role="alert" className="text-sm text-red-800">โหลดก๊วนไม่สำเร็จ ลองกดอัปเดตก๊วนอีกครั้ง</p>
        : !flight ? <p className="text-sm">ยังไม่พบก๊วนของคุณ เมื่อผู้จัดประกาศแล้วให้กดอัปเดตก๊วน</p>
        : (
          <div className="rounded-xl bg-green-50 p-3">
            <p className="mb-2 text-sm font-bold">ก๊วน {flight.flight_number}</p>
            {(flight.tee_time || flight.start_hole) && (
              <dl className="mb-3 space-y-1 border-b border-green-100 pb-2 text-sm">
                {flight.tee_time && <div><dt className="inline font-semibold">เวลาออกรอบ:</dt> <dd className="inline">{flight.tee_time} น. (เวลาไทย)</dd></div>}
                {flight.start_hole && <div><dt className="inline font-semibold">หลุมเริ่ม:</dt> <dd className="inline">หลุม {flight.start_hole}</dd></div>}
              </dl>
            )}
            <ul className="space-y-1 text-sm">
              {flight.players.map((player, index) => (
                <li key={index} className="break-words">{player.nickname}{player.is_me ? " (คุณ)" : ""}</li>
              ))}
            </ul>
          </div>
        )}
    </section>
  );
}
