"use client";

import * as React from "react";
import { UsersRound } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import { useEdition } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import {
  decideWorkspaceFriend, readWorkspaceColleagues, readWorkspaceFriends, requestWorkspaceFriend,
  type WorkspaceColleague, type WorkspaceFriend, type WorkspaceFriendDecision,
} from "@/lib/live-workspace-friends";

export function WorkspaceFriendsScreen() {
  const edition = useEdition();
  const session = useOptionalSession()?.session;
  const { t } = useI18n();
  if (edition === "local") return <p className="p-6 text-muted-foreground">{t("workspaceFriends.onlineRequired")}</p>;
  if (!session) return null;
  return <FriendsPanel key={`${session.currentOrgId}:${session.userId}`} sessionToken={session.sessionToken} />;
}

function FriendsPanel({ sessionToken }: { sessionToken: string }) {
  const { t } = useI18n();
  const [query, setQuery] = React.useState("");
  const [catalog, setCatalog] = React.useState<WorkspaceColleague[]>([]);
  const [directoryCursor, setDirectoryCursor] = React.useState<string>();
  const [nextDirectoryCursor, setNextDirectoryCursor] = React.useState<string | null>(null);
  const [friends, setFriends] = React.useState<WorkspaceFriend[] | null>(null);
  const [active, setActive] = React.useState<WorkspaceColleague | null>(null);
  const [searchError, setSearchError] = React.useState(false);
  const [friendsError, setFriendsError] = React.useState(false);
  const [revision, setRevision] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<"failed" | "stale" | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void readWorkspaceColleagues(sessionToken, query.trim(), directoryCursor, controller.signal).then((directory) => {
        if (controller.signal.aborted) return;
        setCatalog(directory.items);
        setNextDirectoryCursor(directory.nextCursor);
        setSearchError(false);
      }).catch(() => { if (!controller.signal.aborted) setSearchError(true); });
    }, query ? 180 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, directoryCursor, sessionToken, revision]);

  React.useEffect(() => {
    const controller = new AbortController();
    void readWorkspaceFriends(sessionToken, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setFriends(result);
      setFriendsError(false);
    }).catch(() => { if (!controller.signal.aborted) setFriendsError(true); });
    return () => controller.abort();
  }, [revision, sessionToken]);

  const selectedRelation = friends?.find((friend) => friend.peer.userId === active?.userId);
  const incoming = selectedRelation?.state === "pending" && selectedRelation.direction === "incoming";
  const outgoing = selectedRelation?.state === "pending" && selectedRelation.direction === "outgoing";

  async function changeFriendship(decision?: WorkspaceFriendDecision) {
    if (!active || !friends || busy || (decision && !selectedRelation)) return;
    setBusy(true);
    setFailure(null);
    try {
      const updated = decision && selectedRelation
        ? await decideWorkspaceFriend(sessionToken, selectedRelation, decision)
        : await requestWorkspaceFriend(sessionToken, active.userId);
      setFriends((previous) => [...(previous ?? []).filter((friend) => friend.relationId !== updated.relationId), updated]);
      setFriendsError(false);
    } catch (error) {
      const stale = error instanceof ApiError && error.reasonCode === "VERSION_CHANGED";
      setFailure(stale ? "stale" : "failed");
      if (stale) reload();
    } finally {
      setBusy(false);
    }
  }

  function select(peer: WorkspaceColleague) {
    setActive(peer);
    setFailure(null);
  }

  function reload() {
    setFriends(null);
    setFriendsError(false);
    setRevision((value) => value + 1);
  }
  const visibleFriends = (friends ?? []).filter((friend) => friend.state === "accepted" || friend.state === "pending");

  return (
    <div className="grid min-h-full grid-cols-1 md:grid-cols-[minmax(14rem,19rem)_1fr]">
      <aside className="min-w-0 border-b bg-panel px-3 py-4 md:border-b-0 md:border-r">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h1 className="text-base font-semibold">{t("navigation.workspace-messaging")}</h1>
          <Button size="sm" variant="ghost" disabled={busy} onClick={reload}>{t("workspaceFriends.refresh")}</Button>
        </div>
        <Input aria-label={t("workspaceFriends.search")} placeholder={t("workspaceFriends.search")} value={query} maxLength={160}
          onChange={(event) => { setQuery(event.target.value); setDirectoryCursor(undefined); }} />
        <h2 className="my-3 text-sm font-medium">{t("workspaceFriends.colleagues")}</h2>
        {searchError ? <p role="alert" className="text-sm text-destructive">{t("workspaceFriends.directoryFailed")}</p> : null}
        <ul className="space-y-1">
          {catalog.map((peer) => <li key={peer.userId}>
            <Button type="button" variant={peer.userId === active?.userId ? "secondary" : "ghost"}
              disabled={busy} className="w-full justify-start" data-testid={`workspace-colleague-${peer.userId}`} onClick={() => select(peer)}>
              <span className="truncate">{peer.displayName}</span>
            </Button>
          </li>)}
        </ul>
        {nextDirectoryCursor ? <Button size="sm" variant="ghost" onClick={() => setDirectoryCursor(nextDirectoryCursor)}>{t("workspaceFriends.moreColleagues")}</Button> : null}
        <h2 className="my-3 border-t pt-3 text-sm font-medium">{t("workspaceFriends.relations")}</h2>
        {friendsError ? <p role="alert" className="text-sm text-destructive">{t("workspaceFriends.relationsFailed")}</p> : null}
        <ul className="space-y-1">
          {visibleFriends.map((friend) => <li key={friend.relationId}>
            <Button type="button" variant={friend.peer.userId === active?.userId ? "secondary" : "ghost"}
              disabled={busy} className="w-full justify-between gap-2" data-testid={`workspace-friend-${friend.peer.userId}`} onClick={() => select(friend.peer)}>
              <span className="truncate">{friend.peer.displayName}</span>
              {friend.state === "pending" ? <span className="text-xs text-muted-foreground">
                {t(friend.direction === "incoming" ? "workspaceFriends.received" : "workspaceFriends.sentShort")}
              </span> : null}
            </Button>
          </li>)}
        </ul>
      </aside>
      <section className="min-w-0 px-5 py-6">
        {active ? <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
          <h2 className="break-words text-xl font-semibold">{active.displayName}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {!friends ? <Button disabled>{t(friendsError ? "workspaceFriends.actionUnavailable" : "workspaceFriends.loading")}</Button>
              : selectedRelation?.state === "accepted" ? <p className="text-sm text-muted-foreground" role="status">{t("workspaceFriends.accepted")}</p>
              : incoming ? <>
                <Button disabled={busy} onClick={() => void changeFriendship("accept")}>{t("workspaceFriends.accept")}</Button>
                <Button variant="ghost" disabled={busy} onClick={() => void changeFriendship("decline")}>{t("workspaceFriends.decline")}</Button>
              </> : outgoing ? <>
                <p className="text-sm text-muted-foreground" role="status">{t("workspaceFriends.sent")}</p>
                <Button variant="ghost" disabled={busy} onClick={() => void changeFriendship("withdraw")}>{t("workspaceFriends.withdraw")}</Button>
              </> : <Button disabled={busy} onClick={() => void changeFriendship()}>{t("workspaceFriends.add")}</Button>}
          </div>
        </div> : <p className="flex items-center gap-2 text-sm text-muted-foreground"><UsersRound className="size-5" aria-hidden />{t("workspaceFriends.choose")}</p>}
        {failure ? <p role="alert" className="mt-3 text-sm text-destructive">{t(failure === "stale" ? "workspaceFriends.stale" : "workspaceFriends.actionFailed")}</p> : null}
      </section>
    </div>
  );
}
