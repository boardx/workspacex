"use client";
import Image from "next/image";
import { WorkspaceXWordmark } from "@/components/shell/workspacex-logo";
import { useI18n } from "@/lib/i18n/provider";
import styles from "./aidt-output-canvas.module.css";

export function AidtSheetBrand() {
  const { t } = useI18n();
  return <span className={styles.brand} data-aidt-sheet-wordmark>
    <Image unoptimized src="/aidt/design-thinking-school.png" width={760} height={250} alt={t("aidtHost.brandAlt")} />
    <span aria-hidden="true">×</span>
    <WorkspaceXWordmark />
  </span>;
}
