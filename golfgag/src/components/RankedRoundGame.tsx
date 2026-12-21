"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { groupRankRule, isRankSchedule, isTurboHole, parseBaht, parseRankUnit, MAX_RANK_CAP_SATANG, MAX_RANK_UNIT_SATANG, settleGroupRankedRound, settleRankedRound, type GameHole, type GamePlayer, type GameScores } from "@/lib/roundGameTotals";
import { formatRoundGameShare } from "@/lib/roundGameShare";
import { RoundGameShareButton } from "@/components/RoundGameShareButton";

const formatter = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });
const signed = (value: number) => (value > 0 ? "+" : "") + formatter.format(value || 0);
const input = "mt-1 block w-full min-w-0 rounded-xl border border-gray-300 p-2";

function presets(size: number) {
  if (size < 2) return [];
  const firstLast = Array.from({ length: size }, (_, i) => i === 0 ? 1 : i === size - 1 ? -1 : 0);
  const fixed = groupRankRule(size);
  if (fixed) return [[...fixed]];
  return [firstLast];
}

type Rules = { unit_satang: number; cap_satang: number; can_edit: boolean; player_ids: string[] | null; rank_units: number[] | null; turbo: boolean; revision: number };
type Draft = { unit: string; ids: string[]; units: string[]; cap: string; turbo: boolean; revision: number };

function playerIds(rules: Rules, players: GamePlayer[]) {
  return rules.player_ids ?? players.map(({ id }) => id);
}
function ruleUnits(rules: Rules, size: number) {
  return groupRankRule(size) ?? rules.rank_units ?? presets(size)[0] ?? [];
}
function makeDraft(rules: Rules, players: GamePlayer[]): Draft {
  const ids = playerIds(rules, players).filter((id) => players.some((p) => p.id === id));
  const units = ruleUnits(rules, ids.length);
  return {
    ids,
    units: (ids.length === units.length ? units : presets(ids.length)[0] ?? []).map(String),
    cap: String(rules.cap_satang / 100),
    unit: String(rules.unit_satang / 100),
    turbo: rules.turbo,
    revision: rules.revision,
  };
}

export function RankedRoundGame({ players, holes, scores, roundId, scope, active, readOnly = false }: {
  players: GamePlayer[];
  holes: GameHole[];
  scores: GameScores;
  roundId: string;
  scope: "group" | "casual";
  active: boolean;
  readOnly?: boolean;
}) {
  const [rules, setRules] = useState<Rules | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!active) return;
    let current = true;
    let loading = false;
    async function load(background = false) {
      if (loading) return;
      loading = true;
      try {
        const { data, error } = await supabase.rpc("get_ranked_round_terms", { p_round_id: roundId, p_scope: scope }).single<Rules>();
        if (!current) return;
        if (error || !data) throw error ?? new Error("Missing ranked round");
        setRules((previous) => !previous || data.revision >= previous.revision ? data : previous);
        setLoadError(false);
      } catch {
        if (current && !background) setLoadError(true);
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 15000);
    return () => { current = false; window.clearInterval(timer); };
  }, [active, roundId, scope, attempt]);

  function reload() {
    setRules(null);
    setLoadError(false);
    setDraft(null);
    setNotice("");
    setAttempt((i) => i + 1);
  }

  if (!rules) return loadError ? (
    <p className="mt-4 text-sm text-red-800">โหลดกติกาของรอบไม่สำเร็จ ยังคำนวณยอดไม่ได้
      <button data-golf-button="text" type="button" onClick={reload} className="ms-2 underline">ลองใหม่</button>
    </p>
  ) : <p className="mt-4 text-sm text-gray-600">กำลังโหลดกติกาของรอบ</p>;

  const ids = playerIds(rules, players);
  const savedPlayers = players.filter(({ id }) => ids.includes(id));
  const savedUnits = ruleUnits(rules, ids.length);
  const validSaved = savedPlayers.length === ids.length && ids.length <= 32 && isRankSchedule(savedUnits);
  const turbo = rules.turbo && holes.some(({ number }) => isTurboHole(number));
  const fixedRound = !!groupRankRule(ids.length);
  const options = { turbo, capSatang: rules.cap_satang, unitSatang: rules.unit_satang };
  const rows = !validSaved ? [] : fixedRound
    ? settleGroupRankedRound(savedPlayers, holes, scores, options)
    : settleRankedRound(savedPlayers, holes, scores, savedUnits, options);
  const settled = rows.filter(({ status }) => status === "counted" || status === "partial");
  const holesWith = (test: (row: typeof rows[number]) => boolean) => rows.filter(test).map(({ hole }) => hole).join(", ");
  const pending = holesWith(({ status }) => status === "partial" || status === "tie");
  const voided = holesWith(({ status }) => status === "void");
  const rounded = holesWith((row) => !!row.rounded);
  const capped = holesWith((row) => row.capped);
  const totals = savedPlayers.map((_, i) => settled.reduce((sum, row) => sum + row.amounts[i], 0));
  const received = totals.reduce((sum, amount) => sum + Math.max(0, amount), 0);
  const paid = totals.reduce((sum, amount) => sum + Math.max(0, -amount), 0);
  const notes = [
    ...(pending ? [`หลุมที่ยังมียอดรอตัดสิน: ${pending}`] : []),
    ...(voided ? [`ยกหลุมที่เสมอทุกคน: ${voided}`] : []),
    ...(rounded ? [`ปัดเศษสตางค์เพื่อแบ่งยอด: ${rounded}`] : []),
    ...(capped ? [`จำกัดยอดตามเพดานจ่ายที่หลุม: ${capped}`] : []),
  ];
  const share = settled.length > 0 ? formatRoundGameShare({
    mode: "ได้–รอด–เสียรายหลุม",
    counted: settled.length,
    holes: holes.length,
    unit: "หน่วย",
    totals: savedPlayers.map(({ name }, i) => ({ name, value: totals[i] / rules.unit_satang, satang: totals[i] })),
    notes: [`หน่วยละ ${formatter.format(rules.unit_satang / 100)} บาท`, ...(turbo ? ["เทอร์โบหลุม 9/18 ×2"] : []), ...notes],
  }) : "";

  const current = draft ?? makeDraft(rules, players);
  const fixedDraft = groupRankRule(current.ids.length);
  const entered = fixedDraft ? [...fixedDraft] : current.units.map(parseRankUnit);
  const cap = parseBaht(current.cap);
  const rate = parseBaht(current.unit);
  const validRate = rate !== null && rate >= 1 && rate <= MAX_RANK_UNIT_SATANG;
  const validCap = cap !== null && cap <= MAX_RANK_CAP_SATANG;
  const validDraft = validRate && validCap && current.ids.length <= 32 && current.ids.length === entered.length
    && current.ids.every((id) => players.some((p) => p.id === id)) && isRankSchedule(entered);

  function togglePlayer(id: string, include: boolean) {
    const ids = include ? [...current.ids, id] : current.ids.filter((x) => x !== id);
    setDraft({ ...current, ids, units: (presets(ids.length)[0] ?? []).map(String) });
  }

  async function save() {
    if (readOnly || !rules?.can_edit || !draft || !validDraft || saving) return;
    setSaving(true);
    setNotice("");
    try {
      const { data, error } = await supabase.rpc("set_ranked_round_terms", {
        p_round_id: roundId, p_scope: scope, p_cap_satang: cap, p_player_ids: current.ids,
        p_rank_units: entered, p_turbo: current.turbo, p_expected_revision: current.revision, p_unit_satang: rate,
      });
      if (error?.code === "40001") {
        setNotice("มีคนบันทึกกติกาจากอีกเครื่องแล้ว กดอัปเดตกติกาก่อนแก้ใหม่");
        return;
      }
      if (error || typeof data !== "number") throw error ?? new Error("Rules save did not confirm");
      setRules((previous) => previous && previous.revision > data ? previous
        : { ...rules, cap_satang: cap, unit_satang: rate, player_ids: current.ids, rank_units: entered, turbo: current.turbo, revision: data });
      setDraft(null);
      setNotice("บันทึกกติกาของรอบแล้ว");
    } catch {
      setNotice("บันทึกไม่สำเร็จ ยังใช้กติกาที่บันทึกไว้เดิม");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-green-900">กติกาที่ใช้ร่วมกันทั้งรอบ</h3>
        <button data-golf-button="secondary" type="button" disabled={saving} onClick={() => {
          if (!draft || window.confirm("ทิ้งกติกาที่ยังไม่ได้บันทึกและโหลดใหม่?")) reload();
        }} className="rounded-xl px-2 py-2 text-xs font-semibold">อัปเดตกติกา</button>
      </div>
      <div className="space-y-1 rounded-xl bg-green-50 p-3 text-sm">
        <p>คนเล่น: {savedPlayers.map(({ name }) => name).join(", ") || "ยังไม่มี"}</p>
        <p>อันดับ: {savedUnits.map(signed).join(" / ")}</p>
        <div className="flex flex-wrap items-center gap-x-2">
          <p>หน่วยละ {formatter.format(rules.unit_satang / 100)} บาท</p>
          {!readOnly && rules.can_edit && <button data-golf-button="text" type="button" disabled={saving}
            onClick={() => setDraft((previous) => previous ?? makeDraft(rules, players))}
            className="min-h-10 px-1 text-sm font-semibold underline">ตั้งราคา</button>}
        </div>
        <p>เพดาน {formatter.format(rules.cap_satang / 100)} บาท/คน/หลุม · เทอร์โบ 9/18 {rules.turbo ? "เปิด" : "ปิด"}</p>
        <p className="text-xs text-gray-600">{readOnly ? "กติกาถูกล็อกแล้ว" : rules.player_ids ? "ใช้ค่าที่คนสร้างรอบบันทึก" : "ใช้ค่าเริ่มต้นของรอบจนกว่าคนสร้างจะบันทึก"}</p>
      </div>
      {!readOnly && rules.can_edit && <details open={draft ? true : undefined} className="space-y-3 rounded-xl border border-green-200 p-3">
        <summary className="cursor-pointer text-sm font-bold text-green-900">แก้กติกาของรอบ</summary>
        <fieldset disabled={saving} className="space-y-2">
          <legend className="sr-only">ค่าที่ใช้คำนวณทั้งรอบ</legend>
          <label className="block text-sm font-semibold">บาทต่อหน่วย
            <input className={input} type="text" inputMode="decimal" maxLength={7} value={current.unit}
              onChange={(event) => setDraft({ ...current, unit: event.target.value })} />
          </label>
          {draft && !validRate && <p className="text-xs text-red-800">ใส่ราคาตั้งแต่ 0.01 ถึง 1,000 บาทต่อหน่วย</p>}
          <p className="text-sm font-semibold">เลือกคนเล่น ({current.ids.length})</p>
          <div className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto">
            {players.map(({ id, name }) => <label key={id} className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg bg-green-50 px-2 text-sm">
              <input type="checkbox" checked={current.ids.includes(id)} onChange={(event) => togglePlayer(id, event.target.checked)} />
              <span className="min-w-0 break-words">{name}</span>
            </label>)}
          </div>
          <p className="text-xs text-gray-600">เปลี่ยนจำนวนคนแล้วจะใช้ตารางเริ่มต้นของจำนวนนั้น</p>
          {fixedDraft ? <p className="text-sm">อันดับ: {fixedDraft.map(signed).join(" / ")} (ตามจำนวนคนเล่น)</p> : <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {current.units.map((value, i) => <label key={i} className="min-w-0 text-sm font-semibold">
              อันดับ {i + 1}
              <input className={input} type="text" maxLength={4} value={value}
                onChange={(event) => setDraft({ ...current, units: current.units.map((v, j) => j === i ? event.target.value : v) })} />
            </label>)}
          </div>}
          <label className="block text-sm font-semibold">ตั้งเพดานของรอบ (บาท)
            <input className={input} type="text" inputMode="decimal" maxLength={9} value={current.cap}
              onChange={(event) => setDraft({ ...current, cap: event.target.value })} />
          </label>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={current.turbo} onChange={(event) => setDraft({ ...current, turbo: event.target.checked })} />
            เทอร์โบหลุม 9/18 ×2
          </label>
          {draft && validRate && !validDraft && <p className="text-xs text-red-800">เลือก 2–32 คน ตรวจเพดานและตั้งให้หน่วยรับรวมเท่ากับหน่วยจ่ายรวม</p>}
          {draft && <p className="text-xs text-green-900">ยอดด้านล่างยังใช้กติกาที่บันทึกไว้</p>}
          <button data-golf-button="primary" type="button" disabled={!draft || !validDraft || saving} onClick={save}
            className="min-h-10 rounded-xl px-3 py-2 text-sm font-semibold">บันทึกกติกาของรอบ</button>
        </fieldset>
      </details>}
      {notice && <p role="status" className="text-sm text-gray-700">{notice}</p>}
      {!validSaved ? <p className="text-sm text-amber-800">{readOnly ? "รายชื่อในรอบไม่ตรงกับกติกาที่บันทึกไว้" : "รายชื่อในรอบไม่ตรงกับกติกา ให้คนสร้างเลือกคนเล่นและบันทึกอีกครั้ง"}</p> : <>
        {fixedRound ? <>
          <p className="text-xs text-gray-600">เบอร์ดี้รับเพิ่ม 1 หน่วยต่อคนจากคนที่ไม่ได้เบอร์ดี้หรืออีเกิล · อีเกิลรับเพิ่มสูงสุดคนละ 2 หน่วย · เทอร์โบคูณทั้งยอดปกติและโบนัส</p>
          <p className="text-xs text-gray-600">เสมอทั้งก๊วนยกหลุม · คนทำแต้มพิเศษเท่ากันไม่จ่ายโบนัสให้กัน · เพดานคิดจากยอดจ่ายรวมของแต่ละคนก่อนหักยอดรับ</p>
        </> : <>
          <p className="text-xs text-gray-600">เบอร์ดี้ ×2 · อีเกิล ×3 · เสมอทุกคนยกหลุม</p>
          <p className="text-xs text-gray-600">หัวเสมอแบ่งยอดรับ ท้ายเสมอหารยอดจ่าย</p>
        </>}
        <p className="text-sm text-gray-700">นับยอดแล้ว {settled.length}/{holes.length} หลุม</p>
        {notes.map((note) => <p key={note} className="text-sm text-amber-800">{note}</p>)}
        {settled.length > 0 && <>
          <ul className="divide-y divide-green-100 rounded-xl bg-green-50 px-3">
            {savedPlayers.map(({ id, name }, i) => <li key={id} className="flex flex-wrap justify-between gap-x-3 py-2 text-sm">
              <span className="min-w-0 break-words">{name}</span>
              <span className={totals[i] < 0 ? "font-semibold text-red-800" : "font-semibold text-green-900"}>
                {signed(totals[i] / rules.unit_satang)} หน่วย · {signed(totals[i] / 100)} บาท
              </span>
            </li>)}
          </ul>
          <p className="text-xs font-semibold text-gray-700">ยอดสุทธิรับรวม {formatter.format(received / 100)} บาท · จ่ายรวม {formatter.format(paid / 100)} บาท</p>
          <RoundGameShareButton summary={share} />
        </>}
      </>}
    </section>
  );
}
