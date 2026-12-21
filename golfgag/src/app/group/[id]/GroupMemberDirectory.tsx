"use client";

import { useRef, useState } from "react";

export type GroupMember = {
  id: string;
  user_id: string;
  member_id: string;
  member_name: string;
  nickname?: string | null;
  full_name?: string | null;
  role: "owner" | "member";
  joined_at: string | null;
};

const PAGE_SIZE = 10;
const MEMBER_LIMIT = 80;
const dateFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function joinedDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}

function clean(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase("th-TH");
}

export default function GroupMemberDirectory({
  members,
  isOwner,
  loadFailed,
  deletingId,
  message,
  onOpen,
  onRemove,
}: {
  members: GroupMember[];
  isOwner: boolean;
  loadFailed: boolean;
  deletingId: string | null;
  message: string;
  onOpen: () => void;
  onRemove: (member: GroupMember) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);

  const tokens = clean(query).split(/\s+/).filter(Boolean);
  const matches = tokens.length
    ? members.filter((member) => {
        const fields = clean([member.nickname, member.full_name, member.member_name, member.member_id].join(" "));
        return tokens.every((token) => fields.includes(token));
      })
    : members;
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const offset = currentPage * PAGE_SIZE;
  const visible = matches.slice(offset, offset + PAGE_SIZE);

  function moveTo(nextPage: number) {
    setPage(nextPage);
    setDetailId(null);
    if (scroll.current) scroll.current.scrollTop = 0;
  }

  function showDirectory() {
    onOpen();
    setQuery("");
    moveTo(0);
    dialog.current?.showModal();
  }

  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">สมาชิกในกลุ่ม</h2>
        {!loadFailed && (
          <span className="rounded-full bg-[#e6efe4] px-3 py-1.5 text-sm font-bold">
            {members.length}/{MEMBER_LIMIT} คน
          </span>
        )}
      </div>
      {loadFailed ? (
        <p className="mt-3 text-sm text-red-700">โหลดรายชื่อสมาชิกไม่สำเร็จ ลองรีเฟรชหน้าอีกครั้ง</p>
      ) : (
        <button
          data-golf-button="secondary"
          type="button"
          aria-haspopup="dialog"
          aria-controls="group-member-directory"
          onClick={showDirectory}
          className="mt-3 w-full px-4 text-sm"
        >
          ดูสมาชิก →
        </button>
      )}

      <dialog
        id="group-member-directory"
        ref={dialog}
        aria-labelledby="group-member-directory-title"
        className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%_-_1.5rem)] max-w-lg overflow-hidden rounded-3xl border border-green-100 bg-white p-0 text-[#24452f] shadow-xl backdrop:bg-black/45"
      >
          <div className="flex max-h-[calc(100dvh-1.5rem)] min-h-0 flex-col">
            <div className="shrink-0 border-b border-green-100 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <h3 id="group-member-directory-title" className="text-lg font-bold">สมาชิกในกลุ่ม</h3>
                <button type="button" data-golf-button="secondary" onClick={() => dialog.current?.close()} className="px-3 text-sm">
                  ปิด
                </button>
              </div>
              <label className="sr-only" htmlFor="search-group-members">ค้นหาสมาชิก</label>
              <input
                id="search-group-members"
                type="search"
                value={query}
                maxLength={100}
                autoComplete="off"
                onChange={(event) => { setQuery(event.target.value); moveTo(0); }}
                placeholder="ชื่อเล่น ชื่อจริง หรือ Member ID"
                className="mt-2 w-full rounded-xl border border-green-200 px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-green-700"
              />
              <p className="mt-2 text-xs text-gray-600" aria-live="polite">
                {tokens.length ? "พบ " : "สมาชิกทั้งหมด "}{matches.length} คน
              </p>
            </div>

            <div ref={scroll} className="min-h-0 overflow-y-auto overscroll-contain px-4 py-2">
              {visible.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-600">{tokens.length ? "ไม่พบสมาชิกที่ตรงกับคำค้น" : "ยังไม่มีสมาชิกในกลุ่ม"}</p>
              ) : (
                <ul className="divide-y divide-green-100">
                  {visible.map((member) => {
                    const full = (member.full_name || member.member_name || "").trim();
                    const display = member.nickname?.trim() || full || "ไม่ระบุชื่อ";
                    const expanded = detailId === member.id;
                    const date = expanded ? joinedDate(member.joined_at) : null;
                    const details = `group-member-details-${member.id}`;
                    return (
                      <li key={member.id} className="py-0.5">
                        <button
                          type="button"
                          data-golf-button="card-content"
                          aria-expanded={expanded}
                          aria-controls={details}
                          onClick={() => setDetailId(expanded ? null : member.id)}
                          className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-[#f5f7ef]"
                        >
                          <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#e6efe4] text-sm font-bold">
                            {Array.from(display)[0]}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold">{display}</span>
                            {full && full !== display && <span className="block truncate text-xs text-gray-600">{full}</span>}
                          </span>
                          {member.role === "owner" && <span className="shrink-0 rounded-full bg-[#28633f] px-2 py-1 text-xs font-bold text-white">เจ้าของก๊วน</span>}
                          <span aria-hidden="true" className="shrink-0 text-xs">{expanded ? "▲" : "▼"}</span>
                        </button>
                        <div id={details} hidden={!expanded} className="mx-1 my-1 rounded-xl bg-[#f5f7ef] px-3 py-2">
                          {expanded && <>
                            {full && <p className="break-words text-sm font-semibold">{full}</p>}
                            <p className="text-xs text-gray-600">Member ID: {member.member_id}</p>
                            {date && <p className="text-xs text-gray-600">เข้าร่วม {date}</p>}
                            {isOwner && member.role !== "owner" && (
                              <button data-golf-button="danger-soft" type="button" onClick={() => onRemove(member)} disabled={deletingId !== null} className="mt-2 px-3 text-xs">
                                {deletingId === member.id ? "กำลังเอาออก..." : "เอาออกจากก๊วน"}
                              </button>
                            )}
                          </>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {(pageCount > 1 || message) && (
              <div className="shrink-0 border-t border-green-100 bg-white px-4 py-2">
                {message && <p role="status" className="pb-2 text-sm">{message}</p>}
                {pageCount > 1 && (
                  <div aria-label="หน้ารายชื่อสมาชิก" className="flex items-center justify-between gap-1">
                    <button data-golf-button="secondary" type="button" aria-label="หน้าก่อนหน้า" disabled={currentPage === 0} onClick={() => moveTo(currentPage - 1)} className="px-2 text-sm">‹ ก่อนหน้า</button>
                    <span className="whitespace-nowrap text-xs" aria-live="polite">หน้า {currentPage + 1}/{pageCount}</span>
                    <button data-golf-button="secondary" type="button" aria-label="หน้าถัดไป" disabled={currentPage + 1 >= pageCount} onClick={() => moveTo(currentPage + 1)} className="px-2 text-sm">ถัดไป ›</button>
                  </div>
                )}
              </div>
            )}
          </div>
      </dialog>
    </section>
  );
}
