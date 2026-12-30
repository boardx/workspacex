"use client";

import { useEffect, useState } from "react";
import { applyLayout, blueprints, defaults, type Layout, type Mode } from "./mission";

type Preferences = {
  key: string;
  mode: Mode;
  layouts: Record<Mode, Layout>;
  persistent: boolean;
  saveFailed?: boolean;
};

function initial(key: string): Preferences {
  return { key, mode: "team", layouts: { ...defaults }, persistent: false };
}

// Accept only a complete set of supported switches and an existing preset.
function isLayout(input: unknown): input is Layout {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const record = input as Record<string, unknown>;
  const keys = Object.keys(defaults.team);
  const preset = record.preset;
  return (
    typeof preset === "number" &&
    Number.isInteger(preset) &&
    preset >= 0 &&
    preset < blueprints.length &&
    Object.keys(record).length === keys.length &&
    keys.every((k) => Object.hasOwn(record, k) && (k === "preset" || typeof record[k] === "boolean"))
  );
}

function readLayout(key: string, mode: Mode): Layout {
  const raw = window.localStorage.getItem(key + ":" + mode);
  if (raw !== null) {
    try {
      const value: unknown = JSON.parse(raw);
      if (isLayout(value)) return value;
    } catch {
      // A broken entry must not discard the other view or overwrite it with defaults.
    }
  }
  return defaults[mode];
}

function load(key: string): Preferences {
  try {
    const mode = window.localStorage.getItem(key + ":mode");
    return {
      key,
      mode: mode === "personal" ? mode : "team",
      layouts: { team: readLayout(key, "team"), personal: readLayout(key, "personal") },
      persistent: true,
    };
  } catch {
    return initial(key);
  }
}

export function useLiveLayout(orgId: string, userId: string) {
  const key = "wsx.home.layout.v1:" + JSON.stringify([orgId, userId]);
  const identified = Boolean(orgId.trim() && userId.trim());
  const [saved, setSaved] = useState(() => initial(key));
  // Use SSR-safe defaults until this identity's own preferences have loaded.
  // Never render the previous account's settings, even for one frame.
  const current = saved.key === key ? saved : initial(key);
  useEffect(() => {
    setSaved(identified ? load(key) : initial(key));
  }, [identified, key]);

  function commit(mode: Mode, plans: Partial<Record<Mode, Layout>> = {}) {
    if (mode !== "team" && mode !== "personal") return;
    // applyLayout preserves the reference for each untouched view. Selecting a tab
    // must not overwrite that view's stored settings with a stale copy or defaults.
    const changed = (["team", "personal"] as const).filter(
      (view) => plans[view] !== undefined && plans[view] !== current.layouts[view],
    );
    if (changed.some((view) => !isLayout(plans[view]))) return;
    let persistent = current.persistent;
    if (persistent) {
      try {
        for (const view of changed) window.localStorage.setItem(key + ":" + view, JSON.stringify(plans[view]));
        window.localStorage.setItem(key + ":mode", mode);
      } catch {
        persistent = false;
      }
    }
    setSaved((prev) => {
      const base = prev.key === key ? prev : initial(key);
      return {
        key,
        mode,
        layouts: changed.reduce((layouts, view) => applyLayout(layouts, view, plans[view]!), base.layouts),
        persistent: persistent && base.persistent,
        saveFailed: !persistent,
      };
    });
  }

  return {
    mode: current.mode,
    layouts: current.layouts,
    config: current.layouts[current.mode],
    switchMode: (mode: Mode) => commit(mode),
    apply: (mode: Mode, next: Layout) => commit(mode, { [mode]: next }),
    applyViews: (mode: Mode, plans: Record<Mode, Layout>) => commit(mode, plans),
    persistent: current.persistent,
    saveFailed: current.saveFailed,
  };
}
