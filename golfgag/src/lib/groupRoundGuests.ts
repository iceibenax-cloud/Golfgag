import { sharedPlayerName } from "./sharedPlayerName";

export const MAX_GUESTS = 20;
export const MAX_GUEST_NAME = 40;

export function validateGuestName(raw: string, existing: readonly string[]): string {
  const name = raw.trim();
  if (!name || Array.from(name).length > MAX_GUEST_NAME || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new Error("กรุณากรอกชื่อเล่น Guest 1–40 ตัวอักษร");
  }
  if (existing.length >= MAX_GUESTS) throw new Error("เพิ่ม Guest ได้สูงสุด 20 คนต่อรอบ");
  if (existing.some((value) => value.trim().toLowerCase() === name.toLowerCase())) {
    throw new Error("มีชื่อ Guest นี้แล้ว");
  }
  return name;
}

export function groupRoundPlayerName(player: {
  user_id?: string | null;
  guest_name?: string | null;
  nickname?: string | null;
  full_name?: string | null;
}): string {
  return player.user_id == null && player.guest_name
    ? `${player.guest_name} (Guest)`
    : sharedPlayerName(player.nickname, player.full_name);
}
