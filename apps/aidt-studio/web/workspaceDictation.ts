import { t } from './i18n';

export const hasWorkspaceHost = () => typeof window !== 'undefined' && !!window.parent && window.parent !== window;
const type = 'wsx:aidt-dictation';

// Each recording has its own port. Late frames cannot reach the next field or group.
export function startWorkspaceDictation(callbacks: {
  onText: (text: string) => void;
  onPartial?: (text: string) => void;
  onLevel?: (level: number) => void;
  onStatus?: (message: string) => void;
  onError?: (message: string) => void;
  onDrainError?: (message: string) => void;
  owner?: HTMLElement;
  muted?: () => boolean;
}) {
  const { port1: port, port2 } = new MessageChannel();
  let ended = false;
  let muted = Boolean(callbacks.muted?.());
  const monitor = callbacks.muted && window.setInterval(() => {
    if (muted === Boolean(callbacks.muted?.())) return;
    muted = !muted;
    port.postMessage({ muted });
  }, 80);
  let stopping = false;
  let listening = false;
  let done!: () => void;
  const settled = new Promise<void>(resolve => { done = resolve; });
  const unavailable = t('语音连接已中断，请重试', 'Voice connection lost. Please retry.');
  const terminate = (error?: string, abort = false) => {
    if (ended) return;
    ended = true;
    if (monitor) clearInterval(monitor);
    clearTimeout(timeout);
    if (abort) port.postMessage('cancel');
    port.close();
    observer?.disconnect();
    window.removeEventListener('pagehide', cancel);
    done();
    if (error && stopping && callbacks.onDrainError) callbacks.onDrainError(error);
    else if (error) callbacks.onError?.(error);
  };
  const cancel = () => terminate(undefined, true);
  const observer = callbacks.owner ? new MutationObserver(() => {
    if (!callbacks.owner?.isConnected && !stopping) cancel();
  }) : null;
  observer?.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('pagehide', cancel);
  let timeout = window.setTimeout(() => terminate(unavailable, true), 8000);
  port.onmessage = ({ data }) => {
    if (ended) return;
    if (data.type === 'busy') return terminate(t('请先结束当前录音', 'Finish the current recording first'));
    if (data.type === 'error') return terminate(data.error || unavailable);
    if (data.type === 'finished') return terminate();
    if (data.type === 'connecting') {
      if (!stopping) {
        clearTimeout(timeout);
        timeout = window.setTimeout(() => terminate(unavailable, true), 90000);
      }
      listening = false;
      if (data.reconnecting) callbacks.onPartial?.('');
      callbacks.onStatus?.(data.reconnecting
        ? t('语音连接中断，正在重连…', 'Connection lost. Reconnecting…')
        : t('正在连接…', 'Connecting…'));
      return;
    }
    if (data.type !== 'update') return;
    if (!stopping) clearTimeout(timeout);
    if (!listening && !stopping) callbacks.onStatus?.(t('录音中', 'Recording'));
    listening = true;
    callbacks.onLevel?.(data.level);
    if (data.addition) callbacks.onText(data.addition);
    callbacks.onPartial?.(data.partialText);
  };
  window.parent.postMessage({ type, action: 'start', muted }, window.location.origin, [port2]);
  return {
    cancel,
    stop() {
      if (!ended && !stopping) {
        stopping = true;
        clearTimeout(timeout);
        timeout = window.setTimeout(() => terminate(unavailable, true), 120000);
        port.postMessage('stop');
      }
      return settled;
    },
  };
}

export function microphoneMenu() {
  const select = document.createElement('select');
  select.className = 'aidt-microphone';
  select.setAttribute('aria-label', t('选择麦克风', 'Choose microphone'));
  select.title = t('选择麦克风（下次录音生效）', 'Choose microphone for the next recording');
  const label = t('默认麦克风', 'Default microphone');
  select.add(new Option(label, ''));
  const refresh = () => {
    const { port1, port2 } = new MessageChannel();
    const timer = window.setTimeout(() => port1.close(), 5000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      port1.close();
      select.replaceChildren(new Option(label, ''));
      for (const { deviceId, label } of data.devices) {
        if (!deviceId || deviceId === 'default') continue;
        select.add(new Option(label || t('麦克风 ', 'Microphone ') + select.length, deviceId));
      }
      select.value = data.selected || '';
      if (select.selectedIndex < 0) select.selectedIndex = 0;
    };
    window.parent.postMessage({ type, action: 'devices' }, window.location.origin, [port2]);
  };
  select.onchange = () => {
    window.parent.postMessage({ type, action: 'select', deviceId: select.value }, window.location.origin);
    document.querySelectorAll<HTMLSelectElement>('.aidt-microphone').forEach(other => {
      if (other !== select) other.value = select.value;
    });
  };
  select.onfocus = refresh;
  refresh();
  return select;
}
