import * as React from "react";
import { isMeetingGuestUser } from "@repo/contracts/workspace-messaging";
import { initials } from "./common";
import { Hand, Mic, MicOff, Video, VideoOff, MonitorUp, Pin, PinOff } from "lucide-react";
import type { HuddleParticipant } from "@/lib/workspace-messaging/meeting-api";
import type { MeetingCall } from "@/lib/workspace-messaging/meeting-call";

export function Participants({
  people,
  selfId,
  hostId,
  invite,
  pin,
  togglePin,
  moderate,
  legacyScreenIds,
}: {
  people: HuddleParticipant[];
  selfId: string;
  hostId: string;
  invite: () => void;
  pin?: string;
  togglePin?: (id: string) => void;
  moderate?: MeetingCall["moderate"];
  legacyScreenIds?: ReadonlySet<string>;
}) {
  const [query, search] = React.useState("");
  const [filter, setFilter] = React.useState("全部");
  const [sending, setSending] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const controls = selfId === hostId && moderate;
  const others = people.filter((p) => p.userId !== selfId);
  const stop = async (device: "mic" | "camera", targets: HuddleParticipant[]) => {
    if (!controls || sending) return;
    setSending(true);
    setFailed(false);
    try {
      await controls(device, targets);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };
  const raised = people.filter((p) => p.handRaised);
  const members = [...raised, ...people.filter((p) => !p.handRaised)].filter((p) => {
    if (!p.displayName.toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (filter === "已举手") return p.handRaised;
    if (filter === "已开麦") return !p.muted;
    if (filter === "共享中") return p.screenSharing;
    return true;
  });
  const filtered = !!query || filter !== "全部";
  return (
    <div className="mt-members">
      <h3>
        参会成员 · {filtered ? members.length + " / " : ""}
        {people.length} 人
      </h3>
      <section className="mt-filter">
        <input
          type="search"
          aria-label="搜索参会人"
          placeholder="搜索参会人"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="按参会状态筛选" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {["全部", "已举手", "已开麦", "共享中"].map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      </section>
      {controls && others.length > 0 && (
        <section className="mt-host-actions" aria-label="主持人控制" aria-busy={sending}>
          <button type="button" disabled={sending || !others.some((p) => !p.muted)}
            data-testid="host-mute-all" onClick={() => void stop("mic", others)}>
            <MicOff size={15} />全体静音
          </button>
          <button type="button" disabled={sending || !others.some((p) => p.cameraOn)}
            data-testid="host-camera-all" onClick={() => void stop("camera", others)}>
            <VideoOff size={15} />关闭全体视频
          </button>
          <small>仅对其他成员生效，成员可自行重新开启。</small>
          {failed && <small role="alert">操作未完成，请确认成员状态并重试。</small>}
        </section>
      )}
      {filtered && (
        <button
          className="mt-clear"
          onClick={() => {
            setFilter("全部");
            search("");
          }}
        >
          {members.length === 0 && "没有匹配成员 · "}清除筛选
        </button>
      )}
      <p role="status" className="mt-raised">
        {raised.length > 0 &&
          "已举手 " + raised.length + " 人 · " + raised.map((p) => p.displayName).join("、")}
      </p>
      {members.map((p) => {
        const name = p.displayName + (p.userId === selfId ? "（我）" : "");
        const host = p.userId === hostId;
        const guest = isMeetingGuestUser(p.userId);
        const paused = p.cameraOn && legacyScreenIds?.has(p.userId);
        const status = [
          name,
          host && "主持人",
          guest && "访客",
          p.handRaised && "已举手",
          p.record && "已同意转录",
          p.muted ? "已静音" : "麦克风已开",
          paused ? "旧版客户端共享时暂停摄像头" : p.cameraOn ? "摄像头已开" : "摄像头已关",
          p.screenSharing && "正在共享屏幕",
        ]
          .filter(Boolean)
          .join("，");
        return (
          <div key={p.userId} role="group" aria-label={status} title={status}>
            <span className="mt-person">
              <span className="mt-initial" aria-hidden>
                {initials(p.displayName)}
              </span>
              <b>{name}</b>
            </span>
            {p.screenSharing && <MonitorUp aria-label="共享中" />}
            {paused && <small>镜头暂停</small>}
            {host && <small>主持人</small>}
            {guest && <small>访客</small>}
            {p.handRaised && <Hand aria-hidden />}
            {p.record && <small>已授权转录</small>}
            {controls && !host ? (
              <>
                <button type="button" className="mt-device-stop" data-testid={"host-mute-" + p.userId}
                  disabled={sending || p.muted} title={p.muted ? "已静音" : "静音"}
                  aria-label={p.muted ? name + "已静音" : "静音 " + name}
                  onClick={() => void stop("mic", [p])}>
                  {p.muted ? <MicOff size={16} /> : <Mic size={16} />}
                </button>
                <button type="button" className="mt-device-stop" data-testid={"host-camera-" + p.userId}
                  disabled={sending || !p.cameraOn} title={!p.cameraOn ? "摄像头已关闭" :
                    p.screenSharing ? "关闭摄像头并保留屏幕共享" : "关闭摄像头"}
                  aria-label={p.cameraOn ? "关闭 " + name + " 的摄像头" : name + "的摄像头已关闭"}
                  onClick={() => void stop("camera", [p])}>
                  {p.cameraOn && !paused ? <Video size={16} /> : <VideoOff size={16} />}
                </button>
              </>
            ) : (
              <>
                {p.muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}
                {p.cameraOn && !paused ? <Video aria-hidden /> : <VideoOff aria-hidden />}
              </>
            )}
            {togglePin && (
              <button
                className="mt-member-pin"
                aria-pressed={pin === p.userId}
                aria-label={(pin === p.userId ? "取消固定成员 " : "固定成员 ") + name}
                title={pin === p.userId ? "取消固定" : "在主画面固定该成员"}
                onClick={() => togglePin(p.userId)}
              >
                {pin === p.userId ? <PinOff size={15} /> : <Pin size={15} />}
              </button>
            )}
          </div>
        );
      })}
      <button className="mp-primary" onClick={invite}>
        邀请参会
      </button>
    </div>
  );
}
