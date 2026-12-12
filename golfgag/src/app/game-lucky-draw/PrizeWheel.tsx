import type { RefObject } from "react";
import { wheelColors } from "./wheel";

export type WheelKind = "regular" | "grand";
export type WheelResult = {
  kind: WheelKind;
  pool: readonly string[];
  winner: string;
  angle: number;
};

function shortName(name: string) {
  const characters = Array.from(name);
  return characters.length > 12 ? `${characters.slice(0, 11).join("")}…` : name;
}

export function PrizeWheel({ wheelRef, stageRef, pool, spinning, result }: {
  wheelRef: RefObject<HTMLDivElement | null>;
  stageRef: RefObject<HTMLDivElement | null>;
  pool: readonly string[];
  spinning: WheelKind | null;
  result: WheelResult | null;
}) {
  return (
    <div ref={stageRef} className="rounded-3xl border border-[#dce9d9] bg-[#eef5ea] px-3 py-4 text-center sm:p-5">
      <div aria-hidden="true" className="relative mx-auto aspect-square w-full max-w-[17rem]">
        <div className="absolute inset-2 rounded-full border-4 border-white bg-white shadow-lg">
          <div
            ref={wheelRef}
            className="absolute inset-0 rounded-full"
            style={{
              backgroundImage: wheelColors(pool.length),
              transform: `rotate(${spinning ? 0 : result?.angle ?? 0}deg)`,
            }}
          >
            {pool.length > 0 && pool.length <= 24 && (
              <svg viewBox="0 0 300 300" className="size-full overflow-visible">
                {pool.map((name, index) => {
                  const midpoint = 360 * (index + 0.5) / pool.length;
                  const upsideDown = midpoint > 90 && midpoint < 270;
                  return (
                    <g key={name} transform={`rotate(${midpoint} 150 150)`}>
                      <text
                        x="150" y="51" fill="#ffffff" fontSize={pool.length > 12 ? 15 : 16}
                        fontWeight="700" dominantBaseline="central" textAnchor="middle"
                        stroke="#000000" strokeWidth="2.8" strokeOpacity=".45" paintOrder="stroke"
                        transform={upsideDown ? "rotate(180 150 51)" : undefined}
                      >
                        {pool.length > 12 ? index + 1 : shortName(name)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>
        <span className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 border-x-[12px] border-t-[24px] border-x-transparent border-t-[#ffbc37] drop-shadow-md" />
        <span className="pointer-events-none absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-[#e8ca79] bg-white text-xl shadow-sm">
          {spinning === "grand" || (!spinning && result?.kind === "grand") ? "🏆" : "🎁"}
        </span>
      </div>
      <div role="status" aria-atomic="true" className="mt-3 min-h-14 break-words">
        {spinning ? (
          <p className="font-semibold">กำลังหมุน{spinning === "grand" ? "รางวัลใหญ่" : "วงล้อ"}…</p>
        ) : result ? (
          <>
            <p className="text-sm font-semibold text-[#55745d]">
              {result.kind === "grand" ? "ผู้ได้รางวัลใหญ่" : "ผู้ได้รางวัลทั่วไปล่าสุด"}
            </p>
            <p className="text-2xl font-bold">{result.winner}</p>
          </>
        ) : (
          <p className="text-sm text-[#55745d]">{pool.length ? `พร้อมหมุน · ${pool.length} คน` : "ใส่รายชื่อเพื่อหมุนวงล้อ"}</p>
        )}
      </div>
    </div>
  );
}
