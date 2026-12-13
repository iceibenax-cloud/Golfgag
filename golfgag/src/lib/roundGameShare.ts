const number = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });

function signed(value: number) {
  const normalized = Math.abs(value) < 0.005 ? 0 : value;
  return (normalized > 0 ? "+" : "") + number.format(normalized || 0);
}

export function formatRoundGameShare({
  mode, counted, holes, unit, totals, notes = [],
}: {
  mode: string;
  counted: number;
  holes: number;
  unit: string;
  totals: readonly { name: string; value: number; satang?: number }[];
  notes?: readonly string[];
}) {
  const lines = totals.map(({ name, value, satang }) => {
    const cleanName = name.replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ").trim() || "ไม่ระบุชื่อ";
    return `${cleanName}: ${signed(value)} ${unit}${satang === undefined ? "" : ` (${signed(satang / 100)} บาท)`}`;
  });
  return [`⛳ สรุปยอด ${mode}`, `นับ ${counted}/${holes} หลุม`, "", ...lines, ...(notes.length ? ["", ...notes] : [])].join("\n");
}
