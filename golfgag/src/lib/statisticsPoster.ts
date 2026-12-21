export type StatisticsPoster = {
  period: string;
  holes: 9 | 18;
  totalRounds: number;
  handicap: number | null;
  completed: number;
  average: number | null;
  best: { score: number; course: string } | null;
  worst: { score: number; course: string } | null;
  recent: { score: number; dateLabel: string }[];
  categories: { label: string; count: number }[];
  classifiedHoles: number;
  top: { course: string; rounds: number; average: number | null } | null;
};

const NUM = new Intl.NumberFormat("th-TH");
const DEC = new Intl.NumberFormat("th-TH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ink = "#f3f5e9", muted = "#bfd5bd", lime = "#d3f979", dark = "#123522";

export function drawStatisticsPoster(ctx: CanvasRenderingContext2D, data: StatisticsPoster, logo: HTMLImageElement) {
  function label(text: string, x: number, y: number, size: number, color = ink, bold = false, maxWidth = 950) {
    let fontSize = size;
    const style = () => `${bold ? 700 : 400} ${fontSize}px Arial, "Noto Sans Thai", sans-serif`;
    ctx.font = style();
    while (ctx.measureText(text).width > maxWidth && fontSize > size * .74) {
      fontSize--;
      ctx.font = style();
    }
    if (ctx.measureText(text).width > maxWidth) {
      const parts = Array.from(text);
      while (parts.length && ctx.measureText(parts.join("") + "…").width > maxWidth) parts.pop();
      text = parts.join("") + "…";
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function box(x: number, y: number, w: number, h: number, fill: string, radius = 16, border = "#416751") {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.fillStyle = fill;
    ctx.fill();
    if (border) { ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke(); }
  }
  function line(x: number, y: number, x2: number, y2: number, color: string) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const bg = ctx.createRadialGradient(1050, 40, 0, 1050, 40, 1350);
  bg.addColorStop(0, "#2d6441");
  bg.addColorStop(.57, "#123626");
  bg.addColorStop(1, "#081f17");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);
  const logoScale = 758 / Math.max(logo.naturalWidth, logo.naturalHeight);
  const logoWidth = Math.round(logo.naturalWidth * logoScale);
  const logoHeight = Math.round(logo.naturalHeight * logoScale);
  ctx.save();
  ctx.globalAlpha = .18;
  ctx.drawImage(logo, Math.round((1080 - logoWidth) / 2), Math.round((1350 - logoHeight) / 2), logoWidth, logoHeight);
  ctx.restore();
  ctx.strokeStyle = "#a0d88270";
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(500 + i * 23, -30);
    ctx.bezierCurveTo(280 + i * 35, 225, 430 + i * 25, 265, 657 + i * 22, 331);
    ctx.bezierCurveTo(861 + i * 13, 390, 946 + i * 15, 450, 1100, 494);
    ctx.stroke();
  }
  ctx.strokeStyle = lime;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(72, 84); ctx.lineTo(72, 60); ctx.lineTo(89, 65); ctx.lineTo(72, 73);
  ctx.moveTo(64, 84); ctx.lineTo(84, 84); ctx.stroke();
  label("G O L F G A G", 101, 86, 27, lime, true);
  label("P E R S O N A L   S C O R E C A R D", 62, 156, 21, muted, true);
  label("MY GOLF", 59, 264, 108, ink, true, 510);
  label("STATS", 563, 264, 108, lime, true, 370);
  box(62, 314, 288, 49, "#102b20", 25);
  label(data.period, 78, 348, 24, ink, false, 254);
  box(364, 314, 136, 49, lime, 25, "");
  label(data.holes + " หลุม", 384, 348, 25, dark, true, 96);

  const tiles = [
    { x: 62, w: 345, title: "สกอร์เฉลี่ย", score: data.average === null ? "–" : DEC.format(data.average),
      detail: data.completed ? `จาก ${NUM.format(data.completed)} รอบที่จดครบ` : "ยังไม่มีรอบที่จดครบ", primary: true },
    { x: 420, w: 292, title: "สกอร์ดีที่สุด", score: data.best ? NUM.format(data.best.score) : "–", detail: data.best?.course ?? "" },
    { x: 725, w: 293, title: "สกอร์แย่ที่สุด", score: data.worst ? NUM.format(data.worst.score) : "–", detail: data.worst?.course ?? "" },
  ];
  for (const t of tiles) {
    box(t.x, 396, t.w, 187, t.primary ? lime : "#153b2cba", 18, t.primary ? "" : "#416751");
    label(t.title, t.x + 20, 436, 24, t.primary ? dark : ink, true);
    label(t.score, t.x + 20, 518, 75, t.primary ? dark : ink, true, t.w - 40);
    label(t.detail, t.x + 20, 555, 20, t.primary ? "#244a2d" : muted, false, t.w - 40);
  }
  box(62, 601, 471, 64, "#143426bc", 14);
  box(546, 601, 472, 64, "#143426bc", 14);
  label(`ออกรอบทั้งหมด  ${NUM.format(data.totalRounds)} รอบ`, 81, 641, 25, muted, true, 434);
  label(`Handicap ปัจจุบัน  ${data.handicap === null ? "–" : DEC.format(data.handicap)}`, 565, 641, 25, muted, true, 432);

  line(62, 695, 1018, 695, "#416751");
  label(`สกอร์ ${NUM.format(data.recent.length)} รอบล่าสุด`, 62, 738, 29, ink, true);
  ctx.textAlign = "right";
  label(data.holes + " หลุม · จดสกอร์ครบ", 1018, 738, 20, muted);
  ctx.textAlign = "left";
  const recent = data.recent.slice(-10);
  if (recent.length > 1) {
    const min = Math.min(...recent.map((r) => r.score)) - 2;
    const max = Math.max(...recent.map((r) => r.score)) + 2;
    const y = (score: number) => 773 + 115 * (max - score) / (max - min);
    const ticks = [max, Math.round((min + max) / 2), min];
    ticks.forEach((t) => { line(126, y(t), 996, y(t), "#426650"); label(NUM.format(t), 68, y(t) + 5, 18, muted); });
    const points = recent.map((r, i) => ({ x: 126 + 818 * i / (recent.length - 1), y: y(r.score) }));
    const gradient = ctx.createLinearGradient(0, 776, 0, 895);
    gradient.addColorStop(0, "#d3f97958"); gradient.addColorStop(1, "#d3f97908");
    ctx.beginPath(); ctx.moveTo(126, 892); points.forEach((p) => ctx.lineTo(p.x, p.y)); ctx.lineTo(944, 892);
    ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
    ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.strokeStyle = lime; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.stroke();
    for (const [i, p] of points.entries()) {
      ctx.beginPath(); ctx.arc(p.x, p.y, i === points.length - 1 ? 7 : 4, 0, Math.PI * 2); ctx.fillStyle = lime; ctx.fill();
    }
    label(recent[0].dateLabel, 126, 917, 18, muted);
    ctx.textAlign = "right";
    label(recent[recent.length - 1].dateLabel, 945, 917, 18, muted);
    ctx.textAlign = "left";
    label(NUM.format(recent[recent.length - 1].score), 957, points[points.length - 1].y + 6, 20, lime, true, 58);
  } else {
    box(62, 763, 956, 146, "#153829bd", 14);
    label("ต้องมีสกอร์ครบอย่างน้อย 2 รอบ จึงจะเห็นแนวโน้ม", 90, 844, 25, muted, false, 900);
  }

  label("ผลงานรายหลุม", 62, 969, 29, ink, true);
  ctx.textAlign = "right";
  label(`รวม ${NUM.format(data.classifiedHoles)} หลุมที่จัดหมวดได้`, 1018, 969, 19, muted);
  ctx.textAlign = "left";
  data.categories.slice(0, 8).forEach((m, i) => {
    const x = 62 + i % 4 * 241, y = 991 + Math.floor(i / 4) * 58;
    box(x, y, 233, 51, "#143426bc", 11);
    label(m.label, x + 12, y + 32, 18, muted, false, 160);
    ctx.textAlign = "right";
    label(NUM.format(m.count), x + 220, y + 34, 26, ink, true, 63);
    ctx.textAlign = "left";
  });
  box(62, 1124, 956, 85, "#1b4733", 15);
  label("สนามที่ตีบ่อยที่สุด", 78, 1173, 22, muted);
  ctx.textAlign = "right";
  if (data.top) {
    label(`${data.top.course} · ${NUM.format(data.top.rounds)} รอบ`, 1001, 1161, 24, ink, true, 669);
    if (data.top.average != null) {
      label(`${data.holes} หลุม เฉลี่ย ${DEC.format(data.top.average)}`, 1001, 1187, 19, muted, false, 600);
    }
  } else {
    label("ยังไม่มีข้อมูลสนามในช่วงนี้", 1001, 1174, 22, muted, false, 680);
  }
  label("GOLF STATISTICS  /  SCORECARD", 1017, 1246, 17, muted);
  ctx.textAlign = "left";
  label("golfgag.vercel.app", 62, 1246, 18, muted);
}

export async function createStatisticsPng(data: StatisticsPoster): Promise<Blob> {
  const logo = new Image();
  logo.src = "/golfgag-stats-logo.webp";
  await Promise.all([document.fonts.ready, logo.decode()]);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  drawStatisticsPoster(ctx, data, logo);
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error("PNG unavailable")), "image/png",
  ));
}
