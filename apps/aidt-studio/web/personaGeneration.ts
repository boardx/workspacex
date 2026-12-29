import { t } from './i18n';
import type { PersonaCandidate, Workshop } from './types';
import { personaPhoto, validatePersonaSync, validatePortrait } from './personaCards';
import { showConfirmDialog, showToast } from './ui';

type PortraitRequest = { action: 'generate_persona_photo'; personaId: string; explicitImageConsent?: true };
type Task =
  | { kind: 'personas'; count: number; append: boolean }
  | { kind: 'portraits'; targets: PersonaCandidate[]; failures?: { items: PersonaCandidate[]; error: string } };
interface Operation {
  source: Workshop;
  task: Task;
  syncing: boolean;
  activeId?: string;
  error?: string;
}

interface PersonaActions {
  current(): Workshop | null;
  disabled(): boolean;
  setBusy(value: boolean): void;
  replace(workshop: Workshop): void;
  generate(id: string, count: number, append: boolean): Promise<Workshop>;
  workspaceImages: boolean;
  portrait(id: string, request: PortraitRequest): Promise<Workshop>;
  sync(workshop: Workshop): Promise<Workshop>;
}

function validateResult(before: Workshop, result: Workshop, count: number, append: boolean) {
  const previous = before.steps[2].personaCandidates ?? [];
  const next = result?.steps?.[2]?.personaCandidates;
  const expected = append ? previous.length + count : count;
  const ids = new Set(previous.map((p) => p.id));
  if (result?.id !== before.id || !Array.isArray(result.artifacts?.drafts) || !Array.isArray(result.artifacts?.saved) ||
      !Array.isArray(next) || next.length !== expected ||
      next.some((p) => typeof p?.id !== 'string' || !p.id.trim() || typeof p.name !== 'string' || !p.name.trim()) ||
      new Set(next.map((p) => p.id)).size !== expected ||
      (append && previous.some((p, i) => next[i].id !== p.id)) ||
      next.filter((p) => !ids.has(p.id)).length !== count) {
    throw new Error(t(
      `未收到完整的 ${count} 个新用户画像，请重试。`,
      `Expected ${count} new persona(s) but received an incomplete result. Please retry.`
    ));
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : t('请求失败，请重试。', 'Request failed. Please retry.');
}

// Keep the state outside the DOM: the studio replaces the entire step on every render.
export function createPersonaGeneration(actions: PersonaActions) {
  let state: Operation | undefined;
  let confirming = false;

  async function generatePortraits(operation: Operation, task: Extract<Task, { kind: 'portraits' }>) {
    const failed: PersonaCandidate[] = [];
    let error = '';
    // Each write advances the group's revision. Send the next request only
    // after validating and adopting the previous workshop.
    for (const [index, person] of task.targets.entries()) {
      if (actions.current() !== operation.source) return;
      operation.activeId = person.id;
      actions.setBusy(true);
      try {
        const generated = await actions.portrait(operation.source.id, {
          action: 'generate_persona_photo', personaId: person.id,
          ...(actions.workspaceImages ? { explicitImageConsent: true } : {}),
        });
        if (actions.current() !== operation.source) return;
        validatePortrait(operation.source, generated, person.id);
        operation.source = generated;
        actions.replace(generated);
      } catch (err) {
        failed.push(person);
        error ||= errorMessage(err);
        // An authorization, balance or revision failure applies to the entire
        // request. Do not submit additional billable work until the user retries.
        if (err instanceof Error && 'status' in err && [401, 402, 403, 409].includes(Number(err.status))) {
          failed.push(...task.targets.slice(index + 1));
          break;
        }
      }
    }
    operation.activeId = undefined;
    task.failures = failed.length ? { items: failed, error } : undefined;
  }

  async function run(source: Workshop, task: Task, syncing = false) {
    if (confirming || (state && !state.error) || actions.disabled() || actions.current() !== source) return;
    const people = source.steps[2].personaCandidates ?? [];
    if (!syncing && task.kind === 'personas' && !task.append &&
        people.some(p => (p.version ?? 1) > 1 || p.discussionNotes?.trim() || personaPhoto(source.steps[2], p))) {
      confirming = true;
      try {
        const replace = await showConfirmDialog(
          t('替换现有画像？', 'Replace current personas?'),
          t(`重新综合将替换现有 ${people.length} 个画像，包括迭代内容和肖像。要保留它们，请取消后选择「追加」。`,
            `This will replace all ${people.length} personas, including edits and portraits. To keep them, cancel and choose Add 1 Persona.`),
          t('替换并重新综合', 'Replace and regenerate'), true
        );
        if (!replace || actions.disabled() || actions.current() !== source) return;
      } finally {
        confirming = false;
      }
    }
    if (task.kind === 'portraits' && !syncing && actions.workspaceImages) {
      confirming = true;
      const count = task.targets.length;
      try {
        const consent = await showConfirmDialog(
          t('使用工作区图片服务', 'Use workspace image service'),
          t(`将生成 ${count} 张肖像，按张计费。仅向工作区图片服务发送所选用户的角色和画像编号。`,
            `Generate ${count} portrait(s), billed per image. Only each selected persona’s role and number will be sent to the workspace image service.`),
          t('确认生成', 'Generate')
        );
        if (!consent || actions.disabled() || actions.current() !== source) return;
      } finally {
        confirming = false;
      }
    }
    const operation: Operation = { source, task, syncing };
    state = operation;
    try {
      if (!syncing && task.kind === 'personas') {
        actions.setBusy(true);
        const generated = await actions.generate(source.id, task.count, task.append);
        if (actions.current() !== source) return;
        validateResult(source, generated, task.count, task.append);
        operation.source = generated;
        actions.replace(generated);
      } else if (!syncing && task.kind === 'portraits') {
        await generatePortraits(operation, task);
        if (actions.current() !== operation.source) return;
        if (task.failures?.items.length === task.targets.length) throw new Error(task.failures.error);
      }
      operation.syncing = true;
      actions.setBusy(true);
      const synced = await actions.sync(operation.source);
      if (actions.current() !== operation.source) return;
      validatePersonaSync(operation.source, synced);
      operation.source = synced;
      actions.replace(synced);
      if (task.kind === 'portraits') {
        const count = task.targets.length;
        if (task.failures) {
          const failed = task.failures.items.length;
          operation.syncing = false;
          operation.task = { kind: 'portraits', targets: task.failures.items };
          operation.error = t(`已同步 ${count - failed} 张，${failed} 张未完成。`, `${count - failed} synced, ${failed} incomplete. `) + task.failures.error;
        } else {
          showToast(t(`已生成并同步 ${count} 张肖像`, `Generated and synced ${count} portrait(s)`));
        }
      }
    } catch (err) {
      operation.error = errorMessage(err);
    } finally {
      if (!operation.error || actions.current() !== operation.source) state = undefined;
      actions.setBusy(false);
      if (task.kind === 'personas' && !operation.error && actions.current() === operation.source) {
        const cards = document.querySelectorAll<HTMLElement>('[data-persona-heading]');
        const title = cards[task.append ? cards.length - 1 : 0];
        title?.focus({ preventScroll: true });
        title?.scrollIntoView?.({ block: 'start' });
      }
    }
  }

  function isGeneratingPortrait(id: string) {
    return state?.source === actions.current() && state?.activeId === id;
  }

  function portraitButton(source: Workshop, person: PersonaCandidate) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'ghost';
    el.style.cssText = 'font-size:11px;padding:3px 7px';
    el.disabled = actions.disabled();
    el.textContent = isGeneratingPortrait(person.id) ? t('⏳ 生成中…', '⏳…') : t('🎨 AI生图', '🎨 AI Photo');
    el.onclick = () => run(source, { kind: 'portraits', targets: [person] });
    return el;
  }

  function render(box: HTMLElement, row: HTMLElement) {
    const source = actions.current();
    if (!source) return;
    function button(label: string, onClick: () => void, primary = false) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = primary ? 'primary' : 'ghost';
      if (!primary) el.style.cssText = 'border:1px solid var(--border);background:#fff;color:var(--ink)';
      el.disabled = actions.disabled();
      el.textContent = label;
      el.onclick = onClick;
      return el;
    }
    const candidates = source.steps[2].personaCandidates ?? [];
    if (candidates.length) {
      const targets = candidates.filter((person) => !personaPhoto(source.steps[2], person));
      if (targets.length) {
        const label = state?.activeId
          ? t('🎨 正在生成画像肖像…', '🎨 Generating Portraits…')
          : t(`🎨 一键生成全部画像肖像（${targets.length} 张）`, `🎨 Generate All Portraits (${targets.length})`);
        row.append(button(label, () => run(source, { kind: 'portraits', targets }), true));
      }
      row.append(
        button(t('+ 追加 1 个用户画像', '+ Add 1 Persona'), () => run(source, { kind: 'personas', count: 1, append: true })),
        button(t('🔄 重新综合 3 个画像', '🔄 Regenerate 3 Personas'), () => run(source, { kind: 'personas', count: 3, append: false }))
      );
    } else {
      for (const n of [1, 2, 3, 4, 5]) {
        const label = n === 3 ? t('✨ 综合生成 3 个用户画像', '✨ Generate 3 Personas') : t(`生成 ${n} 个画像`, `Generate ${n}`);
        row.append(button(label, () => run(source, { kind: 'personas', count: n, append: false }), n === 3));
      }
    }
    box.append(row);
    if (state?.source !== source) return;
    const { task, syncing, error } = state;
    const notice = document.createElement('div');
    notice.setAttribute('role', error ? 'alert' : 'status');
    notice.style.cssText = 'margin:0 0 12px;overflow-wrap:anywhere;color:var(--muted)';
    if (error) {
      notice.style.color = 'var(--warn)';
      const label = task.kind === 'portraits'
        ? (syncing ? t('肖像已生成，卡片同步失败', 'Portraits generated, card sync failed') : t('肖像生成失败', 'Portrait generation failed'))
        : (syncing ? t('画像已生成，卡片同步失败', 'Personas generated, card sync failed') : t('画像生成失败', 'Persona generation failed'));
      notice.textContent = label + t('。', '. ') + error;
      const retry = button(syncing ? t('重试同步', 'Retry sync') : t('重试生成', 'Retry generation'), () => run(source, task, syncing));
      retry.style.marginInlineStart = '8px';
      notice.append(retry);
    } else if (syncing) {
      notice.textContent = t('正在同步用户画像卡…', 'Syncing the persona card…');
    } else if (task.kind === 'portraits') {
      const index = task.targets.findIndex(p => p.id === state?.activeId);
      const progress = index < 0 ? '' : `${index + 1}/${task.targets.length} · ${task.targets[index].name}`;
      notice.textContent = t('正在生成肖像… ', 'Generating portraits… ') + progress;
    } else {
      notice.textContent = t(`正在综合生成 ${task.count} 个用户画像…`, `Generating ${task.count} persona(s)…`);
    }
    box.append(notice);
  }

  return { render, isGeneratingPortrait, portraitButton };
}
