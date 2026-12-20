"use client";
import { useState, useEffect } from "react";
import { z } from "zod";
import { INTERVIEW_PERSONAS, personaAnchorId } from "@/lib/interview-personas/persona-library";
import { AvatarIllustration } from "@/components/ui/avatar-illustration";
import { createCustomInterviewExpert, loadCustomInterviewExperts } from "@/lib/itv-guest-runtime";
import {
  personaExpertFields,
  profileValue,
  EXPERT_PROFILE_FIELDS,
  parseExpertProfileDraft,
  type ExpertProfileDraft,
} from "@/lib/interview-expert-profile";
import { InterviewExpertFields, type InterviewCustomExpert } from "@repo/contracts/interview-expert-library";

// Copy only a simulated persona into each interview. A stable directory ID, not a
// page index, identifies it even when another profile is created or deactivated.
export const profileSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  role: z.string(),
  category: z.string(),
  bio: z.string(),
  focus: z.string(),
  style: z.string(),
  limits: z.string(),
  custom: z.boolean(),
  disabled: z.boolean(),
  extra: z.string().optional(),
});
export type Expert = z.infer<typeof profileSchema>;
function fromFields(id: string, fields: InterviewExpertFields, custom: boolean): Expert {
  const { name, role, domains: category, bio, focus, style, limits, profile } = fields;
  const extra = EXPERT_PROFILE_FIELDS.flatMap(([k, label]) => {
    const v = profileValue(profile, k);
    return v ? [label + "　" + v.split("\n").join("、")] : [];
  }).join("\n");
  return {
    id,
    name: name.trim(),
    role: role.trim() || profile?.occupation || category,
    category,
    bio,
    focus,
    style: style || profile?.typicalAdvice || "",
    limits,
    custom,
    disabled: false,
    extra,
  };
}
const builtins = INTERVIEW_PERSONAS.map((p) => fromFields(personaAnchorId(p), personaExpertFields(p), false));
const fromCustom = ({ expertId, fields }: InterviewCustomExpert) => fromFields(expertId, fields, true);
export function Portrait({ e }: { e: Expert }) {
  let hash = 2166136261;
  for (const c of e.id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  return (
    <span className="portrait" data-tone={hash % 4} aria-hidden="true">
      <AvatarIllustration avatarKey={"person-" + ((hash % 24) + 1)} />
    </span>
  );
}
const changes = z.record(z.string(), profileSchema);
export function useDirectory(scopeKey: string) {
  const key = "wsx.itv.expert-preferences.v1:" + scopeKey;
  const [list, setList] = useState<Expert[]>([]);
  const [loaded, setLoaded] = useState("");
  const [error, problem] = useState("");
  const [epoch, refetch] = useState(0);
  useEffect(() => {
    let current = true;
    setLoaded("");
    problem("");
    const show = (items: InterviewCustomExpert[]) => {
      if (!current) return;
      let edits: Record<string, Expert> = {};
      try {
        edits = changes.parse(JSON.parse(localStorage.getItem(key) ?? "{}"));
      } catch {
        problem("本机专家偏好读取失败，已显示原始资料。");
      }
      const rows = [...builtins, ...items.map(fromCustom)];
      setList(rows.map((e) => (edits[e.id]?.id === e.id ? { ...edits[e.id]!, custom: e.custom } : e)));
      setLoaded(key);
    };
    void loadCustomInterviewExperts().then(
      ({ items }) => show(items),
      () => {
        if (!current) return;
        show([]);
        problem("自建专家暂时无法载入，请重试。");
      },
    );
    return () => {
      current = false;
    };
  }, [key, epoch]);
  const save = async (e: Expert, requestId?: string, draft?: ExpertProfileDraft) => {
    if (loaded !== key) throw new Error("加载中");
    if (requestId) {
      let profile;
      try {
        profile = draft ? parseExpertProfileDraft(draft) : undefined;
      } catch {
        throw new Error("请检查补充画像的格式和数字范围。");
      }
      const input = InterviewExpertFields.safeParse({
        name: e.name,
        role: e.role,
        domains: e.category,
        bio: e.bio,
        focus: e.focus || e.role,
        style: e.style || "结合具体场景，说明判断依据和不确定性。",
        limits: e.limits || "仅供模拟，结论需真人访谈验证。",
        profile,
      });
      if (!input.success) throw new Error("请检查资料格式，避免标题、分隔线或超长文本。");
      const result = await createCustomInterviewExpert(input.data, requestId).catch(() => {
        throw new Error("专家保存失败，请重试。");
      });
      const added = fromCustom(result);
      setList((rows) => [...rows.filter((row) => row.id !== added.id), added]);
    } else {
      // Published personas and the private source profiles are immutable. Keep
      // local changes scoped to this signed-in user and this organization.
      try {
        const old = changes.parse(JSON.parse(localStorage.getItem(key) ?? "{}"));
        localStorage.setItem(key, JSON.stringify({ ...old, [e.id]: e }));
      } catch {
        throw new Error("本机无法保存偏好，请检查浏览器存储。");
      }
      setList((rows) => rows.map((row) => (row.id === e.id ? e : row)));
    }
  };
  return {
    list: loaded === key ? list : [],
    loading: loaded !== key,
    error,
    retry: () => refetch((n) => n + 1),
    save,
  };
}
