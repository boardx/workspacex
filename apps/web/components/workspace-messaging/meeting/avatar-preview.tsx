"use client";

import * as React from "react";
import { AVATAR_PERSONA_PRESETS } from "@/lib/workspace-messaging/avatar-3d-catalog";
import { AvatarMotion } from "@/lib/workspace-messaging/avatarx/motion";
import type { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { AvatarTile, useFaceCapture } from "./avatar-tile";

type Props = { preset: string } & (
  { name: string; camera: MeetingCamera } |
  { select: (id: string) => void; disabled: boolean }
);

export default function AvatarPreview(props: Props) {
  const motion = React.useMemo(() => new AvatarMotion("preview", props.preset), [props.preset]);
  const status = useFaceCapture(motion, "camera" in props ? props.camera : undefined);
  if ("select" in props) return (
    <label className="ax-chooser">
      数字人形象
      <select value={props.preset} onChange={(event) => props.select(event.target.value)} disabled={props.disabled}>
        {AVATAR_PERSONA_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.zh}</option>)}
      </select>
    </label>
  );
  return (
    <>
      <AvatarTile motion={motion} id="preview" name={props.name} preview />
      {status && <span className="ax-capture" role="status">{status}</span>}
    </>
  );
}
