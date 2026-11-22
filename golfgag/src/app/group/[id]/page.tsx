
import GroupDetailClient from "./GroupDetailClient";

export const instant = false;

export default async function GroupDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return <GroupDetailClient groupId={id} />;
}
