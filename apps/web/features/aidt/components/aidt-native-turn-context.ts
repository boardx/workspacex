"use client";

import { createContext } from "react";

export const AidtStepAgentContext = createContext<string | null | undefined>(undefined);
export const AidtNativeTurnContext = createContext(0);
export type AidtMaterialTurn = { id: string; text: string; consume: () => boolean };
/** Only the locally initiated, accepted native Chat turn may invoke an interview action. */
export const AidtMaterialTurnContext = createContext<AidtMaterialTurn | null>(null);
