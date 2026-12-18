/**
 * `wx_image_generate` 用哪一家供应商——**判定只写在这里一处**，`kernel.module.ts` 只
 * 负责把结果接上去（本仓五次因「同一事实两处声明」漂移，见 AGENTS.md 硬约束）。
 *
 * ## 三条规则，按顺序
 *
 * 1. `KERNEL_IMAGE_PROVIDER` 显式指定（`openai` / `bailian`）⇒ 就用它。这一家没配
 *    key ⇒ 返回 `null`（图像工具整体不注册），**不偷偷回落到另一家**：人明确点名了
 *    一家却跑了另一家，是比「功能没上」更难查的故障。
 * 2. 没指定 ⇒ 百炼有 key 就用百炼。这是本次改动前的唯一行为，保持逐字不变。
 * 3. 百炼没 key、OpenAI 有 key ⇒ 用 OpenAI。只配了 OpenAI 却因为忘了写开关而
 *    「图像功能静默消失」，是这条规则要挡掉的形态。
 *
 * 两家都没 key ⇒ `null`，与改动前一致（`STANDARD_IMAGE_SERVICE` 提供 `null`，
 * `wx_image_generate` 不出现在可调用工具里）。
 */
import type {ImageAiAdmission} from "./image-ai-admission";
import { BailianImageProvider, readBailianImageProviderConfig } from "./bailian-image-provider";
import { OpenAiImageProvider, readOpenAiImageProviderConfig } from "./openai-image-provider";
import type {ImageRequestAccounting} from "../../application/agent-run/image-request-accounting";
import type { ImageGenerator } from "../../application/agent-run/standard-image-tools";
import { DEPLOYMENT_EDITION_ENV, capabilityAvailability, parseDeploymentEdition } from "@repo/contracts/deployment";

export type ImageProviderChoice = "openai" | "bailian";

export interface SelectedImageProvider {
  readonly choice: ImageProviderChoice;
  readonly provider: ImageGenerator;
}

function isExplicitNonDashScopeTextEndpoint(env: NodeJS.ProcessEnv): boolean {
  if ((env.KERNEL_BAILIAN_IMAGE_BASE_URL ?? "").trim() !== "") return false;
  const textUrl = (env.KERNEL_MODEL_BASE_URL ?? "").trim();
  if (!textUrl) return false;
  try {
    const host = new URL(textUrl).hostname.toLowerCase();
    const isDashScope =
      host === "dashscope.aliyuncs.com" ||
      host === "dashscope-intl.aliyuncs.com" ||
      host === "dashscope-us.aliyuncs.com" ||
      /^[a-z0-9-]+\.(cn-beijing|ap-southeast-1|us-east-1|eu-central-1|ap-northeast-1|cn-hongkong)\.maas\.aliyuncs\.com$/.test(host);
    return !isDashScope;
  } catch {
    return false;
  }
}

export function selectImageProvider(env: NodeJS.ProcessEnv = process.env,accounting?:ImageRequestAccounting,nativeAdmission?:ImageAiAdmission): SelectedImageProvider | null {
  /*
   * 2026-09-22 —— 本地版**一家都不选**，而且这条判断必须在读 key 之前。
   *
   * ## 实测（不是推理）
   *
   * 用本地版真实交给 API 的那份 env（`packages/local-runtime/src/config.ts` 的 `apiEnv`）
   * 调本函数，返回的是 **bailian**：
   *     KERNEL_MODEL_API_KEY = "ollama-local"      ← 给本机 Ollama 的占位 key
   *     KERNEL_IMAGE_PROVIDER = undefined          ← 本地版刻意不设
   *     bailian baseUrl = https://dashscope.aliyuncs.com   apiKey = "ollama-local"
   *     selectImageProvider => bailian
   * 原因是 `readBailianImageProviderConfig` 的 `apiKey` 读的就是 `KERNEL_MODEL_API_KEY`，
   * 于是 `bailianReady` 恒真，下面那句 `if (bailianReady)` 直接命中。
   *
   * 后果有两条，任何一条都足以修：
   *   ① 一个声明「数据不出本机」的构建会把用户的出图提示词发到**公网** DashScope；
   *   ② 那把 key 是假的，请求必然 401 —— 用户看到的是又一次不可解释的失败。
   * 本地版刻意不设 `KERNEL_IMAGE_PROVIDER` 的那句注释因此是**失效的**：它防不住这条路。
   *
   * 判据取自契约的能力矩阵（`image-generation` 在本地版是 `absent`），不是这里自己发明
   * 的条件；界面上那条「与在线版有 N 项能力不同」列的就是同一行。
   */
  if (capabilityAvailability(parseDeploymentEdition(env[DEPLOYMENT_EDITION_ENV]), "image-generation") === "absent") {
    return null;
  }
  const bailian = readBailianImageProviderConfig(env);
  const openai = readOpenAiImageProviderConfig(env);
  const bailianReady = bailian.apiKey.trim() !== "";
  const openaiReady = openai.apiKey.trim() !== "";
  const requested = (env.KERNEL_IMAGE_PROVIDER ?? "").trim().toLowerCase();

  const makeOpenAi = (): SelectedImageProvider => ({ choice: "openai", provider: new OpenAiImageProvider(openai,accounting,env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1",nativeAdmission) });
  const makeBailian = (): SelectedImageProvider => {
    if((accounting||env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1")&&!nativeAdmission)throw new Error("BAILIAN_IMAGE_ACCOUNTING_NOT_IMPLEMENTED");
    const p = new BailianImageProvider(bailian,nativeAdmission,env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1");
    // `BailianImageProvider` 同时是 `ModelCallPort`（图片生成 agent 走那条），这里只
    // 取它的 `generateImage`，`modelRef` 用配置里的模型名——与改动前 `kernel.module.ts`
    // 里那行逐字相同的形状，不是新写的绑定方式。
    return { choice: "bailian", provider: { modelRef: bailian.modelId, resolveRequest:p.resolveRequest.bind(p), generateImage: p.generateImage.bind(p) } };
  };

  if (requested === "openai") return openaiReady ? makeOpenAi() : null;
  if (requested === "bailian") return bailianReady ? makeBailian() : null;
  if (openaiReady && isExplicitNonDashScopeTextEndpoint(env)) return makeOpenAi();
  if (bailianReady) return makeBailian();
  if (openaiReady) return makeOpenAi();
  return null;
}
