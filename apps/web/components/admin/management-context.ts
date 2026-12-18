import { createContext } from "react";

/** Standalone pages retain their embedded header outside the management frame. */
export const ManagementContext = createContext(false);
