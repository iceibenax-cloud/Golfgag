import TournamentForm from "../../TournamentForm";
import { Suspense } from "react";

async function EditContent({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TournamentForm tournamentId={id} />;
}

export default function EditTournamentPage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p>กำลังโหลด...</p>}>
      <EditContent params={params} />
    </Suspense>
  );
}
