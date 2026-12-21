"use client";

import { LobbyView } from "@/components/LobbyView";
import { ProfileForm } from "@/components/ProfileForm";
import { StatusScreen } from "@/components/StatusScreen";
import { useLobby } from "@/lib/useLobby";

export function LobbyScreen({ code }: { code: string }) {
  const lobby = useLobby(code);
  const { phase, actions } = lobby;

  if (phase === "loading") return <StatusScreen kind="loading" />;
  if (phase === "left")
    return <StatusScreen kind="left" onRetry={() => window.location.reload()} retryLabel="Rejoin this lobby" />;
  if (phase === "locked")
    return <StatusScreen kind="locked" onRetry={() => window.location.reload()} retryLabel="Check again" />;
  if (phase === "not_found" || phase === "kicked")
    return <StatusScreen kind={phase} />;
  if (phase === "error")
    return <StatusScreen kind="error" detail={lobby.error} onRetry={() => window.location.reload()} />;

  if (phase === "setup" || phase === "joining") {
    if (lobby.othersFull) return <StatusScreen kind="full" />;
    return (
      <ProfileForm
        code={code}
        players={lobby.players}
        isHost={lobby.isHost}
        conflict={lobby.conflict}
        busy={phase === "joining"}
        onSubmit={actions.join}
      />
    );
  }

  return <LobbyView code={code} lobby={lobby} />;
}
