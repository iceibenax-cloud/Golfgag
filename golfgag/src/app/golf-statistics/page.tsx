"use client";

import Link from "next/link";
import { SaveStatisticsImage } from "@/components/SaveStatisticsImage";
import { Suspense, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Period = "month" | "year" | "all";
type Score = { score: number; date: string; course: string };
type Summary = { count: number; average: number | null; best: Score | null; worst: Score | null; recent: Score[] };
type CourseStats = { name: string; rounds: number; average_9: number | null; average_18: number | null; count_9: number; count_18: number };
type Dashboard = {
  total_rounds: number;
  complete_rounds: number;
  handicap: number | null;
  first_date: string | null;
  last_date: string | null;
  holes: number;
  categories: Record<string, number | undefined>;
  courses: CourseStats[];
  scores: Record<9 | 18, Summary>;
};

const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const categories = [
  ["hole_in_one", "Hole-in-One"], ["albatross", "Albatross"], ["eagle", "Eagle"], ["birdie", "Birdie"],
  ["par", "Par"], ["bogey", "Bogey"], ["double_bogey", "Double Bogey"], ["blowup", "เละ (+3 ขึ้นไป)"],
] as const;
const dates = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
const whole = new Intl.NumberFormat("th-TH");
const decimal = new Intl.NumberFormat("th-TH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const card = "rounded-2xl border border-green-100 bg-[#f7faf5] p-3";
const section = "rounded-3xl bg-white p-4 shadow-sm sm:p-5";
const field = "min-h-11 rounded-xl border border-green-200 bg-white px-3 text-sm text-green-950";
const button = "min-h-10 rounded-xl px-3 py-2 text-sm font-semibold";
const ymd = (year: number, month: number) => year + "-" + String(month).padStart(2, "0") + "-01";
const shortDate = (date: string) => dates.format(new Date(date + "T00:00:00+07:00"));

function initialDate() {
  const parts = new Intl.DateTimeFormat("en", { year: "numeric", month: "numeric", timeZone: "Asia/Bangkok" })
    .formatToParts(new Date());
  return { year: Number(parts.find(({ type }) => type === "year")?.value),
    month: Number(parts.find(({ type }) => type === "month")?.value) };
}

function CourseAverages({ course }: { course: CourseStats }) {
  const values = ([9, 18] as const).flatMap((holes) => {
    const average = holes === 9 ? course.average_9 : course.average_18;
    return average == null ? [] : [{ holes, average, count: holes === 9 ? course.count_9 : course.count_18 }];
  });
  if (!values.length) return <p className="mt-1 text-xs text-gray-600">ยังไม่มีรอบ 9 หรือ 18 หลุมที่จดสกอร์ครบ</p>;
  return <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-green-900">
    {values.map(({ holes, average, count }) => <li key={holes}>
      เฉลี่ย {holes} หลุม <strong>{decimal.format(average)}</strong> ({whole.format(count)} รอบ)
    </li>)}
  </ul>;
}

function Plot({ recent }: { recent: Score[] }) {
  if (recent.length < 2) return <p className="text-sm text-gray-600">ต้องมีสกอร์ครบอย่างน้อย 2 รอบ จึงจะเห็นแนวโน้ม</p>;
  const lows = Math.min(...recent.map((x) => x.score));
  const highs = Math.max(...recent.map((x) => x.score));
  const min = lows - 2;
  const max = highs + 2;
  const dots = recent.map((r, i) => ({ x: 38 + i * 272 / (recent.length - 1), y: 14 + (max - r.score) * 91 / (max - min) }));
  const points = dots.map((p) => p.x + "," + p.y).join(" ");
  const last = recent[recent.length - 1];
  return <figure>
    <svg viewBox="0 0 328 126" role="img" aria-label={`สกอร์รอบแรก ${recent[0].score} สโตรก รอบล่าสุด ${last.score} สโตรก`} className="w-full">
      {[max, Math.round((max + min) / 2), min].map((tick) => {
        const y = 14 + (max - tick) * 91 / (max - min);
        return <g key={tick}><text x="27" y={y + 4} textAnchor="end" fontSize="12" fill="#4a6759">{tick}</text>
          <path d={`M33 ${y} H319`} stroke="#dceadd" /></g>;
      })}
      <polygon points={`38,105 ${points} 310,105`} fill="#e5f0e7" />
      <polyline points={points} fill="none" stroke="#276748" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
      {dots.map((p,i) => <circle key={i} cx={p.x} cy={p.y} r={i === dots.length - 1 ? 5 : 3.5} fill="#276748">
        <title>{shortDate(recent[i].date)} · {recent[i].course} · {recent[i].score}</title></circle>)}
      <text x="38" y="123" fontSize="12" fill="#4a6759">{shortDate(recent[0].date)}</text>
      <text x="310" y="123" textAnchor="end" fontSize="12" fill="#4a6759">{shortDate(last.date)}</text>
    </svg>
    <figcaption className="mt-1 text-sm text-green-900">ล่าสุด <b>{whole.format(last.score)}</b> · {last.course}</figcaption>
  </figure>;
}

function GolfStatisticsContent() {
  const [today] = useState(initialDate);
  const [period, setPeriod] = useState<Period>("month");
  const [year, setYear] = useState(today.year);
  const [month, setMonth] = useState(today.month);
  const [holeCount, setHoleCount] = useState<9 | 18>(18);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data: Dashboard | null; failure?: "auth" | "fetch" } | null>(null);
  const [yearsSeen, setYearsSeen] = useState<[number, number] | null>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const from = period === "all" ? null : ymd(year, period === "month" ? month : 1);
  const to = period === "all" ? null : period === "year" || month === 12 ? ymd(year + 1, 1) : ymd(year, month + 1);
  const key = JSON.stringify([from, to, retry]);

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (!current) return;
        if (!auth.user) {
          setResult({ key, data: null, failure: !authError || authError.name === "AuthSessionMissingError" || authError.status === 401 ? "auth" : "fetch" });
          return;
        }
        if (authError) throw authError;
        const { data, error } = await supabase.rpc("get_my_golf_statistics_dashboard", { p_start: from, p_end: to });
        if (!current) return;
        if (error || !data) throw error ?? new Error("Statistics unavailable");
        const dashboard = data as Dashboard;
        if (dashboard.first_date && dashboard.last_date) {
          setYearsSeen([Number(dashboard.first_date.slice(0, 4)), Number(dashboard.last_date.slice(0, 4))]);
        }
        setResult({ key, data: dashboard });
      } catch {
        if (current) setResult({ key, data: null, failure: "fetch" });
      }
    }
    void load();
    return () => { current = false; };
  }, [from, to, key]);

  const active = result?.key === key ? result : null;
  const data = active?.data;
  const selected = data?.scores[holeCount];
  const first = Math.max(1900, Math.min(today.year, yearsSeen?.[0] ?? today.year, year));
  const latest = Math.min(2100, Math.max(today.year, yearsSeen?.[1] ?? today.year, year));
  const years = Array.from({ length: latest - first + 1 }, (_, i) => latest - i);
  const periodLabel = period === "all" ? "ทั้งหมด" : period === "year" ? `${year + 543}` : `${months[month - 1]} ${year + 543}`;
  const top = data?.courses[0];
  const unknown = data?.categories.unclassified ?? 0;
  const condor = data?.categories.condor ?? 0;

  return <main className="min-h-screen bg-[#edf3e9] p-3 text-[#183d2d] sm:p-6">
    <div className="mx-auto max-w-2xl space-y-3">
      <header className={section}>
        <Link href="/" data-golf-button="text" className="inline-block py-2 text-sm font-semibold">← หน้าหลัก</Link>
        <h1 className="mt-1 text-3xl font-bold">Golf Statistics</h1>
        <p className="mt-1 text-sm text-gray-600">สถิติส่วนตัวจากเริ่มออกรอบและก๊วนของฉัน</p>
        {data && selected && data.total_rounds > 0 && <SaveStatisticsImage key={key + ":" + holeCount} data={{
          period: period === "month" ? new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "Asia/Bangkok" })
            .format(new Date(ymd(year,month) + "T00:00:00+07:00")) : period === "year" ? `ปี ${year + 543}` : "ทุกช่วงเวลา",
          holes: holeCount, totalRounds: data.total_rounds, handicap: data.handicap, completed: selected.count,
          average: selected.average, best: selected.best, worst: selected.worst,
          recent: selected.recent.map((r) => ({ score: r.score, dateLabel: shortDate(r.date) })),
          categories: categories.map(([id,label]) => ({ label, count: data.categories[id] ?? 0 })),
          classifiedHoles: categories.reduce((sum,[id]) => sum + (data.categories[id] ?? 0), 0),
          top: top ? { course: top.name, rounds: top.rounds, average: holeCount === 9 ? top.average_9 : top.average_18 } : null,
        }} /> }
      </header>
      <section className={section} aria-label="ช่วงเวลาที่ต้องการดู">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#edf3e9] p-1">
          {([["month","เดือน"],["year","ปี"],["all","ทั้งหมด"]] as const).map(([value,label]) => (
            <button key={value} type="button" data-golf-button="choice" aria-pressed={period === value}
              className={`${button} ${period === value ? "bg-white text-green-950 shadow-sm" : "text-gray-600"}`}
              onClick={() => setPeriod(value)}>{label}</button>
          ))}
        </div>
        {period !== "all" && <div className="mt-2 flex flex-wrap gap-2">
          {period === "month" && <select aria-label="เลือกเดือน" value={month} onChange={(e) => setMonth(Number(e.target.value))} className={field}>
            {months.map((m,i) => <option key={m} value={i+1}>{m}</option>)}
          </select>}
          <select aria-label="เลือกปี" value={year} onChange={(e) => setYear(Number(e.target.value))} className={field}>
            {years.map((y) => <option key={y} value={y}>{y + 543}</option>)}
          </select>
        </div>}
      </section>
      {!active && <p role="status" className={section}>กำลังโหลดสถิติ…</p>}
      {active?.failure === "auth" && <div className={section}>เข้าสู่ระบบเพื่อดูสถิติส่วนตัว{" "}
        <Link href="/login" className="font-semibold underline">เข้าสู่ระบบ</Link>
      </div>}
      {active?.failure === "fetch" && <div role="alert" className={section}>โหลดสถิติไม่สำเร็จ{" "}
        <button data-golf-button="text" type="button" className="font-semibold underline" onClick={() => setRetry((n) => n + 1)}>ลองใหม่</button>
      </div>}
      {data && <>
        <section className="grid grid-cols-2 gap-2" aria-label="ภาพรวม">
          <div className={section}><p className="text-sm text-gray-600">ออกรอบทั้งหมด</p>
            <p className="text-3xl font-bold">{whole.format(data.total_rounds)} <span className="text-base font-medium">รอบ</span></p>
            <p className="text-xs text-gray-600">สกอร์ครบ {whole.format(data.complete_rounds)} รอบ</p></div>
          <div className={section}><p className="text-sm text-gray-600">Handicap ปัจจุบัน</p>
            <p className="text-3xl font-bold">{data.handicap == null ? "–" : decimal.format(data.handicap)}</p>
            <p className="text-xs text-gray-600">ค่าประมาณแบบเดียวกับโปรไฟล์</p></div>
        </section>
        {data.total_rounds === 0 && <p className={section}>ยังไม่มีรอบที่บันทึกสกอร์ในช่วงนี้</p>}
        <section className={section}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold">สกอร์ของฉัน</h2>
            <div className="flex gap-1 rounded-xl bg-[#edf3e9] p-1">
              {([9,18] as const).map((n) => <button data-golf-button="choice" type="button" key={n} aria-pressed={holeCount === n}
                className={`${button} ${holeCount === n ? "bg-white shadow-sm" : ""}`} onClick={() => setHoleCount(n)}>{n} หลุม</button>)}
            </div>
          </div>
          {selected && selected.count > 0 ? <>
            <div className={`${card} mt-3 flex flex-wrap items-center justify-between gap-1`}><p>สกอร์เฉลี่ย · {whole.format(selected.count)} รอบ</p>
              <strong className="text-3xl">{decimal.format(selected.average ?? 0)}</strong></div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {([["สกอร์ดีที่สุด", selected.best],["สกอร์แย่ที่สุด", selected.worst]] as const).map(([label, value]) => (
                <div className={card} key={label}>
                  <p className="text-sm text-gray-600">{label}</p><strong className="text-2xl">{value?.score ?? "–"}</strong>
                  {value && <p className="break-words text-xs text-gray-600">{value.course} · {shortDate(value.date)}</p>}
                </div>
              ))}
            </div>
            <h3 className="mb-2 mt-4 font-bold">สกอร์ {selected.recent.length} รอบล่าสุด</h3>
            <Plot recent={selected.recent}/>
          </> : <p className="mt-3 text-sm text-gray-600">ยังไม่มีรอบ {holeCount} หลุมที่บันทึกสกอร์ครบในช่วงนี้</p>}
        </section>
        <section className={section}>
          <div className="mb-3 flex flex-wrap justify-between gap-1"><h2 className="text-xl font-bold">ผลงานรายหลุม</h2>
            <p className="self-center text-sm text-gray-600">รวม {whole.format(data.holes)} หลุม</p></div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {categories.map(([k,label]) => <div key={k} className={`${card} text-center`}><p className="text-sm text-gray-600">{label}</p>
              <strong className="text-xl">{whole.format(data.categories[k] ?? 0)}</strong></div>)}
          </div>
          <p className="mt-2 text-xs text-gray-600">รวมสกอร์ที่บันทึกแล้วทั้ง 9 และ 18 หลุม แต่ละหลุมนับครั้งเดียว</p>
          {condor > 0 && <p className="mt-1 text-xs text-gray-600">ต่ำกว่าพาร์ 4 ขึ้นไป (ไม่ใช่ Hole-in-One) {whole.format(condor)} หลุม</p>}
          {unknown > 0 && <p className="mt-1 text-xs text-gray-600">ยังจัดหมวดไม่ได้ {whole.format(unknown)} หลุม เพราะไม่มีข้อมูลพาร์ที่ใช้ได้</p>}
        </section>
        <section className={section}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0"><h2 className="font-bold">สนามที่ตีบ่อยที่สุด</h2>
              <p className="mt-1 break-words text-sm">{top ? `${top.name} · ${whole.format(top.rounds)} รอบ` : "ยังไม่มีข้อมูลสนามในช่วงนี้"} </p>
              {top && <CourseAverages course={top} />}</div>
            {top && <button data-golf-button="primary" type="button" className={`${button} bg-[#246444] text-white`} onClick={() => modal.current?.showModal()}>ดูทุกสนาม</button>}
          </div>
          <dialog ref={modal} aria-labelledby="golf-stats-course-title" className="m-auto max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-auto rounded-2xl bg-white p-4 text-green-950 shadow-xl backdrop:bg-black/50">
            <div className="flex items-center justify-between gap-2"><h2 id="golf-stats-course-title" className="text-xl font-bold">สนามที่ออกรอบ</h2>
              <button data-golf-button="secondary" type="button" aria-label="ปิดรายชื่อสนาม" className={button} onClick={() => modal.current?.close()}>✕</button></div>
            <p className="mt-1 text-sm text-gray-600">{periodLabel} · {whole.format(data.courses.length)} สนาม · {whole.format(data.total_rounds)} รอบ</p>
            <p className="mt-1 text-xs text-gray-600">ค่าเฉลี่ยคิดเฉพาะรอบที่จดสกอร์ครบ</p>
            <ol className="mt-3 divide-y divide-green-100">
              {data.courses.map((c) => <li className="py-3" key={c.name}>
                <div className="flex justify-between gap-3 text-sm"><b className="min-w-0 break-words">{c.name}</b>
                  <span className="shrink-0">{whole.format(c.rounds)} รอบ</span></div>
                <CourseAverages course={c} />
                <div aria-hidden="true" className="mt-2 h-1.5 rounded-full bg-green-100"><div className="h-full rounded-full bg-[#438265]"
                  style={{ width: 100 * c.rounds / (top?.rounds || 1) + "%" }}/></div>
              </li>)}
            </ol>
          </dialog>
        </section>
      </>}
      <p className="px-1 pb-2 text-xs text-gray-600">นับรอบที่จดสกอร์ของตัวเองอย่างน้อย 1 หลุม ไม่รวมทัวร์นาเมนต์</p>
    </div>
  </main>;
}

export default function GolfStatistics() {
  return <Suspense fallback={<main className="min-h-screen bg-[#edf3e9] p-4 text-green-950">กำลังโหลด Golf Statistics…</main>}>
    <GolfStatisticsContent />
  </Suspense>;
}
