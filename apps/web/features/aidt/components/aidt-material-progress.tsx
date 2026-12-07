"use client";

import { useId, useState } from "react";
import { aidtGuideDisplayValue, type AidtGuideField, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import styles from "./aidt-workshop.module.css";

export function AidtMaterialProgress({ state, fields, showUpcoming = false }: { showUpcoming?: boolean; state: AidtGuideState; fields: readonly AidtGuideField[] }) {
  const [opened, setOpened] = useState<string | null>(null);
  const detailId = useId();
  const current = state.currentField?.id;
  const visible = fields.filter((field, index) => (showUpcoming && index < 3) || field.id === current || state.confirmed[field.id] || state.round?.missing.includes(field.id));
  const selected = visible.find(field => field.id === opened);
  if (!visible.length) return null;
  return <section aria-label="本步材料进度">
    <ul className={styles["problem-progress"]}>
      {visible.map(field => {
        const saved = Boolean(state.confirmed[field.id]);
        return <li key={field.id} data-complete={saved} aria-current={field.id === current ? "step" : undefined}>
          <button type="button" aria-expanded={opened === field.id} aria-controls={detailId}
            onClick={() => setOpened(opened === field.id ? null : field.id)}>
            {saved ? "✓" : "○"} {field.label}
          </button>
        </li>;
      })}
    </ul>
    <div id={detailId} aria-live="polite">{selected && <p className="whitespace-pre-wrap px-4 py-2">
      {state.confirmed[selected.id] ? aidtGuideDisplayValue(selected.id, state.confirmed[selected.id]!) : selected.prompt}
    </p>}</div>
  </section>;
}
