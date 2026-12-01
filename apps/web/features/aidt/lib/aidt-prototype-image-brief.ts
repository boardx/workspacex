import { isAidtStoryboardType, parseAidtStoryboard } from "@repo/contracts/aidt-workshop/guide";
import { IMAGE_GENERATE_TOOL } from "@repo/contracts/standard-image-tools";
import type { AidtPrototypeTextConfirmation } from "@repo/contracts/aidt-prototype-text";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";

export function aidtPrototypeImageBrief(materials: Readonly<Record<string, string>> | undefined): string | null {
  if (!materials?.purpose || !materials.visualBrief || !materials.prototypeType) return null;
  const storyboard = isAidtStoryboardType(materials.prototypeType);
  const panels = storyboard ? parseAidtStoryboard(materials.storyboard) : null;
  if (storyboard && !panels) return null;
  return [
    `原型用途：${materials.purpose}`, `展示图说明：${materials.visualBrief}`, `原型形式：${materials.prototypeType}`,
    ...(panels ? ["在一张正方形主图中绘制 3×3 等大的动画插图。按从左到右、从上到下的顺序排九格。图内无字幕、编号与说明文字，每格顶部留出排版空间；展示板会叠加已确认的编号与说明。",
      ...panels.map((caption, index) => `${index + 1}. ${caption}`)] : ["为此展示板制作一张完整主图。"]),
  ].join("\n");
}

export function aidtPrototypeImageRequest(brief: string, basis: AidtPrototypeTextConfirmation, draft: AidtUiStageDraft, requestId: string) {
  return [
    `请按以下已确认图稿生成一张原型主图。调用一次 ${IMAGE_GENERATE_TOOL}，使用 sizeProfile=square、generationProfile=standard 和 idempotencyKey=${requestId}。`,
    "将已确认图稿和文字设计作为生图提示词。成功后用 wx_artifact_publish 按返回的原始文件路径和 MIME 发布到本次对话。失败或结果未知时请说明原因，等待小组决定是否重试。",
    brief, `已确认文字设计（第 5 步 V${basis.stageRevision}，${basis.textVersion}）：\n${basis.text}`,
    `本轮验证问题：${draft.fields.verificationQuestion}\n先前看法：${draft.fields.beforeTestBelief}\n依据：${draft.fields.verificationBasis}\n静态图能验证的范围：${draft.fields.verificationLimits}`,
  ].join("\n\n");
}
