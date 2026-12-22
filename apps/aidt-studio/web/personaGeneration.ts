import { t } from './i18n';
import type { Workshop } from './types';

interface PersonaActions {
  current(): Workshop | null;
  disabled(): boolean;
  setBusy(value: boolean): void;
  replace(workshop: Workshop): void;
  generate(id: string, count: number, append: boolean): Promise<Workshop>;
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

function validateSync(source: Workshop, result: Workshop) {
  const personas = source.steps[2].personaCandidates ?? [];
  const next = result?.steps?.[2]?.personaCandidates;
  const saved = result?.artifacts?.saved?.[3];
  if (result?.id !== source.id || !Array.isArray(next) || next.length !== personas.length ||
      personas.some((p, i) => p.id !== next[i]?.id) ||
      typeof saved !== 'string' || !saved.trim() || saved !== source.artifacts.saved[3]) {
    throw new Error(t('未收到最新的用户画像卡。', 'The latest persona card was not returned.'));
  }
}

// Keep the state outside the DOM: the studio replaces the entire step on every render.
export function createPersonaGeneration(actions: PersonaActions) {
  let state: { source: Workshop; count: number; append: boolean; syncing: boolean; error?: string } | undefined;

  async function run(source: Workshop, count: number, append: boolean, syncing = false) {
    if ((state && !state.error) || actions.disabled() || actions.current() !== source) return;
    state = { source, count, append, syncing };
    actions.setBusy(true);
    try {
      if (!syncing) {
        const generated = await actions.generate(source.id, count, append);
        if (actions.current() !== source) return;
        validateResult(source, generated, count, append);
        state.source = generated;
        state.syncing = true;
        actions.replace(generated);
      }
      const synced = await actions.sync(state.source);
      if (actions.current() !== state.source) return;
      validateSync(state.source, synced);
      actions.replace(synced);
    } catch (err) {
      state.error = err instanceof Error && err.message ? err.message : t('请求失败，请重试。', 'Request failed. Please retry.');
    } finally {
      if (!state.error || actions.current() !== state.source) state = undefined;
      actions.setBusy(false);
    }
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
    if (source.steps[2].personaCandidates?.length) {
      row.append(
        button(t('+ 追加 1 个用户画像', '+ Add 1 Persona'), () => run(source, 1, true)),
        button(t('🔄 重新综合 3 个画像', '🔄 Regenerate 3 Personas'), () => run(source, 3, false))
      );
    } else {
      for (const n of [3, 4, 5]) {
        const label = n === 3 ? t('✨ 综合生成 3 个用户画像', '✨ Generate 3 Personas') : t(`生成 ${n} 个画像`, `Generate ${n}`);
        row.append(button(label, () => run(source, n, false), n === 3));
      }
    }
    box.append(row);
    if (state?.source !== source) return;
    const { count, append, syncing, error } = state;
    const notice = document.createElement('div');
    notice.setAttribute('role', error ? 'alert' : 'status');
    notice.style.cssText = 'margin:0 0 12px;overflow-wrap:anywhere;color:var(--muted)';
    if (error) {
      notice.style.color = 'var(--accent)';
      const label = syncing ? t('画像已生成，卡片同步失败', 'Personas generated, card sync failed') : t('画像生成失败', 'Persona generation failed');
      notice.textContent = label + t('。', '. ') + error;
      const retry = button(syncing ? t('重试同步', 'Retry sync') : t('重试生成', 'Retry generation'), () => run(source, count, append, syncing));
      retry.style.marginInlineStart = '8px';
      notice.append(retry);
    } else {
      notice.textContent = syncing
        ? t('正在同步用户画像卡…', 'Syncing the persona card…')
        : t(`正在综合生成 ${count} 个用户画像…`, `Generating ${count} persona(s)…`);
    }
    box.append(notice);
  }

  return { render };
}
