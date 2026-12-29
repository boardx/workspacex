"use client";
import { createContext, type ReactNode } from "react";

// A restricted page can offer the shell's organization switcher. The shell
// retains its normal checks for in-flight tasks, failures and session refresh.
export const OrganizationSwitchContext = createContext<{ name: string; menu: ReactNode } | null>(null);
