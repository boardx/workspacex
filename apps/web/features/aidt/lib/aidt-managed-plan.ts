import { buttonVariants } from "@/components/ui/button";

const endpoint = "/v1/runtime/aidt/plan";
type Decision = "once" | "deny";
type Plan = { id: string; steps: string[]; constraints: string[] };

function isPlan(value: unknown): value is Plan {
  const plan = value as Partial<Plan> | null;
  const text = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  return text(plan?.id) && Array.isArray(plan?.steps) && plan.steps.length > 0 &&
    plan.steps.every(text) && Array.isArray(plan.constraints) && plan.constraints.every(text);
}

function presentPlan(plan: Plan, decide: (decision: Decision) => Promise<boolean>) {
  const en = document.documentElement.lang.startsWith("en");
  const dialog = document.createElement("dialog");
  dialog.className = "m-auto w-full max-w-lg rounded-container border border-border bg-card p-5 text-14 text-card-foreground shadow-lg backdrop:bg-inverse/40";
  const title = document.createElement("h2");
  title.className = "text-16 font-semibold";
  title.textContent = en ? "Review the AIDT cloud plan" : "确认 AIDT 云端执行计划";
  dialog.setAttribute("aria-label", title.textContent);
  const content = document.createElement("div");
  content.className = "my-4 max-h-[55vh] space-y-3 overflow-y-auto break-words";
  content.tabIndex = 0;
  for (const items of [plan.steps, plan.constraints]) {
    const steps = items === plan.steps;
    if (!items.length) continue;
    const heading = document.createElement("h3");
    heading.className = "font-medium";
    heading.textContent = steps ? (en ? "Steps" : "执行步骤") : (en ? "Constraints" : "约束条件");
    const list = document.createElement(steps ? "ol" : "ul");
    list.className = steps ? "list-decimal space-y-2 pl-6" : "list-disc space-y-2 pl-6";
    for (const item of items) {
      const li = document.createElement("li");
      li.className = "whitespace-pre-wrap";
      li.textContent = item;
      list.append(li);
    }
    content.append(heading, list);
  }
  const error = document.createElement("p");
  error.className = "text-13 text-destructive";
  error.setAttribute("role", "alert");
  const actions = document.createElement("div");
  actions.className = "mt-4 flex justify-end gap-2";
  const deny = document.createElement("button");
  const once = document.createElement("button");
  deny.type = once.type = "button";
  deny.className = buttonVariants({ variant: "outline" });
  once.className = buttonVariants({ variant: "primary" });
  deny.textContent = en ? "Decline" : "拒绝";
  once.textContent = en ? "Confirm this plan once" : "仅确认本次";
  async function submit(decision: Decision) {
    if (!dialog.open || once.disabled) return;
    deny.disabled = once.disabled = true;
    error.textContent = "";
    if (!await decide(decision) && dialog.open) {
      error.textContent = en ? "Could not send your decision. Please retry." : "未能提交选择，请重试。";
      deny.disabled = once.disabled = false;
    }
  }
  once.onclick = () => void submit("once");
  deny.onclick = () => void submit("deny");
  dialog.oncancel = (event) => {
    event.preventDefault();
    void submit("deny");
  };
  actions.append(deny, once);
  dialog.append(title, content, error, actions);
  document.body.append(dialog);
  dialog.showModal();
  return () => {
    dialog.close();
    dialog.remove();
  };
}

/** The gateway serializes turns. Keep at most one host dialog for concurrent studio requests. */
export function watchManagedAidtPlan(sessionToken: string) {
  const controller = new AbortController();
  const { signal } = controller;
  const request = (decision?: { id: string; decision: Decision }) => fetch(endpoint, {
    method: decision ? "POST" : "GET",
    headers: { Authorization: `Bearer ${sessionToken}`, ...(decision ? { "Content-Type": "application/json" } : {}) },
    body: decision ? JSON.stringify(decision) : undefined,
    redirect: "error", mode: "same-origin", cache: "no-store", credentials: "omit", signal,
  });
  const consumed = new Set<string>();
  let current: { plan: Plan; close: () => void } | undefined;
  let reading = false;
  let submitting = false;

  async function poll() {
    if (reading || submitting || signal.aborted) return;
    reading = true;
    const prior = current;
    try {
      const response = await request();
      const plan: unknown = response.status === 200 ? await response.json() : null;
      if (signal.aborted || submitting || current !== prior) return;
      if (current && JSON.stringify(current.plan) === JSON.stringify(plan)) return;
      current?.close();
      current = undefined;
      if (!isPlan(plan) || consumed.has(plan.id)) return;
      const close = presentPlan(plan, async (decision) => {
        if (signal.aborted || current?.plan !== plan || submitting) return false;
        submitting = true;
        try {
          const result = await request({ id: plan.id, decision });
          if (signal.aborted || result.status !== 204) return false;
          consumed.add(plan.id);
          current?.close();
          current = undefined;
          return true;
        } catch {
          return false;
        } finally {
          submitting = false;
        }
      });
      current = { plan, close };
    } catch {
      // A transient read failure must never grant permission or interrupt the main request.
    } finally {
      reading = false;
    }
  }

  const timer = window.setInterval(() => void poll(), 1500);
  return () => {
    window.clearInterval(timer);
    controller.abort();
    current?.close();
    current = undefined;
  };
}
