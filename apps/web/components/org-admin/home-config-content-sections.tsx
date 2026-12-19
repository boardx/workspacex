"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { QUICK_ACTION_CATALOG, QUICK_ACTION_ORDER } from "@/lib/home-config-catalog";
import type { HomeConfigFormState } from "./home-config-form-model";

type Props = { form: HomeConfigFormState; onChange: (next: HomeConfigFormState) => void };
const SECTION = "flex flex-col gap-3 rounded-lg border border-border bg-panel p-4";

/** 快捷入口：十个真实模块入口的开关，顺序固定为目录声明顺序。 */
export function QuickActionsSection({ form, onChange }: Props) {
  const { t } = useI18n();
  const count = QUICK_ACTION_ORDER.filter(key => form.quickActionEnabled[key]).length;
  const setAll = (enabled: boolean) => {
    const quickActionEnabled = { ...form.quickActionEnabled };
    for (const key of QUICK_ACTION_ORDER) quickActionEnabled[key] = enabled;
    onChange({ ...form, quickActionEnabled });
  };
  return (
    <section className={SECTION} data-testid="home-config-quick-actions">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-13 font-semibold text-card-foreground">{t("homeConfig.quickActions")}</h2>
        <span role="status" className="mr-auto text-12 tabular-nums text-muted-foreground">
          {t("homeConfig.selected", { count, max: QUICK_ACTION_ORDER.length })}
        </span>
        <Button type="button" size="sm" variant="outline" disabled={count === QUICK_ACTION_ORDER.length} onClick={() => setAll(true)}>
          {t("homeConfig.selectAll")}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={count === 0} onClick={() => setAll(false)}>
          {t("homeConfig.clearAll")}
        </Button>
      </div>
      <p className="text-11 text-muted-foreground">{t("homeConfig.quickActionsHelp")}</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {QUICK_ACTION_ORDER.map((key) => {
          const item = QUICK_ACTION_CATALOG[key];
          return <Checkbox
            key={key}
            label={navigationLabel(item.key, item.label, t)}
            description={t(`action.${key}.description`)}
            checked={form.quickActionEnabled[key]}
            onChange={(e) => onChange({ ...form, quickActionEnabled: { ...form.quickActionEnabled, [key]: e.target.checked } })}
            data-testid={`home-config-quick-action-${key}`}
          />;
        })}
      </div>
    </section>
  );
}

/** 整块内容开关。「提交反馈」不在此列：每个首页都有，不可关。 */
export function SectionsSection({ form, onChange }: Props) {
  const { t } = useI18n();
  return (
    <section className={SECTION} data-testid="home-config-sections">
      <h2 className="text-13 font-semibold text-card-foreground">{t("homeConfig.sections")}</h2>
      <Checkbox
        label={t("homeConfig.currentTasks")}
        description={t("homeConfig.currentTasksHelp")}
        checked={form.sections.currentTasks}
        onChange={(e) => onChange({ ...form, sections: { ...form.sections, currentTasks: e.target.checked } })}
        data-testid="home-config-section-tasks"
      />
      <Checkbox
        label={t("homeConfig.recentWork")}
        description={t("homeConfig.recentWorkHelp")}
        checked={form.sections.recentWork}
        onChange={(e) => onChange({ ...form, sections: { ...form.sections, recentWork: e.target.checked } })}
        data-testid="home-config-section-recent"
      />
      <p className="text-11 text-muted-foreground">{t("homeConfig.feedbackHelp")}</p>
    </section>
  );
}
