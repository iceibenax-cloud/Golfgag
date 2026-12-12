
"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type GolfGroup = {
  id: string;
  group_no: number;
  group_name: string;
  invite_code: string;
  owner_id: string;
  created_at: string;
  member_count: number;
  my_role: string;
  total_rounds: number;
  last_play_date: string | null;
};

export default function GroupsPage() {
  const [groups, setGroups] = useState<GolfGroup[]>([]);
  const [groupName, setGroupName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [message, setMessage] = useState("");

  const [userId, setUserId] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<GolfGroup | null>(null);
  const [pin, setPin] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [leavingGroupId, setLeavingGroupId] = useState("");

  async function loadGroups() {
    setLoading(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      window.location.href = "/login";
      return;
    }

    setUserId(user.id);

    const { data, error } = await supabase
      .from("golf_group_members")
      .select(`
        group_id,
        role,
        golf_groups (
          id,
          group_no,
          group_name,
          invite_code,
          owner_id,
          created_at
        )
      `)
      .eq("user_id", user.id);

    if (error) {
      setMessage("โหลดกลุ่มไม่สำเร็จ: " + error.message);
      setGroups([]);
      setLoading(false);
      return;
    }

    const myGroups = (data || [])
      .map((item: any) => {
        const group = Array.isArray(item.golf_groups)
          ? item.golf_groups[0]
          : item.golf_groups;

        if (!group) return null;

        return {
          ...group,
          my_role: item.role || "member",
          member_count: 0,
          total_rounds: 0,
          last_play_date: null,
        };
      })
      .filter(Boolean) as GolfGroup[];

    if (myGroups.length === 0) {
      setGroups([]);
      setLoading(false);
      return;
    }

    const groupIds = myGroups.map((group) => group.id);

    // Load member counts and roles
    const { data: memberData, error: memberError } = await supabase
      .from("golf_group_members")
      .select("group_id, user_id, role")
      .in("group_id", groupIds);

    if (memberError) {
      setMessage("โหลดจำนวนสมาชิกไม่สำเร็จ: " + memberError.message);
    }

    // Load round summaries
    const { data: roundData, error: roundError } = await supabase
      .from("golf_rounds")
      .select("group_id, play_date")
      .in("group_id", groupIds);

    if (roundError) {
      setMessage("โหลดประวัติรอบกอล์ฟไม่สำเร็จ: " + roundError.message);
    }

    const enrichedGroups = myGroups.map((group) => {
      const members = (memberData || []).filter(
        (member: any) => member.group_id === group.id
      );

      const rounds = (roundData || []).filter(
        (round: any) => round.group_id === group.id
      );

      const dates = rounds
        .map((round: any) => round.play_date)
        .filter(Boolean)
        .sort()
        .reverse();

      return {
        ...group,
        member_count: members.length,
        total_rounds: rounds.length,
        last_play_date: dates[0] || null,
      };
    });

    setGroups(enrichedGroups);
    setLoading(false);
  }

  useEffect(() => {
    loadGroups();
  }, []);

  async function createGroup() {
    if (!groupName.trim()) {
      setMessage("กรุณากรอกชื่อกลุ่ม");
      return;
    }

    setCreating(true);
    setMessage("");

    const { error } = await supabase.rpc("create_golf_group", {
      p_group_name: groupName.trim(),
    });

    if (error) {
      setMessage("สร้างกลุ่มไม่สำเร็จ: " + error.message);
    } else {
      setMessage("สร้างกลุ่มเรียบร้อยแล้ว!");
      setGroupName("");
      await loadGroups();
    }

    setCreating(false);
  }

  async function joinGroup() {
    if (!/^[a-zA-Z0-9]{6}$/.test(inviteCode.trim())) {
      setMessage("กรุณากรอกรหัสเชิญ 6 ตัว");
      return;
    }

    setJoining(true);
    setMessage("");

    const { error } = await supabase.rpc("join_golf_group", {
      p_invite_code: inviteCode.trim().toUpperCase(),
    });

    if (error) {
      setMessage("เข้าร่วมกลุ่มไม่สำเร็จ: " + error.message);
    } else {
      setMessage("เข้าร่วมกลุ่มเรียบร้อยแล้ว!");
      setInviteCode("");
      await loadGroups();
    }

    setJoining(false);
  }

  async function copyInviteCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setMessage("คัดลอกรหัสเชิญ " + code + " แล้ว");
    } catch {
      setMessage("ไม่สามารถคัดลอกได้ กรุณาคัดลอกรหัสด้วยตนเอง");
    }
  }

  function shareLine(group: GolfGroup) {
    const text = `มาร่วมกลุ่มกอล์ฟ "${group.group_name}" กันครับ ⛳\nรหัสเชิญ: ${group.invite_code}\nเข้าร่วมได้ที่หน้า "เข้าร่วมกลุ่ม" ในแอป กอล์ฟๆ แก๊กๆ`;
    const url = `https://line.me/R/msg/text/?${encodeURIComponent(text)}`;
    window.open(url, "_blank");
  }

  function openDeleteDialog(group: GolfGroup) {
    setMessage("");
    setPin("");
    setSelectedGroup(group);
  }

  function closeDeleteDialog() {
    setSelectedGroup(null);
    setPin("");
    setMessage("");
  }

  async function deleteGroup() {
    if (!selectedGroup) return;

    if (!/^[0-9]{4}$/.test(pin)) {
      setMessage("กรุณากรอก PIN ให้ครบ 4 หลัก");
      return;
    }

    setDeleting(true);
    setMessage("");

    const { error } = await supabase.rpc("delete_golf_group", {
      p_group_id: selectedGroup.id,
      p_pin: pin,
    });

    if (error) {
      setMessage("ลบกลุ่มไม่สำเร็จ: " + error.message);
      setDeleting(false);
      return;
    }

    setSelectedGroup(null);
    setPin("");
    setMessage("ลบกลุ่มเรียบร้อยแล้ว");

    await loadGroups();
    setDeleting(false);
  }

  async function leaveGroup(group: GolfGroup) {
    if (group.owner_id === userId) {
      setMessage("เจ้าของกลุ่มไม่สามารถออกจากกลุ่มได้");
      return;
    }

    const confirmed = window.confirm(
      `ต้องการออกจากกลุ่ม "${group.group_name}" ใช่หรือไม่?`
    );

    if (!confirmed) return;

    setLeavingGroupId(group.id);
    setMessage("");

    const { error } = await supabase
      .from("golf_group_members")
      .delete()
      .eq("group_id", group.id)
      .eq("user_id", userId);

    if (error) {
      setMessage("ออกจากกลุ่มไม่สำเร็จ: " + error.message);
    } else {
      setMessage("ออกจากกลุ่มเรียบร้อยแล้ว");
      await loadGroups();
    }

    setLeavingGroupId("");
  }

  function pressNumber(value: string) {
    setMessage("");

    if (value === "clear") {
      setPin("");
      return;
    }

    if (value === "delete") {
      setPin((current) => current.slice(0, -1));
      return;
    }

    setPin((current) =>
      current.length < 4 ? current + value : current
    );
  }

  function roleLabel(role: string) {
    switch (role?.toLowerCase()) {
      case "owner":
        return "👑 เจ้าของกลุ่ม";
      case "admin":
        return "🛡️ ผู้ดูแล";
      default:
        return "⛳ สมาชิก";
    }
  }

  function formatDate(date: string | null) {
    if (!date) return "ยังไม่มีประวัติการเล่น";

    return new Date(date + "T00:00:00").toLocaleDateString("th-TH", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  return (
    <main className="min-h-screen bg-[#f5f7ef] px-4 py-6 text-[#24452f]">
      <div className="mx-auto max-w-2xl space-y-5">

        <button data-golf-button="secondary"
          onClick={() => (window.location.href = "/")}
          className="inline-flex items-center gap-2 rounded-full bg-[#e2eddf] px-4 py-2 text-sm font-semibold text-[#2f7048]"
        >
          <span className="text-lg">←</span>
          กลับหน้าหลัก
        </button>

        <section className="rounded-3xl bg-[#2f7048] p-6 text-white">
          <div className="text-3xl">⛳</div>
          <h1 className="mt-3 text-2xl font-bold">
            กลุ่มกอล์ฟของฉัน
          </h1>
          <p className="mt-1 text-sm text-green-100">
            กอล์ฟๆ แก๊กๆ — ตีกอล์ฟให้สนุก จดคะแนนให้แก๊ก!
          </p>
        </section>

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-lg font-bold">สร้างกลุ่มใหม่</h2>

          <input
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            placeholder="ชื่อกลุ่ม เช่น กอล์ฟๆ แก๊กๆ"
            maxLength={50}
            className="mb-3 w-full rounded-xl border border-gray-200 px-4 py-3"
          />

          <button data-golf-button="primary"
            onClick={createGroup}
            disabled={creating}
            className="w-full rounded-xl bg-[#2f7048] py-3 font-semibold text-white disabled:opacity-50"
          >
            {creating ? "กำลังสร้าง..." : "สร้างกลุ่ม"}
          </button>
        </section>

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-lg font-bold">เข้าร่วมกลุ่ม</h2>

          <input
            value={inviteCode}
            onChange={(e) =>
              setInviteCode(e.target.value.toUpperCase().slice(0, 6))
            }
            placeholder="กรอกรหัสเชิญ 6 ตัว"
            maxLength={6}
            className="mb-3 w-full rounded-xl border border-gray-200 px-4 py-3 uppercase tracking-widest"
          />

          <button data-golf-button="secondary"
            onClick={joinGroup}
            disabled={joining}
            className="w-full rounded-xl bg-[#e6efe4] py-3 font-semibold text-[#24452f] disabled:opacity-50"
          >
            {joining ? "กำลังเข้าร่วม..." : "เข้าร่วมกลุ่ม"}
          </button>
        </section>

        <section className="rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-lg font-bold">
            กลุ่มที่ฉันเป็นสมาชิก
          </h2>

          {loading ? (
            <p className="text-sm text-gray-500">
              กำลังโหลดข้อมูล...
            </p>
          ) : groups.length === 0 ? (
            <p className="text-sm text-gray-500">
              ยังไม่มีกลุ่ม เริ่มจากสร้างกลุ่มหรือเข้าร่วมด้วยรหัสเชิญ
            </p>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <div
                  key={group.id}
                  className="rounded-2xl bg-[#f5f7ef] p-4"
                >
                  <button data-golf-button="card-content"
                    type="button"
                    onClick={() => {
                      window.location.href = `/group/${group.id}`;
                    }}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between">
                      <p className="font-bold">{group.group_name}</p>
                      <span className="text-lg">›</span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#e2eddf] px-3 py-1 text-xs font-semibold text-[#2f7048]">
                        {roleLabel(group.my_role)}
                      </span>

                      <span className="rounded-full bg-white px-3 py-1 text-xs text-gray-600">
                        👥 {group.member_count}/80 คน
                      </span>
                    </div>

                    <p className="mt-3 text-xs text-gray-500">
                      GROUP NO.
                    </p>

                    <p className="font-bold tracking-widest">
                      {String(group.group_no).padStart(6, "0")}
                    </p>

                    <p className="mt-3 text-sm text-gray-600">
                      รหัสเชิญ
                    </p>

                    <p className="text-xl font-bold tracking-widest">
                      {group.invite_code}
                    </p>

                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-white p-3">
                        <p className="text-xs text-gray-500">
                          รอบกอล์ฟทั้งหมด
                        </p>
                        <p className="mt-1 text-lg font-bold">
                          {group.total_rounds} รอบ
                        </p>
                      </div>

                      <div className="rounded-xl bg-white p-3">
                        <p className="text-xs text-gray-500">
                          เล่นล่าสุด
                        </p>
                        <p className="mt-1 text-sm font-bold">
                          {formatDate(group.last_play_date)}
                        </p>
                      </div>
                    </div>

                    <p className="mt-3 text-xs text-[#2f7048]">
                      แตะเพื่อดูรายละเอียดกลุ่ม →
                    </p>
                  </button>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button data-golf-button="secondary"
                      type="button"
                      onClick={() => copyInviteCode(group.invite_code)}
                      className="rounded-xl border border-[#cbdcc6] bg-white py-3 text-sm font-semibold text-[#2f7048] transition active:scale-95 active:bg-[#2f7048] active:text-white"
                    >
                      📋 คัดลอกรหัส
                    </button>

                    <button data-golf-button="secondary"
                      type="button"
                      onClick={() => shareLine(group)}
                      className="rounded-xl bg-[#06c755] py-3 text-sm font-semibold text-white"
                    >
                      แชร์ทาง LINE
                    </button>
                  </div>

                  {group.owner_id === userId ? (
                    <button data-golf-button="danger-soft"
                      type="button"
                      onClick={() => openDeleteDialog(group)}
                      className="mt-3 w-full rounded-xl border border-red-200 bg-white py-3 text-sm font-semibold text-red-600"
                    >
                      🗑 ลบกลุ่มนี้
                    </button>
                  ) : (
                    <button data-golf-button="danger-soft"
                      type="button"
                      disabled={leavingGroupId === group.id}
                      onClick={() => leaveGroup(group)}
                      className="mt-3 w-full rounded-xl border border-gray-200 bg-white py-3 text-sm font-semibold text-gray-500 disabled:opacity-50"
                    >
                      {leavingGroupId === group.id
                        ? "กำลังออกจากกลุ่ม..."
                        : "ออกจากกลุ่ม"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {message && !selectedGroup && (
          <p className="rounded-xl bg-white p-4 text-center text-sm">
            {message}
          </p>
        )}

        {selectedGroup && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 px-4 py-6">
            <div className="my-auto w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">

              <div className="mb-3 text-center text-4xl">⚠️</div>

              <h2 className="text-center text-xl font-bold">
                ยืนยันการลบกลุ่ม
              </h2>

              <p className="mt-2 text-center text-sm text-gray-500">
                คุณกำลังจะลบกลุ่ม
              </p>

              <p className="mt-1 text-center text-lg font-bold">
                {selectedGroup.group_name}
              </p>

              <div className="mt-4 rounded-2xl bg-red-50 p-3 text-sm text-red-700">
                <p className="font-bold">
                  ข้อมูลที่จะถูกลบถาวร
                </p>

                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>รอบกอล์ฟทั้งหมด</li>
                  <li>รายชื่อผู้เล่นและคะแนน</li>
                  <li>สถิติที่คำนวณจากรอบเหล่านี้อาจได้รับผลกระทบ</li>
                </ul>

                <p className="mt-2 font-bold">
                  ไม่สามารถกู้คืนได้
                </p>
              </div>

              <p className="mt-5 text-center text-sm font-semibold">
                กรอก PIN 4 หลักจากหน้า Profile
              </p>

              <div className="my-4 flex justify-center gap-4">
                {[0, 1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className={`h-4 w-4 rounded-full border-2 ${
                      pin.length > n
                        ? "border-[#2f7048] bg-[#2f7048]"
                        : "border-gray-300 bg-white"
                    }`}
                  />
                ))}
              </div>

              <div className="mx-auto grid max-w-xs grid-cols-3 gap-2">
                {[
                  "1", "2", "3",
                  "4", "5", "6",
                  "7", "8", "9",
                  "clear", "0", "delete",
                ].map((key) => (
                  <button data-golf-button="keypad"
                    key={key}
                    type="button"
                    disabled={deleting}
                    onClick={() => pressNumber(key)}
                    className={`h-14 rounded-2xl text-xl font-bold transition active:scale-95 disabled:opacity-50 ${
                      key === "clear" || key === "delete"
                        ? "bg-gray-100 text-gray-600"
                        : "bg-[#edf4e9] text-[#24452f] hover:bg-[#dcebd6]"
                    }`}
                  >
                    {key === "clear"
                      ? "ล้าง"
                      : key === "delete"
                      ? "⌫"
                      : key}
                  </button>
                ))}
              </div>

              {message && (
                <p className="mt-3 rounded-xl bg-red-50 p-3 text-center text-sm text-red-600">
                  {message}
                </p>
              )}

              <div className="mt-5 flex gap-3">
                <button data-golf-button="secondary"
                  type="button"
                  disabled={deleting}
                  onClick={closeDeleteDialog}
                  className="flex-1 rounded-xl bg-gray-100 py-3 font-semibold text-gray-700"
                >
                  ยกเลิก
                </button>

                <button data-golf-button="danger"
                  type="button"
                  disabled={deleting || pin.length !== 4}
                  onClick={deleteGroup}
                  className="flex-1 rounded-xl bg-red-600 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:bg-gray-300"
                >
                  {deleting ? "กำลังตรวจสอบ..." : "ยืนยันลบ"}
                </button>
              </div>

            </div>
          </div>
        )}

      </div>
    </main>
  );
}
