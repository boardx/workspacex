import { t } from './i18n';

// Embedded AIDT Studio Cloud Policy Receiver & Request Injector (default 100% local, fail-closed).
export const AIDT_CLOUD_POLICY_MESSAGE_TYPE = 'wsx:aidt-cloud-policy' as const;
export const AIDT_BRIDGE_READY_MESSAGE_TYPE = 'wsx:aidt-bridge-ready' as const;
export function getDefaultCloudBlockedMessage(): string {
  return t(
    '云模型调用未获策略授权或触发隐私/额度限制，未发送任何外网请求',
    'Cloud model call blocked by policy authorization, privacy lock, or budget limit; zero external requests sent.'
  );
}
export const DEFAULT_CLOUD_BLOCKED_MESSAGE = getDefaultCloudBlockedMessage();

export interface AidtCloudAuthorizationBindingPayload {
  userId: string;
  modelId: string;
  provider: string;
  endpoint?: string;
}

export interface AidtExplicitCloudPayload {
  enabled: true;
  preset: string;
  slotId: string;
  selectionMode: 'explicit-user';
  modelId: string;
  provider: string;
  explicitUserCloudConsent: true;
  explicitPrivacyOverride: boolean;
  authorizationBinding: AidtCloudAuthorizationBindingPayload;
  modeBadge?: string;
}

type AidtCloudPayloadListener = (payload: AidtExplicitCloudPayload | null) => void;

const LOCAL_MODEL_PREFIXES = [
  'ollama:', 'local:', 'mlx:', 'llama.cpp:', 'gguf:', 'qwen3.5:', 'qwen3-embedding:', 'qwen3-asr:', 'qwen3-tts:',
] as const;
const CLOUD_ELIGIBLE_WORKSHOP_POST_RE =
  /^\/(?:_aidt\/)?api\/workshops\/[^/]+\/(?:steps\/\d+\/(?:message|action|voice-duplex|generate-image|generate-storyboard-frame|generate-ppt-slide|forma-options|generate-3d)|report\/generate)(?:[/?#]|$)/i;

let activePayload: AidtExplicitCloudPayload | null = null;
const listeners = new Set<AidtCloudPayloadListener>();
let installedBridgeWindow: Window | null = null;
let installedBridgeCleanup: (() => void) | null = null;

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function validateIncomingCloudPolicyMessage(
  data: unknown,
  eventOrigin: string,
  expectedOrigin: string
): AidtExplicitCloudPayload | null {
  if (
    typeof eventOrigin !== 'string' ||
    typeof expectedOrigin !== 'string' ||
    eventOrigin !== expectedOrigin ||
    eventOrigin === 'null'
  ) {
    return null;
  }
  if (!isRecord(data) || data.type !== AIDT_CLOUD_POLICY_MESSAGE_TYPE) return null;
  if (data.mode === 'local' || !data.cloud) return null;
  if (data.mode !== undefined && data.mode !== 'explicit-cloud') return null;
  if (!isRecord(data.cloud)) return null;

  const cloud = data.cloud;
  if (cloud.enabled !== undefined && cloud.enabled !== true) return null;
  if (cloud.selectionMode !== 'explicit-user' || cloud.explicitUserCloudConsent !== true) {
    return null;
  }

  const preset = typeof cloud.preset === 'string' ? cloud.preset.trim() : '';
  const slotId =
    typeof cloud.slotId === 'string' && cloud.slotId.trim() ? cloud.slotId.trim() : 'chat.reasoning';
  const modelId = typeof cloud.modelId === 'string' ? cloud.modelId.trim() : '';
  const provider = typeof cloud.provider === 'string' ? cloud.provider.trim() : '';
  const lowerModel = modelId.toLowerCase();
  if (!preset || !modelId || !provider || LOCAL_MODEL_PREFIXES.some((p) => lowerModel.startsWith(p))) {
    return null;
  }

  if (!isRecord(cloud.authorizationBinding)) return null;
  const binding = cloud.authorizationBinding;
  const bindingUserId = typeof binding.userId === 'string' ? binding.userId.trim() : '';
  const bindingModelId = typeof binding.modelId === 'string' ? binding.modelId.trim() : '';
  const bindingProvider = typeof binding.provider === 'string' ? binding.provider.trim() : '';
  if (!bindingUserId || bindingModelId !== modelId || bindingProvider !== provider) {
    return null;
  }

  const bindingEndpoint = typeof binding.endpoint === 'string' ? binding.endpoint.trim() : '';
  const modeBadge = typeof cloud.modeBadge === 'string' ? cloud.modeBadge.trim() : '';

  return {
    enabled: true,
    preset,
    slotId,
    selectionMode: 'explicit-user',
    modelId,
    provider,
    explicitUserCloudConsent: true,
    explicitPrivacyOverride: cloud.explicitPrivacyOverride === true,
    authorizationBinding: {
      userId: bindingUserId,
      modelId: bindingModelId,
      provider: bindingProvider,
      ...(bindingEndpoint ? { endpoint: bindingEndpoint } : {}),
    },
    ...(modeBadge ? { modeBadge } : {}),
  };
}

export function getActiveAidtCloudPayload(): AidtExplicitCloudPayload | null {
  return activePayload;
}

/** Use the same explicit selection as request injection, even when Ollama is also available. */
export function getAidtGenerationStatus(localModelReady: boolean) {
  if (activePayload) {
    return {
      calling: t('正在调用云端模型…', 'Calling the cloud model…'),
      message: t('消息已发送，云端模型正在提取关键信息…', 'Message sent. The cloud model is extracting key details…'),
      thinking: t('云端模型正在生成结构化结果…', 'The cloud model is generating structured results…'),
      report: t('云端模型正在撰写项目报告…', 'The cloud model is writing the project report…'),
    };
  }
  if (localModelReady) {
    return {
      calling: t('正在调用本地 Ollama 模型…', 'Calling the local Ollama model…'),
      message: t('消息已发送，本地模型正在理解并提取关键信息…', 'Message sent. The local model is extracting key details…'),
      thinking: t('本地模型正在思考与生成结构化结果，请稍候…', 'Local AI is generating structured results…'),
      report: t('本地模型正在撰写项目报告…', 'The local model is writing the project report…'),
    };
  }
  return {
    calling: t('正在处理…', 'Processing…'),
    message: t('消息已发送，正在整理关键信息…', 'Message sent. Organizing key details…'),
    thinking: t('正在整理本步成果…', 'Organizing the results of this step…'),
    report: t('正在整理项目报告…', 'Preparing the project report…'),
  };
}

export function setActiveAidtCloudPayload(next: AidtExplicitCloudPayload | null): void {
  activePayload = next;
  for (const listener of listeners) listener(activePayload);
}

export function subscribeAidtCloudPayload(listener: AidtCloudPayloadListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function installAidtCloudPolicyBridge(targetWindow?: Window): () => void {
  const win = targetWindow ?? (typeof window !== 'undefined' ? window : undefined);
  if (!win) return () => {};
  if (installedBridgeWindow === win && installedBridgeCleanup) return installedBridgeCleanup;
  installedBridgeCleanup?.();

  const onMessage = (event: MessageEvent) => {
    const expectedOrigin = win.location?.origin ?? '';
    if (!expectedOrigin || expectedOrigin === 'null' || event.origin !== expectedOrigin) return;
    if (event.source && event.source !== win.parent && event.source !== win) return;
    if (!isRecord(event.data) || event.data.type !== AIDT_CLOUD_POLICY_MESSAGE_TYPE) return;
    setActiveAidtCloudPayload(
      validateIncomingCloudPolicyMessage(event.data, event.origin, expectedOrigin)
    );
  };

  win.addEventListener('message', onMessage);
  if (win.parent && win.parent !== win) {
    const origin = win.location?.origin ?? '';
    try {
      win.parent.postMessage(
        { type: AIDT_BRIDGE_READY_MESSAGE_TYPE },
        /^https?:\/\//i.test(origin) ? origin : '*'
      );
    } catch {}
  }

  const cleanup = () => {
    win.removeEventListener('message', onMessage);
    if (installedBridgeWindow === win) {
      installedBridgeWindow = null;
      installedBridgeCleanup = null;
    }
  };
  installedBridgeWindow = win;
  installedBridgeCleanup = cleanup;
  return cleanup;
}

export function injectCloudPolicyIntoRequestBody(
  body: Record<string, unknown> | undefined | null
): Record<string, unknown> {
  if (activePayload === null) return body ?? {};
  return { ...(body ?? {}), cloud: activePayload };
}

export function injectCloudPolicyIntoSerializedBody(
  url: string,
  method: string | undefined,
  rawBody: BodyInit | null | undefined
): BodyInit | null | undefined {
  if (activePayload === null || typeof rawBody !== 'string') return rawBody;
  if ((method ?? 'GET').toUpperCase() !== 'POST' || !CLOUD_ELIGIBLE_WORKSHOP_POST_RE.test(url.trim())) {
    return rawBody;
  }
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    return isRecord(parsed) ? JSON.stringify(injectCloudPolicyIntoRequestBody(parsed)) : rawBody;
  } catch {
    return rawBody;
  }
}

export function resolveCloudBlockedToastMessage(status: number, data: unknown): string | null {
  if (status !== 403 || !isRecord(data)) return null;
  const err = typeof data.error === 'string' ? data.error.trim() : '';
  const code = typeof data.code === 'string' ? data.code.trim() : '';
  if (!err.startsWith('cloud_execution_blocked') && !code.startsWith('cloud_execution_blocked')) return null;
  const msg = typeof data.message === 'string' ? data.message.trim() : '';
  if (msg === 'CLOUD_AUTH_REQUIRED') return t('请重新确认当前云端模型授权后再试。', 'Confirm access to the selected cloud model and retry.');
  if (/SIGN_IN_REQUIRED|CLOUD_SESSION_REJECTED/.test(msg)) return t('请重新登录 WorkspaceX 并确认云端模型授权。', 'Sign in to WorkspaceX again and confirm cloud access.');
  if (/\bCLOUD_CREDIT_ACCOUNTING_UNAVAILABLE\b/.test(`${msg} ${err} ${code}`)) {
    return t('暂时无法核对 Credit 用量。请稍后手动重试。', 'Credit accounting is temporarily unavailable. Please retry manually later.');
  }
  // Both direct requests and async jobs can wrap the specific reason in a generic run error.
  const credit = /\bCLOUD_(?:(PERSONAL|ORG|MEMBER)_)?CREDIT_REQUIRED\b/.exec(`${msg} ${err} ${code}`);
  if (credit) {
    switch (credit[1]) {
      case 'PERSONAL':
        return t('个人 Credit 不足。请确认个人余额充足后手动重试。', 'You have insufficient personal Credit. Check your balance, then retry manually.');
      case 'ORG':
        return t('组织 Credit 不足。请联系组织管理员确认可用额度后手动重试。', 'Your organization has insufficient Credit. Check the balance with your administrator, then retry manually.');
      case 'MEMBER':
        return t('本月剩余的成员 Credit 额度不足。请联系组织管理员确认月度限额后手动重试。', 'Your remaining monthly member Credit is insufficient. Check your monthly limit with your administrator, then retry manually.');
      default:
        return t('Credit 不足。请确认可用额度后手动重试。', 'Insufficient Credit. Check your available balance, then retry manually.');
    }
  }
  if (msg.includes('MANAGED_TOKEN_BUDGET_UNAVAILABLE')) return t('无法保存客户端额度记录，请检查本机存储。', 'Could not save the local usage record. Check device storage.');
  if (msg.includes('MONTHLY_TOKEN_BUDGET_EXCEEDED')) return t('本月剩余额度不足，录音转写已保留。', 'Insufficient monthly budget. Your transcript has been retained.');
  if (msg.includes('CLOUD_STRUCTURED_ANSWER_INVALID')) return t('云端结果缺少完整字段，未采用模板。请重试。', 'The cloud response was incomplete. No template was substituted. Please retry.');
  if (msg.includes('CLOUD_PLAN_DENIED')) return t('已拒绝本次云端计划，未采用模型输出。', 'Plan declined. No model output was applied.');
  if (msg.includes('CLOUD_PLAN_TIMEOUT')) return t('等待确认超时。可在个人对话查看待确认计划。', 'Confirmation timed out. Review the pending plan in Chat.');
  if (msg.includes('CLOUD_PLAN_CHANGED')) return t('计划已变更，未提交本次确认。请在个人对话中核对。', 'The plan changed. Review it in Chat before confirming.');
  if (msg.includes('CLOUD_PLAN_')) return t('未能完成计划确认，请在个人对话中核对状态。', 'Could not confirm the plan. Check its status in Chat.');
  if (msg.includes('CLOUD_ENDPOINT_UNCONFIGURED')) return t('未配置所选模型的服务地址。在客户端可选择「组织托管云模型」。', 'No endpoint is configured for this model. Select the organization model in the desktop app.');
  if (msg.includes('MANAGED_TEXT_ONLY')) return t('组织托管模型只接受文本和录音转写内容，图片未发送。', 'The managed model accepts text or transcripts only. No images were sent.');
  if (/CLOUD_(RUN_ERROR|STREAM_INVALID|OUTPUT_INCOMPLETE|AGENT_UNAVAILABLE)/.test(msg)) return t('云端没有返回完整结果，请稍后重试。', 'Cloud output was incomplete. Please retry.');
  return msg || getDefaultCloudBlockedMessage();
}

// Only the authenticated shell can issue a managed request. No session token is
// sent through postMessage, saved in workshop JSON or attached to a model prompt.
export function managedAidtRequest(path: string, init: RequestInit): Promise<Response> | null {
  if (activePayload?.modelId !== 'workspacex-cloud' || init.method !== 'POST' ||
      !CLOUD_ELIGIBLE_WORKSHOP_POST_RE.test(path)) return null;
  if (window.parent === window || !/^\/_aidt\/api\/workshops\/[\w-]+\/(?:steps\/[0-5]\/(?:message|action|voice-duplex)|report\/generate)$/.test(path)) {
    throw new Error(t('当前操作不支持托管云模型。', 'Managed cloud is unavailable for this action.'));
  }
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const close = () => {
      port1.close();
      init.signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      close();
      reject(new DOMException('Request aborted', 'AbortError'));
    };
    init.signal?.addEventListener('abort', abort, { once: true });
    port1.onmessage = ({ data }) => {
      close();
      resolve(new Response(data.body, { status: data.status }));
    };
    window.parent.postMessage({ type: 'wsx:aidt-managed-request', path, body: init.body }, window.location.origin, [port2]);
  });
}

// The studio alone consumes the terminal job result. The parent keeps the
// plan dialog available through every generation until polling has settled.
export async function withManagedJobWatch<T>(
  jobId: string, readResult: () => Promise<T>, win: Window = window
): Promise<T> {
  const managed = activePayload?.modelId === 'workspacex-cloud' && win.parent !== win;
  try {
    return await readResult();
  } finally {
    if (managed) {
      win.parent.postMessage({ type: 'wsx:aidt-managed-job-settled', jobId }, win.location.origin);
    }
  }
}
