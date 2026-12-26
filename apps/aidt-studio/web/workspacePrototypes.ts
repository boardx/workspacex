import { getActiveAidtCloudPayload } from './cloudBridge';
import { isEn, t } from './i18n';
import { modelPreview, validParts } from './prototypeScene';
import { screenPreview, type ScreenPlan } from './prototypeScreen';
import type { FormaModel3D, Workshop } from './types';
import { showToast } from './ui';
import { open3DViewerModal } from './viewer3d';
import './workspacePrototypes.css';

export function hasWorkspacePrototypes(group: string | null) {
  try {
    const frame = window.frameElement;
    if (!group || !frame) return false;
    if (frame.getAttribute('data-workspace-prototypes') === 'true') return true;
    // The desktop frame stays mounted during model switches. Only a current
    // WorkspaceX authorization can replace the native drawing tools.
    const cloud = getActiveAidtCloudPayload();
    return cloud?.modelId === 'workspacex-cloud' && cloud.provider === 'WorkspaceX' &&
      cloud.explicitUserCloudConsent && cloud.preset !== 'local-only';
  } catch {
    return false;
  }
}

type Kind = 'app' | '3d-forma';
type Host = {
  current(): Workshop | null;
  disabled(): boolean;
  busy(value: boolean): void;
  replace(value: Workshop): void;
  action(id: string, body: Record<string, unknown>): Promise<{ workshop: Workshop; uiPlan?: ScreenPlan }>;
  sync(source: Workshop): Promise<Workshop>;
  select(id: string): void;
};
type Pending = { source: Workshop; kind: Kind; save?: () => Record<string, unknown>; error?: string };
type Model = FormaModel3D & { parts?: unknown };

function button(label: string, onClick: () => void, disabled = false, variant = 'ghost') {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.className = variant;
  element.disabled = disabled;
  element.onclick = onClick;
  return element;
}

function previewData(dataUrl: string) {
  if (!/^data:image\/(?:jpeg|png);base64,.+/.test(dataUrl) || dataUrl.length > 1_500_000) {
    throw new Error(t('预览图片无效或过大，请简化原型。', 'Invalid or oversized preview. Simplify the prototype.'));
  }
  return dataUrl;
}

function previewAction(model: Model) {
  if (!validParts(model.parts)) throw new Error(t('请重新生成有效的模型。', 'Generate a valid model first.'));
  return { action: 'set_prototype_3d_preview', versionId: model.id, dataUrl: previewData(modelPreview(model.parts)) };
}

export function openWorkspaceModel(source: Workshop, id: string) {
  const model: Model | undefined = source.steps[4].forma3dGallery?.find(v => v.id === id);
  if (!model || !validParts(model.parts)) return false;
  open3DViewerModal({ parts: model.parts, title: '3D · V' + model.version, isEn: isEn() });
  return true;
}

export function createWorkspacePrototypes(host: Host) {
  const drafts = new Map<string, string>();
  let pending: Pending | undefined;

  async function run(task: Pending, prompt?: string, style?: string) {
    if (host.disabled() || task.source !== host.current()) return;
    pending = task;
    task.error = undefined;
    host.busy(true);
    const current = () => host.current() === task.source;
    const adopt = (next: Workshop) => {
      if (next?.id !== task.source.id || !next.steps?.[4]) throw new Error(t('原型项目已变更，请重新加载。', 'Project changed. Reload the workshop.'));
      task.source = next;
      host.replace(next);
    };
    const isUI = task.kind === 'app';
    const key = task.source.id + ':' + task.kind;
    let generating = Boolean(prompt);
    const cloud = getActiveAidtCloudPayload();
    function checkMode() {
      if (getActiveAidtCloudPayload() !== cloud) {
        throw new Error(t('模型已切换，请在原模式下继续保存。', 'Model switched. Return to the original mode to finish saving.'));
      }
    }
    try {
      if (prompt) {
        const result = await host.action(task.source.id, {
          action: isUI ? 'generate_prototype_image' : 'generate_prototype_3d',
          iterationNote: prompt, ...(isUI ? { style } : {}),
        });
        if (!current()) return;
        const previous = task.source.steps[4].forma3dGallery ?? [];
        adopt(result.workshop);
        if (isUI) {
          const { uiPlan } = result;
          if (!uiPlan) throw new Error(t('未收到界面方案，请重试。', 'No UI plan received. Try again.'));
          task.save = () => ({
            action: 'upload_prototype_image', uiPlan, note: prompt, style,
            dataUrl: previewData(screenPreview(uiPlan, style ?? 'modern-ui')),
          });
        } else {
          const step = task.source.steps[4];
          const model = step.forma3dGallery?.find(v => v.id === step.selectedForma3dId);
          if (!model || previous.some(v => v.id === model.id)) throw new Error(t('未收到新的模型。', 'No new model received.'));
          task.save = () => previewAction(model);
        }
        generating = false;
      }
      if (task.save) {
        checkMode();
        const body = task.save();
        const saved = await host.action(task.source.id, body);
        if (!current()) return;
        const step = saved.workshop?.steps?.[4];
        const visual = isUI
          ? step?.prototypeGallery?.find(v => v.id === step.selectedPrototypeId)?.dataUrl
          : step?.forma3dGallery?.find(v => v.id === body.versionId)?.previewDataUrl;
        if (visual !== body.dataUrl) throw new Error(t('原型尚未保存，请重试。', 'The prototype has not been saved. Try again.'));
        adopt(saved.workshop);
        task.save = undefined;
        drafts.delete(key);
      }
      checkMode();
      const synced = await host.sync(task.source);
      if (!current()) return;
      adopt(synced);
      pending = undefined;
      showToast(t('已保存原型并同步至展示板。', 'Prototype saved to the board.'));
    } catch (error) {
      if (!current()) return;
      if (generating) pending = undefined;
      task.error = error instanceof Error ? error.message : t('请稍后重试。', 'Please try again.');
      showToast(task.error, 'error');
    } finally {
      host.busy(false);
    }
  }

  function render(container: HTMLElement, kind: Kind, style: string) {
    const source = host.current();
    if (!source) return;
    const key = source.id + ':' + kind;
    const step = source.steps[4];
    const isUI = kind === 'app';
    const models: Model[] = step.forma3dGallery ?? [];
    const versions = isUI ? step.prototypeGallery ?? [] : models;
    const selected = isUI ? step.selectedPrototypeId : step.selectedForma3dId;
    const active = versions.find(v => v.id === selected && (isUI ? 'uiPlan' in v : 'parts' in v));
    const disabled = host.disabled();
    const section = document.createElement('section');
    section.className = 'ws-prototype';
    const label = document.createElement('label');
    label.textContent = isUI ? t('界面提示词', 'UI prompt') : t('3D 模型提示词', '3D model prompt');
    const field = document.createElement('textarea');
    field.maxLength = 1200;
    field.rows = 3;
    field.disabled = disabled;
    field.value = drafts.get(key) ?? '';
    field.placeholder = isUI
      ? t('例如，设计一个手机端图书预约页，突出取书日期和预约按钮。', 'A mobile library booking screen with a pickup date and a Reserve button.')
      : t('例如，一盏蓝色台灯，圆形底座、细长支架和锥形灯罩。', 'A blue lamp with a round base, slender arm and conical shade.');
    label.append(field);
    const actions = document.createElement('div');
    const origin = document.createElement('small');
    const cloud = getActiveAidtCloudPayload();
    const mode = cloud ? t('云模型', 'Cloud model') : t('模板模式', 'Template mode');
    origin.textContent = active ? t(`${mode} · 基于 V${active.version} 迭代`, `${mode} · Iterate from V${active.version}`) : mode;
    const running = pending?.source === source && pending.kind === kind && !pending.error;
    const submit = button(running ? t('正在生成并保存…', 'Creating and saving…') :
      active ? t('生成新版本', 'Generate new version') :
      isUI ? t('生成 UI 原型', 'Generate UI prototype') : t('生成 3D 模型', 'Generate 3D model'), () => {
      const prompt = field.value.trim();
      if (!prompt || !field.isConnected || cloud !== getActiveAidtCloudPayload()) return;
      void run({ source, kind }, prompt, style);
    }, disabled || !field.value.trim(), 'primary');
    submit.dataset.generatePrototype = kind;
    field.oninput = () => {
      drafts.set(key, field.value);
      submit.disabled = disabled || !field.value.trim();
    };
    actions.append(origin, submit);
    if (step.confirmed) {
      const note = document.createElement('small');
      note.textContent = t('生成或切换版本后，需重新确认原型和后续成果。',
        'After creating or switching versions, review the prototype and later steps again.');
      section.append(note);
    }
    if (!isUI && !cloud) {
      const guide = document.createElement('small');
      guide.textContent = t('支持桌椅、杯瓶、台灯、收纳盒和几何体。未匹配时使用自助服务终端模板。选择云模型后，可按自由描述设计。',
        'Templates include tables, chairs, cups, bottles, lamps, storage boxes and geometric shapes. Other prompts default to a self-service kiosk. Choose a cloud model for custom designs.');
      section.append(guide);
    }
    section.append(label, actions);
    if (pending?.source === source && pending.kind === kind && pending.error) {
      const retry = pending;
      const notice = document.createElement('div');
      notice.setAttribute('role', 'alert');
      notice.append(retry.error!, button(retry.save ? t('重试保存', 'Retry save') : t('重试同步', 'Retry sync'),
        () => void run(retry), disabled));
      section.append(notice);
    }
    container.append(section);
    if (isUI || !models.length) return;
    const gallery = document.createElement('div');
    gallery.className = 'proto-gallery-grid ws-prototype-models';
    for (const model of [...models].reverse()) {
      const current = model.id === selected;
      const card = document.createElement('article');
      card.className = 'proto-ver-card' + (current ? ' is-selected' : '');
      const view = button(t('旋转预览', 'Rotate preview'), () => openWorkspaceModel(source, model.id), !validParts(model.parts));
      if (model.previewDataUrl?.startsWith('data:image/')) {
        const image = document.createElement('img');
        image.src = model.previewDataUrl;
        image.alt = '3D V' + model.version;
        view.prepend(image);
      }
      const note = document.createElement('small');
      note.textContent = 'V' + model.version + (model.note ? ' · ' + model.note : '');
      card.append(view, note);
      if (current && !model.previewDataUrl && validParts(model.parts)) {
        card.append(button(t('保存缩略图', 'Save preview'), () => void run({ source, kind, save: () => previewAction(model) }), disabled));
      }
      card.append(button(current ? t('已选用', 'Selected') : t('选用此版本', 'Use this version'),
        () => host.select(model.id), disabled || current || !validParts(model.parts), current ? 'primary' : 'ghost'));
      gallery.append(card);
    }
    container.append(gallery);
  }
  function suggest(workshop: Workshop, improvement: string) {
    const scenario = workshop.steps[4].prototypeScenario;
    if (scenario !== 'app' && scenario !== '3d-forma') return;
    const key = workshop.id + ':' + scenario;
    if (!drafts.get(key)?.trim()) drafts.set(key, improvement.slice(0, 1200));
  }
  return { render, suggest };
}
