export type GrossExportRow = {
  place: number | null;
  nickname: string;
  gross: number | null;
  points?: number | null;
  net?: number | null;
  playing_handicap?: number | null;
  to_par: number | null;
  holes_played: number;
};

export type GrossExport = {
  name: string;
  tournament_date: string;
  holes: number;
  published: boolean;
  mode?: "gross" | "net" | "system_36" | "double_peoria" | "stableford";
  rows: GrossExportRow[];
};

function csvCell(value: string | number | null): string {
  if (value === null) return '""';
  let cell = String(value);
  if (typeof value === "string") {
    cell = cell.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
    // User-controlled names can look like formulas to spreadsheet apps.
    if (/^[\s\u200b-\u200f\uFEFF]*[=+\x2d@＝＋－＠]/u.test(cell)) cell = "'" + cell;
  }
  return '"' + cell.replace(/"/g, '""') + '"';
}

export function grossResultsCsv(report: GrossExport): string {
  const net = report.mode === "net" || report.mode === "system_36" || report.mode === "double_peoria";
  const points = report.mode === "stableford";
  const title: (string | number | null)[] = [
    "รายการ", "วันที่", "สถานะประกาศ", "อันดับ", "ชื่อเล่น", "Gross", ...(net ? ["แต้มต่อ", "Net"] : []),
    ...(points ? ["แต้ม Stableford"] : []), "เทียบพาร์", "หลุมที่กรอก", "จำนวนหลุม", "สถานะสกอร์",
  ];
  const rows = report.rows.map((row) => [
    report.name, report.tournament_date, report.published ? "ประกาศแล้ว" : "ยังไม่ประกาศ",
    row.place, row.nickname, row.gross, ...(net ? [row.playing_handicap ?? null, row.net ?? null] : []),
    ...(points ? [row.points ?? null] : []), row.to_par, row.holes_played,
    report.holes, row.place === null ? "กรอกไม่ครบ" : "กรอกครบ",
  ]);
  return "\uFEFF" + [title, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function grossResultsFilename(report: Pick<GrossExport, "name" | "tournament_date" | "mode">): string {
  const title = report.name.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").trim().slice(0, 60) || "Golfgag";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(report.tournament_date) ? report.tournament_date : "results";
  const prefix = report.mode === "double_peoria" ? "Double-Peoria" : report.mode === "stableford" ? "Stableford"
    : report.mode === "system_36" ? "System-36" : report.mode === "net" ? "Net" : "Gross";
  return prefix + "-" + title + "-" + date + ".csv";
}
