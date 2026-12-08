"use client";

import type { HostSendInput } from "@/lib/chat/host-run-context";
import { createContext } from "react";

export const AidtStepAgentContext = createContext<string | null | undefined>(undefined);
export const AidtMaterialPreflight = createContext<{ restrictions: { current: number }; current: ((input: HostSendInput) => Promise<number | "handled">) | null } | null>(null);
export const AidtNativeTurnContext = createContext(0);
export type AidtMaterialTurn = { id: string; runId: string; threadId: string; text: string; hasImage?: boolean; hasDocument?: boolean; consume: () => boolean };
/** Only the locally initiated, accepted native Chat turn may invoke an interview action. */
export const AidtMaterialTurnContext = createContext<AidtMaterialTurn | null>(null);

export const PrototypeRevisionContext = createContext<{ current: ((note: string) => Promise<void>) | null } | null>(null);

export const GuideLabelledAnswerContext = createContext<{ current: ((text: string) => Promise<boolean>) | null } | null>(null);
