import Image from "next/image";
import { WorkspaceXWordmark } from "@/components/shell/workspacex-logo";
import styles from "./aidt-output-canvas.module.css";

export function AidtSheetBrand() {
  return <span className={styles.brand} data-aidt-sheet-wordmark>
    <Image unoptimized src="/aidt/design-thinking-school.png" width={760} height={250} alt="中国传媒大学设计思维学院" />
    <span aria-hidden="true">×</span>
    <WorkspaceXWordmark />
  </span>;
}
