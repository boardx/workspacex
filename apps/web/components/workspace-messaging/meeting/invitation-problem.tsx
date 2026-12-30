import { useOptionalSession } from "@/components/session/session-provider";
import { Modal } from "./common";

export type InviteFailure = "access" | "network" | "login" | "invalid";

export function InvitationProblem({ problem, retry, close }: {
  problem: InviteFailure;
  retry: () => void;
  close: () => void;
}) {
  const session = useOptionalSession();
  const message = {
    access: "会议已结束或邀请已失效，请向发起人确认最新的会议号或链接。",
    network: "暂时无法连接会议服务，请检查网络后重试。",
    login: "登录已失效，请重新登录后打开这份邀请。",
    invalid: "邀请链接不完整，请向发起人索取新的会议链接或 9 位会议号。",
  }[problem];
  return (
    <Modal title="暂时无法加入会议" close={close}>
      <div className="mp-copy">
        <p role="alert">{message}</p>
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
