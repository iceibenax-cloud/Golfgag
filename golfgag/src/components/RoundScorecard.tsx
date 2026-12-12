import { Fragment } from "react";

type Hole = { number: number; par: number };
type Player = { id: string; name: string };
type Summary = { completed: number; totalStrokes: number; difference: number };

type Props = {
  course: string;
  date: string;
  holes: Hole[];
  players: Player[];
  scores: Record<string, string>;
  getPlayerSummary: (playerId: string) => Summary;
  getScoreStyle: (strokes: number, par: number) => string;
  getDifferenceText: (difference: number) => string;
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
};

export function RoundScorecard({
  course, date, holes, players, scores, getPlayerSummary, getScoreStyle, getDifferenceText, copied, onCopy, onClose,
}: Props) {
  const segments = Array.from({ length: Math.ceil(holes.length / 9) }, (_, index) => ({
    holes: holes.slice(index * 9, index * 9 + 9),
    label: holes.length <= 9 ? "TOT" : index === 0 ? "OUT" : index === 1 ? "IN" : `N${(index + 1) * 9}`,
  }));
  const fullPar = holes.reduce((sum, hole) => sum + hole.par, 0);

  return (
    <section className="min-w-0 rounded-3xl border border-green-200 bg-white p-2.5 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2 px-1">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
          <h2 className="text-lg font-bold text-green-900">📋 Scorecard</h2>
          <p className="break-words text-xs text-gray-600">{course} · <span className="whitespace-nowrap">{date}</span></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button data-golf-button="primary" type="button" onClick={onCopy} className="min-h-11 rounded-lg bg-green-700 px-3 text-xs font-bold text-white hover:bg-green-800">
            {copied ? "✓ ก๊อปแล้ว!" : "📋 ก๊อปสรุปส่งแชท"}
          </button>
          <button data-golf-button="secondary" type="button" onClick={onClose} className="min-h-11 rounded-lg bg-gray-100 px-3 text-xs font-semibold text-gray-700">ปิด ✕</button>
        </div>
      </div>

      <div className="space-y-3">
        {segments.map((segment, index) => {
          const segmentPar = segment.holes.reduce((sum, hole) => sum + hole.par, 0);
          const showTotal = segments.length > 1 && index === segments.length - 1;
          const mobileSpan = 1 + segment.holes.length;
          return (
            <div key={segment.label} className="min-w-0 overflow-hidden rounded-xl border border-gray-200">
              <table aria-label={`สกอร์การ์ด ${segment.label}`} className="w-full table-fixed border-collapse text-center text-[11px] tabular-nums sm:table-auto sm:text-xs">
                <thead>
                  <tr className="bg-green-800 text-white">
                    <th scope="col" className="w-[21%] px-1 py-2 text-left sm:w-auto sm:px-2">HOLE</th>
                    {segment.holes.map((hole) => <th scope="col" key={hole.number} className="py-2 sm:px-1">{hole.number}</th>)}
                    <th scope="col" className="hidden bg-green-900 px-2 py-2 sm:table-cell">{segment.label}</th>
                    {showTotal && <th scope="col" className="hidden bg-green-950 px-2 py-2 sm:table-cell">TOT</th>}
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-sky-50 font-semibold text-sky-900">
                    <th scope="row" className="px-1 py-1.5 text-left sm:px-2">PAR</th>
                    {segment.holes.map((hole) => <td key={hole.number} className="py-1.5">{hole.par}</td>)}
                    <td className="hidden bg-sky-100 px-2 py-1.5 sm:table-cell">{segmentPar}</td>
                    {showTotal && <td className="hidden bg-sky-200 px-2 py-1.5 sm:table-cell">{fullPar}</td>}
                  </tr>
                  <tr className="bg-sky-50 text-sky-900 sm:hidden">
                    <td colSpan={mobileSpan} className="px-2 pb-1.5 text-right text-[10px]">{segment.label} พาร์ {segmentPar}{showTotal && ` · TOT พาร์ ${fullPar}`}</td>
                  </tr>
                  {players.map(({ id, name }) => {
                    const values = segment.holes.map((hole) => scores[`${id}-${hole.number}`] ?? "");
                    const subtotal = values.some(Boolean) ? values.reduce((sum, value) => sum + Number(value), 0) : "–";
                    const summary = getPlayerSummary(id);
                    const total = summary.completed > 0 ? summary.totalStrokes : "–";
                    const difference = summary.completed > 0 ? `(${getDifferenceText(summary.difference)})` : "";
                    return (
                      <Fragment key={id}>
                        <tr className="border-t border-gray-100 bg-white">
                          <th scope="row" className="px-1 py-1.5 text-left font-bold text-gray-800 [overflow-wrap:anywhere] sm:px-2">{name}</th>
                          {segment.holes.map((hole, i) => {
                            const value = values[i];
                            return (
                              <td key={hole.number} className="py-1.5 sm:px-0.5">
                                <span className={`inline-flex min-h-5 w-[90%] max-w-6 items-center justify-center rounded border border-transparent text-[10px] font-bold sm:h-6 sm:w-6 sm:text-xs ${value === "" ? "text-gray-500" : getScoreStyle(Number(value), hole.par)}`}>
                                  {value === "" ? "–" : Number(value)}
                                </span>
                              </td>
                            );
                          })}
                          <td className="hidden bg-gray-50 px-2 py-1.5 font-bold text-gray-800 sm:table-cell">{subtotal}</td>
                          {showTotal && (
                            <td className="hidden bg-green-50 px-2 py-1.5 font-bold text-green-900 sm:table-cell">
                              {total} <span className="block text-[10px]">{difference}</span>
                            </td>
                          )}
                        </tr>
                        <tr className="bg-green-50 sm:hidden">
                          <td colSpan={mobileSpan} className="px-2 py-1 text-right text-[11px] font-bold text-green-900">
                            <span>{segment.label}: {subtotal}</span>
                            {showTotal && <span className="ml-3">TOT: {total} {difference}</span>}
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </section>
  );
}
