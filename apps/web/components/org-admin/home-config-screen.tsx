"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Eye, Home, Pencil } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { AdminNav } from "@/components/admin/admin-nav";
import { useSession } from "@/components/session/session-provider";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { StateShell } from "@/components/state/state-shell";
import { HomeView } from "@/components/home/home-screen";
import { cn } from "@/lib/utils";
import { describeHomeConfigFailure } from "@/lib/home-config-failure";
import { getHomeConfig, updateHomeConfig, type HomeConfig } from "@/lib/live-home-config";
import { HomeThemeSection } from "./home-config-theme-section";
import { BannerSection, BasicFieldsSection } from "./home-config-appearance-section";
import { QuickActionsSection, SectionsSection } from "./home-config-content-sections";
import { RecommendedAgentsSection, RecommendedSkillsSection } from "./home-config-recommend-sections";
import { formToPreviewConfig, isFormDirty, toFormState, toUpdateInput, validateForm, type HomeConfigFormState } from "./home-config-form-model";

/**
 * `/org-admin/home-config` —— 组织首页配置（ad-hoc feature，Refs #4634 / #4698）。
 *
 * 与 `/org-admin/profile` 同一个授权面（组织 admin），归在同一组左栏（见
 * `lib/mock/admin.ts` 的 `home-config` 项）。这里配的就是 `/home` 读的那份 `HomeConfig`
 * ——同一份事实，一处写、一处读，不在任何一边编第二份默认文案；横幅预览直接复用首页的
 * `HomeBanner`，预览即所见。表单模型与校验在 `home-config-form-model.ts`（纯函数，可单测）。
 *
 * 推荐的数字人/Skill 选中时把展示信息快照进配置（见契约头注），首页读取不反查那两个目录。
 */
export function HomeConfigScreen() {
  const { session, identity } = useSession();
  const scope = useAuthenticatedSessionScope();
  const { t } = useI18n();
  if (identity?.orgRole !== "admin") {
    return (
      <HomeConfigShell>
        <div role="alert" data-testid="denied" className="flex flex-col items-center gap-2 rounded-lg border border-border bg-muted py-10 text-center">
          <p className="text-13 font-medium">{t("homeConfig.deniedTitle")}</p>
          <p className="text-12 text-muted-foreground">{t("homeConfig.denied")}</p>
        </div>
      </HomeConfigShell>
    );
  }
  if (!session) return null;
  return (
    <ConfigEditor
      key={JSON.stringify([scope, session.currentOrgId, session.userId])}
      orgId={session.currentOrgId}
      displayName={identity.displayName}
    />
  );
}

function ConfigEditor({ orgId, displayName }: { orgId: string; displayName: string | null }) {
  const { t, locale } = useI18n();
  const [config, setConfig] = React.useState<HomeConfig | null>(null);
  const [form, setForm] = React.useState<HomeConfigFormState | null>(null);
  const [failure, setFailure] = React.useState<{ error: unknown } | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const [saveState, setSaveState] = React.useState<"idle" | "saving" | "saved">("idle");
  const [assetBusy, setAssetBusy] = React.useState(false);
  const [validationAttempt, setValidationAttempt] = React.useState(0);
  const [tab, setTab] = React.useState("edit");
  const formRef = React.useRef<HTMLFormElement>(null);
  const dirty = config !== null && form !== null && isFormDirty(toFormState(config), form);
  const saving = saveState === "saving";
  const failureMessage = failure ? describeHomeConfigFailure(failure.error, locale) : null;

  React.useEffect(() => {
    let current = true;
    void getHomeConfig(orgId).then((result) => {
      if (!current) return;
      setForm(toFormState(result));
      setConfig(result);
    }).catch((error: unknown) => { if (current) setFailure({ error }); });
    return () => { current = false; };
  }, [orgId, attempt]);

  React.useEffect(() => {
    if (!validationAttempt) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [validationAttempt]);

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(next: HomeConfigFormState) {
    setSaveState("idle");
    setFailure(null);
    setForm(next);
  }

  async function save() {
    if (!form || saving || assetBusy || !dirty) return;
    if (Object.keys(validateForm(form, locale)).length) {
      setTab("edit");
      setValidationAttempt((value) => value + 1);
      return;
    }
    setFailure(null);
    setSaveState("saving");
    try {
      const saved = await updateHomeConfig(orgId, toUpdateInput(form));
      setConfig(saved);
      setForm(toFormState(saved));
      setValidationAttempt(0);
      setSaveState("saved");
    } catch (error) {
      // A failed write must never replace this draft with the last server snapshot.
      setFailure({ error });
      setSaveState("idle");
    }
  }

  if (!form) {
    return (
      <HomeConfigShell>
        <StateShell
          state={failure ? "dep-failed" : "loading"}
          skeletonRows={5}
          depFailure={{
            what: failureMessage ?? t("homeConfig.unavailable"),
            retry: () => { setFailure(null); setAttempt((value) => value + 1); },
          }}
        >
          {null}
        </StateShell>
      </HomeConfigShell>
    );
  }

  const violations = validateForm(form, locale);
  const previewing = tab === "preview";
  const feedback = failureMessage ? { ok: false, text: failureMessage }
    : saveState === "saved" ? { ok: true, text: t("state.saved") } : null;

  return (
    <HomeConfigShell wide={previewing}>
      <Tabs value={tab} onValueChange={setTab} className="min-w-0">
        <TabsList aria-label={t("homeConfig.views")} className="flex flex-wrap gap-1" data-testid="home-config-tabs">
          {([["edit", t("homeConfig.appearance"), Pencil], ["content", t("homeConfig.content"), Home], ["layout", t("homeConfig.layout"), Home], ["preview", t("homeConfig.preview"), Eye]] as const).map(([key, label, Icon]) => (
            <TabsTrigger key={key} value={key} onClick={() => setTab(key)} data-testid={`home-config-tab-${key}`} className="gap-1.5 px-3 py-2">
              <Icon aria-hidden className="h-3.5 w-3.5" />{label}
            </TabsTrigger>
          ))}
        </TabsList>
        <form
          hidden={previewing}
          aria-busy={saving}
          ref={formRef}
          onSubmit={(event) => { event.preventDefault(); void save(); }}
          data-testid="home-config-form"
        >
          <fieldset className="min-w-0" disabled={saving}>
            <TabsContent forceMount value="edit" hidden={tab !== "edit"} className={cn("flex-col gap-6", tab === "edit" ? "flex" : "hidden")}>
              <HomeThemeSection orgId={orgId} form={form} onChange={change} assetBusy={assetBusy} onBusyChange={setAssetBusy} />
              <BasicFieldsSection form={form} onChange={change} errors={validationAttempt ? violations : {}} />
              <BannerSection orgId={orgId} form={form} onChange={change} assetBusy={assetBusy} onBusyChange={setAssetBusy} />
            </TabsContent>
            <TabsContent forceMount value="layout" hidden={tab !== "layout"} className={cn("flex-col gap-6", tab === "layout" ? "flex" : "hidden")}>
              <QuickActionsSection form={form} onChange={change} />
              <SectionsSection form={form} onChange={change} />
            </TabsContent>
            <TabsContent forceMount value="content" hidden={tab !== "content"} className={cn("flex-col gap-6", tab === "content" ? "flex" : "hidden")}>
              <RecommendedAgentsSection form={form} onChange={change} />
              <RecommendedSkillsSection orgId={orgId} form={form} onChange={change} />
            </TabsContent>
          </fieldset>
          <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-2 border-t border-border bg-panel py-4">
            <Button type="submit" variant="primary" disabled={!dirty || saving || assetBusy} data-testid="home-config-save">
              {saving ? t("common.saving") : failure ? t("state.retry") : t("common.save")}
            </Button>
            <Button type="button" variant="outline" onClick={() => setTab("preview")} data-testid="home-config-open-preview">
              <Eye aria-hidden className="h-3.5 w-3.5" />{t("homeConfig.preview")}
            </Button>
            {feedback && (
              <span role={feedback.ok ? "status" : "alert"} data-testid={feedback.ok ? "saved" : "home-config-save-error"} className={feedback.ok ? "text-12 text-success" : "text-12 text-destructive"}>{feedback.text}</span>
            )}
            {dirty && !saving && <span className="text-11 text-muted-foreground">{t("homeConfig.unsaved")}</span>}
          </div>
        </form>
        <TabsContent value="preview">
          <HomePreviewPane
            form={form} orgId={orgId} displayName={displayName} dirty={dirty}
            invalid={Object.keys(violations).length > 0}
            saving={saving} assetBusy={assetBusy} status={feedback}
            onBack={() => setTab("edit")} onSave={() => void save()}
          />
        </TabsContent>
      </Tabs>
    </HomeConfigShell>
  );
}

/**
 * 「预览首页」：把表单里**当前**（含未保存）的配置喂给首页同一个 `HomeView`，所见即所得。
 * 预览区是 `inert` 的——里面的链接/按钮不可点、不可聚焦，避免在预览里点走丢了编辑内容，
 * 也不会真的触发「点 Skill 新建对话」。个人数据（继续你的工作/当前任务）取自当前管理员自己的账号。
 */
export function HomePreviewPane({
  form, orgId, displayName, dirty, invalid, saving, assetBusy, status, onBack, onSave,
}: {
  form: HomeConfigFormState;
  orgId: string;
  displayName: string | null;
  dirty: boolean;
  invalid: boolean;
  saving: boolean;
  assetBusy?: boolean;
  status: { ok: boolean; text: string } | null;
  onBack: () => void;
  onSave: () => void;
}) {
  const { t } = useI18n();
  const config = React.useMemo(() => formToPreviewConfig(form, orgId), [form, orgId]);
  return (
    <div className="flex flex-col gap-3" data-testid="home-config-preview">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-11 text-muted-foreground">
        <span className="min-w-0 flex-1">
          {dirty ? t("homeConfig.previewDirty") : t("homeConfig.previewSaved")}
          {" "}{t("homeConfig.previewPersonal")}
          {invalid ? <span className="ml-1 text-destructive" data-testid="home-config-preview-invalid">{t("homeConfig.previewInvalid")}</span> : null}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={onBack} data-testid="home-config-preview-back">{t("homeConfig.back")}</Button>
        {status !== null ? (
          <span role={status.ok ? "status" : "alert"} className={status.ok ? "text-success" : "text-destructive"} data-testid="home-config-preview-status">{status.text}</span>
        ) : null}
        <Button type="button" size="sm" variant="primary" disabled={!dirty || invalid || saving || assetBusy} onClick={onSave} data-testid="home-config-preview-save">{saving ? t("common.saving") : assetBusy ? t("homeConfig.processing") : t("common.save")}</Button>
      </div>
      <div
        ref={(el) => { el?.setAttribute("inert", ""); }}
        aria-label={t("homeConfig.previewLabel")}
        className="overflow-hidden rounded-lg border border-border bg-background"
        data-testid="home-config-preview-frame"
      >
        <HomeView config={config} orgId={orgId} displayName={displayName} />
      </div>
    </div>
  );
}

function HomeConfigShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const { t } = useI18n();
  return (
    <AppShell previewRole={null} left={<AdminNav active="home-config" />}>
      <div className={cn("mx-auto flex min-w-0 flex-col gap-6 p-3 sm:p-6", wide ? "max-w-6xl" : "max-w-2xl")} data-testid="home-config-screen">
        <div className="flex items-center gap-2">
          <Home aria-hidden className="h-5 w-5 text-muted-foreground" />
          <h1 className="text-24 font-semibold tracking-tight">{t("adminNavigation.item.home-config")}</h1>
        </div>
        <p className="text-12 text-muted-foreground">{t("homeConfig.help")}</p>
        {children}
      </div>
    </AppShell>
  );
}
