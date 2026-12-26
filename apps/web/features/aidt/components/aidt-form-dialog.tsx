"use client";

import type { ComponentProps, ReactNode } from "react";
import { FolderOpen, Layers } from "lucide-react";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import styles from "./aidt-group-form.module.css";

type Props = Pick<ComponentProps<typeof DialogContent>, "children" | "hideClose" | "onCloseAutoFocus"> & {
  title: string;
  description: string;
  group?: boolean;
  narrow?: boolean;
};

export function AidtFormDialogContent({ title, description, group, narrow, children, ...props }: Props) {
  const Icon = group ? Layers : FolderOpen;
  return <DialogContent {...props}
    className={`${styles.dialog} max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden rounded-2xl p-0 ${narrow ? "max-w-[512px]" : "max-w-[832px]"}`}>
    <header className={styles.heading}>
      <Icon size={42} className={styles.mark} aria-hidden />
      <div className="min-w-0">
        <DialogTitle className="text-20">{title}</DialogTitle>
        <DialogDescription className={group ? "truncate" : "line-clamp-2 break-words"} title={description}>{description}</DialogDescription>
      </div>
    </header>
    {children}
  </DialogContent>;
}

export function AidtProjectFields({ children, cover }: { children: ReactNode; cover: ReactNode }) {
  const { locale } = useI18n();
  return <div className={styles["project-content"]}>
    <div className={styles["project-info"]}>{children}</div>
    <div className={styles.artwork}>
      <h3 className={styles.legend}>{locale === "en" ? "Project cover" : "项目封面"}</h3>
      {cover}
    </div>
  </div>;
}
