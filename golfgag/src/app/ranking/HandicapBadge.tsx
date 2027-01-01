export function HandicapBadge({value}: {value?: number | null}) {
  const display = value == null || !Number.isFinite(Number(value)) ? "–" : Number(value).toFixed(1);
  return <span className="mt-1 block text-xs font-normal text-[#55745d]">HCP <strong className="font-bold tabular-nums">{display}</strong></span>;
}
