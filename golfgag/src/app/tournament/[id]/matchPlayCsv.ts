export function csvCell(value: string | number) {
  let text = String(value).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu," ");
  if (typeof value === "string" && /^[\s\u200b-\u200f\uFEFF]*[=+\x2d@＝＋－＠]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"','""') + '"';
}
