import { Suspense } from "react";
import TournamentDetail from "./TournamentDetail";

type Props = { params: Promise<{ id: string }> };

async function DetailContent({ params }: Props) {
  const { id } = await params;
  return <TournamentDetail key={id} id={id} />;
}

export default function TournamentDetailPage({ params }: Props) {
  return (
    <Suspense fallback={<p className="p-5 text-green-800">กำลังโหลดการแข่งขัน...</p>}>
      <DetailContent params={params} />
    </Suspense>
  );
}
