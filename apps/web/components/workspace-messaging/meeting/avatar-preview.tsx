"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AVATAR_PERSONA_PRESETS } from "@/lib/workspace-messaging/avatar-3d-catalog";
import { AvatarMotion } from "@/lib/workspace-messaging/avatarx/motion";
import type { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { Modal } from "./common";
import { AvatarTile, useFaceCapture } from "./avatar-tile";

type Props = { preset: string } & (
  { name: string; camera: MeetingCamera; mic: boolean } |
  { select: (id: string) => void; disabled: boolean }
);

export default function AvatarPreview(props: Props) {
  const [motion] = React.useState(() => new AvatarMotion("preview", props.preset));
  React.useEffect(() => motion.setPreset(props.preset), [props.preset, motion]);
  const index = AVATAR_PERSONA_PRESETS.findIndex((p) => p.id === props.preset);
  const count = AVATAR_PERSONA_PRESETS.length;
  const status = useFaceCapture(motion, "camera" in props ? props.camera : undefined);
  const chooser = React.useRef<HTMLDivElement>(null);
  const change = (id: string) => {
    if (!("select" in props)) return;
    props.select(id);
    const preview = chooser.current?.closest(".mp-lobby-body, .ax-change")?.querySelector(".mp-preview");
    preview?.scrollIntoView?.({ block: "nearest" });
  };
  if ("select" in props) return (
    <div className="ax-chooser" ref={chooser}>
      <span aria-hidden="true">数字人形象</span>
      <button type="button" aria-label="上一个形象" disabled={props.disabled}
        onClick={() => change(AVATAR_PERSONA_PRESETS[(index + count - 1) % count]!.id)}><ChevronLeft size={18} /></button>
      <select aria-label="数字人形象" value={props.preset} onChange={(event) => change(event.target.value)} disabled={props.disabled}>
        {AVATAR_PERSONA_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.zh}</option>)}
      </select>
      <button type="button" aria-label="下一个形象" disabled={props.disabled}
        onClick={() => change(AVATAR_PERSONA_PRESETS[(index + 1) % count]!.id)}><ChevronRight size={18} /></button>
    </div>
  );
  return (
    <>
      <AvatarTile motion={motion} id="preview" name={props.name} preview />
      <span className="ax-capture" role="status">{status || (props.mic ? "入会后语音驱动" : "静音预览")}</span>
    </>
  );
}

export function ChangeAvatar({ motion, name, close }: {
  motion: AvatarMotion; name: string; close: () => void;
}) {
  const [preset, select] = React.useState(motion.preset);
  const [preview] = React.useState(() => new AvatarMotion("local-preview", preset));
  React.useEffect(() => preview.setPreset(preset), [preview, preset]);
  return (
    <Modal title="更换数字人形象" close={close}>
      <div className="mp-copy ax-change">
        <div className="mp-preview">
          <AvatarTile motion={preview} id="local-preview" name={name} preview />
        </div>
        <AvatarPreview preset={preset} select={select} disabled={false} />
        <p>仅你可见预览。确认后，会中成员将看到新形象。</p>
      </div>
      <footer>
        <button className="mp-secondary" onClick={close}>取消</button>
        <button className="mp-primary" disabled={motion.preset === preset} onClick={() => {
          motion.setPreset(preset);
          close();
        }}>应用形象</button>
      </footer>
    </Modal>
  );
}
