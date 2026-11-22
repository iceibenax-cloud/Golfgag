import ScorecardClient from "./ScorecardClient";

export const instant = false;

export default async function ScorecardPage({
  params,
}: {
  params: Promise<{
    id: string;
    roundId: string;
  }>;
}) {
  const { id, roundId } = await params;

  return <ScorecardClient groupId={id} roundId={roundId} />;
}