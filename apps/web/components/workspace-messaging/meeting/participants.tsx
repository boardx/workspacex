import * as React from "react";
import { initials } from "./common";
import { Hand, Mic, MicOff, Video, VideoOff, MonitorUp, Pin, PinOff } from "lucide-react";
import type { HuddleParticipant } from "@/lib/workspace-messaging/meeting-api";

export function Participants({
  people,
  selfId,
  hostId,
  invite,
  pin,
  togglePin,
}: {
  people: HuddleParticipant[];
  selfId: string;
  hostId: string;
  invite: () => void;
  pin?: string;
  togglePin?: (id: string) => void;
}) {
  const [query, search] = React.useState("");
  const [filter, setFilter] = React.useState("全部");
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
        const status = [
          name,
          host && "主持人",
          p.handRaised && "已举手",
          p.record && "已同意转录",
          p.muted ? "已静音" : "麦克风已开",
          p.cameraOn ? (p.screenSharing ? "摄像头已暂停" : "摄像头已开") : "摄像头已关",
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
            {host && <small>主持人</small>}
            {p.handRaised && <Hand aria-hidden />}
            {p.record && <small>已授权转录</small>}
            {p.muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}
            {p.cameraOn && !p.screenSharing ? <Video aria-hidden /> : <VideoOff aria-hidden />}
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
        邀请会话成员
      </button>
    </div>
  );
}
