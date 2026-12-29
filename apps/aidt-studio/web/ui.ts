/**
 * Non-blocking Toast notifications and accessible Modal dialogs
 * replacing jarring native browser alert() / confirm() / prompt().
 */
import { t } from './i18n';

function ensureToastStack(): HTMLElement {
  let stack = document.getElementById('aidt-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'aidt-toast-stack';
    stack.className = 'toast-stack';
    stack.setAttribute('aria-live', 'polite');
    document.body.append(stack);
  }
  return stack;
}

export function showToast(
  message: string,
  kind: 'ok' | 'warn' | 'error' = 'ok',
  durationMs = 3400
) {
  const stack = ensureToastStack();
  const duplicate = Array.from(stack.children).find(child => child.textContent === message && child.getAttribute('data-kind') === kind);
  duplicate?.remove();
  const el = document.createElement('div');
  el.dataset.kind = kind;
  el.className = `toast${kind === 'error' ? ' toast-error' : kind === 'warn' ? ' toast-warn' : ''}`;
  el.textContent = message;
  stack.append(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'opacity 0.2s, transform 0.2s';
    window.setTimeout(() => el.remove(), 220);
  }, durationMs);
}

export function showConfirmDialog(
  title: string,
  message: string,
  confirmLabel = t('确定', 'Confirm'),
  danger = false
): Promise<boolean> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-dialog" role="dialog" aria-modal="true">
        <h3></h3>
        <p></p>
        <div class="modal-actions">
          <button type="button" data-cancel>${t('取消', 'Cancel')}</button>
          <button type="button" data-ok class="${danger ? 'accent' : 'primary'}"></button>
        </div>
      </div>
    `;
    (backdrop.querySelector('h3') as HTMLElement).textContent = title;
    (backdrop.querySelector('p') as HTMLElement).textContent = message;
    (backdrop.querySelector('[data-ok]') as HTMLElement).textContent = confirmLabel;

    const close = (val: boolean) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(val);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      } else if (e.key === 'Enter') {
        if (document.activeElement?.hasAttribute('data-cancel')) {
          e.preventDefault();
          e.stopPropagation();
          close(false);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(false);
    });
    backdrop.querySelector('[data-cancel]')?.addEventListener('click', () => close(false));
    backdrop.querySelector('[data-ok]')?.addEventListener('click', () => close(true));
    document.body.append(backdrop);
    (backdrop.querySelector('[data-ok]') as HTMLButtonElement).focus();
  });
}

export function showPromptDialog(
  title: string,
  message: string,
  defaultValue = '',
  placeholder = ''
): Promise<string | null> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-dialog" role="dialog" aria-modal="true">
        <h3></h3>
        <p></p>
        <input type="text" class="modal-input" />
        <div class="modal-actions">
          <button type="button" data-cancel>${t('取消', 'Cancel')}</button>
          <button type="button" data-ok class="primary">${t('确定', 'Confirm')}</button>
        </div>
      </div>
    `;
    (backdrop.querySelector('h3') as HTMLElement).textContent = title;
    (backdrop.querySelector('p') as HTMLElement).textContent = message;
    const input = backdrop.querySelector('.modal-input') as HTMLInputElement;
    input.value = defaultValue;
    input.placeholder = placeholder;

    const close = (val: string | null) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(val);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        close(input.value.trim());
      }
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(null);
    });
    backdrop.querySelector('[data-cancel]')?.addEventListener('click', () => close(null));
    backdrop.querySelector('[data-ok]')?.addEventListener('click', () => close(input.value.trim()));
    document.body.append(backdrop);
    input.focus();
    input.select();
  });
}
