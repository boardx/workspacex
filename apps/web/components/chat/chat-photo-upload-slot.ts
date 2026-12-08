"use client";

import { createContext } from "react";

/** An embedded workspace may place a photo picker alongside its activity instructions. */
export const ChatPhotoUploadSlot = createContext<HTMLElement | null>(null);
