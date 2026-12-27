"use client";
import { useEffect } from "react";
import { useSession } from "@/components/session/session-provider";
import { LOCAL_SESSION_HASH_KEY, parseLocalSessionHash } from "@/lib/local-session-handoff";
import { useGuestPreview } from "@/lib/edition";
import { sanitizeReturnTo } from "@/lib/return-to";

/**
 * 清理旧客户端拼在登录链接中的本地会话，只有隔离预览环境保留交接能力。
 */
export function LocalSessionHandoff({ next }: { next?: string }) {
  const session = useSession();
  const guestPreview = useGuestPreview();
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith(`#${LOCAL_SESSION_HASH_KEY}=`)) return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (!guestPreview) return;
    const login = parseLocalSessionHash(hash);
    if (!login) return;
    void session.startSession(login).then(() => {
      window.location.assign(sanitizeReturnTo(next));
    }).catch(() => undefined); // failure = fall through to the normal login form
  // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);
  return null;
}
