import { Suspense } from "react";
import { LobbyScreen } from "@/components/LobbyScreen";
import { StatusScreen } from "@/components/StatusScreen";
import { normalizeCode } from "@/lib/constants";

type Params = Promise<{ code: string }>;

export default function LobbyPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<StatusScreen kind="loading" />}>
      <Lobby params={params} />
    </Suspense>
  );
}

async function Lobby({ params }: { params: Params }) {
  const { code: rawCode } = await params;
  const code = normalizeCode(decodeURIComponent(rawCode));
  if (!code) return <StatusScreen kind="not_found" />;
  return <LobbyScreen key={code} code={code} />;
}
