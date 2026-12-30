import { useState } from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { organizationLabel } from "@/lib/org-display";
import { Modal } from "./common";

export type InviteFailure = "access" | "network" | "login" | "invalid";

export function InvitationProblem({ problem, retry, close }: {
  problem: InviteFailure;
  retry: () => void;
  close: () => void;
}) {
  const session = useOptionalSession();
  const [failed, setFailed] = useState(false);
  const current = session?.session?.currentOrgId;
  const others = session?.organizations?.filter((org) => org.id !== current);
  const name = session?.identity?.org.name;
  const message = {
    access: "会议已结束，或当前组织的账号没有访问权限。请确认与发起人在同一组织。",
    network: "暂时无法连接会议服务，请检查网络后重试。",
    login: "登录已失效，请重新登录后打开这份邀请。",
    invalid: "邀请链接不完整，请向发起人索取新的会议链接或 9 位会议号。",
  }[problem];
  return (
    <Modal title="暂时无法加入会议" close={close}>
      <div className="mp-copy">
        <p role="alert">{message}</p>
        {problem === "access" && (
          <>
            {name && <p>当前组织 · {name}</p>}
            {others?.map((org) => (
              <button key={org.id} type="button" className="mp-secondary mt-2" disabled={!org.name} onClick={() => {
                // Switching remounts the agenda with the original invite URL.
                void session?.switchOrganization(org.id).catch(() => setFailed(true));
              }}>切换到「{organizationLabel(org)}」并重试</button>
            ))}
            {failed && <p role="alert">切换组织失败，请稍后重试。</p>}
          </>
        )}
      </div>
      <footer>
        <button type="button" className="mp-secondary" onClick={close}>关闭</button>
        {problem !== "invalid" && (
          <button type="button" className="mp-primary" onClick={() => {
            if (problem === "login" && session) {
              void session.retry().catch(() => { /* SessionProvider restores login with the current URL. */ });
            } else retry();
          }}>{problem === "login" ? "重新登录" : "重新加载邀请"}</button>
        )}
      </footer>
    </Modal>
  );
}
