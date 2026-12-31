export type ShortcutGroup = { id: string; group_name: string };
export type RoundListRow = {
  id: string; round_name: string; course_name: string; play_date: string;
  created_at: string; closed_at: string | null; group_id?: string | null;
};
export type RoundShortcut = RoundListRow & { scope: "casual" | "group"; groupName?: string; path: string };

export function bangkokToday(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en",{
    timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit",
  }).formatToParts(date);
  const value = (type:string) => parts.find(p=>p.type===type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
export function groupStartPath(groupId: string) {
  return `/group/${encodeURIComponent(groupId)}?start=group`;
}
export function collectRoundShortcuts(casual: RoundListRow[], group: RoundListRow[], groups: ShortcutGroup[], today: string): RoundShortcut[] {
  const names = new Map(groups.map(g=>[g.id,g.group_name]));
  const rows: RoundShortcut[] = [
    ...casual.filter(r=>!r.closed_at && r.play_date<=today).map(r=>({...r,scope:"casual" as const,path:`/start-round/${encodeURIComponent(r.id)}`})),
    ...group.filter(r=>!r.closed_at && r.play_date<=today && r.group_id && names.has(r.group_id)).map(r=>({...r,scope:"group" as const,groupName:names.get(r.group_id!),path:`/group/${encodeURIComponent(r.group_id!)}/round/${encodeURIComponent(r.id)}`})),
  ];
  const unique = [...new Map(rows.map(r=>[r.path,r])).values()];
  return unique.sort((a,b)=>b.play_date.localeCompare(a.play_date) || (Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0) || a.path.localeCompare(b.path)).slice(0,6);
}
