/** Display only structured nickname and first name. Never parse or fall back to a stored legal full name. */
export function sharedPlayerName(nickname?: string | null, firstName?: string | null, fallback="ไม่ระบุชื่อ"): string {
  const nick=nickname?.trim()||"";
  const first=firstName?.trim()||"";
  if (!nick) return first||fallback;
  if (!first || nick.toLocaleLowerCase()===first.toLocaleLowerCase()) return nick;
  return `${nick} (${first})`;
}
