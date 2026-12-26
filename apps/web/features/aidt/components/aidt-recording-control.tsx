"use client";

import { Loader2, Mic, Square } from "lucide-react";
import { MicDevicePicker } from "@/components/chat/chat-composer-pickers";
import { useI18n } from "@/lib/i18n/provider";
import { useAudioInputDevices, type UseAudioInputDevicesResult } from "@/lib/use-audio-input-devices";

type Props = {
  name: string;
  label?: string;
  disabled: boolean;
  recording?: boolean;
  pending?: boolean;
  prefix: string;
  side?: "up" | "down";
} & ({ form: string; onClick?: never } | { onClick: () => void; form?: never });

/** Keep the original audio, consent and timer actions separate from Chat's draft-only dictation. */
export function AidtRecordingControl({ mic, name, label, disabled, recording, pending, prefix, side, onClick, form }: Props & { mic: UseAudioInputDevicesResult }) {
  const { t } = useI18n();
  const locked = Boolean(recording || pending);
  return <div className={`inline-flex h-8 items-stretch rounded-pill border transition-colors duration-fast ${recording
    ? "border-destructive bg-destructive text-destructive-foreground"
    : "border-border bg-panel-alt text-card-foreground"}`}>
    <button type={form ? "submit" : "button"} form={form} disabled={disabled} aria-label={name} title={name}
      aria-pressed={recording} onClick={onClick}
      className={`flex items-center gap-1 whitespace-nowrap px-2.5 text-13 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-disabled-foreground ${locked
        ? "rounded-pill" : "rounded-l-pill hover:bg-muted"}`}>
      {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : recording
        ? <Square aria-hidden className="size-3 fill-current" />
        : <Mic aria-hidden className="size-4" />}
      {label ?? (recording ? name : t("chatComposer.voiceInput"))}
    </button>
    <div hidden={locked} className={locked ? "hidden" : "flex items-stretch"}>
      <span aria-hidden className="my-1.5 w-px bg-border" />
      <MicDevicePicker devices={mic.devices} selectedDeviceId={mic.selectedDeviceId} onSelect={mic.select}
        disabled={disabled || locked} testIdPrefix={prefix} side={side} chevronOnly />
    </div>
  </div>;
}

/** Before the interview recorder can mount, the launcher can still select the shared input. */
export function AidtRecordingLauncher(props: Props) {
  const mic = useAudioInputDevices({ enabled: !props.disabled });
  return <AidtRecordingControl {...props} mic={mic} />;
}
