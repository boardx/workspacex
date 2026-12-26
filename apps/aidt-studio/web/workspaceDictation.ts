import { t } from './i18n';

export const hasWorkspaceHost = () => typeof window !== 'undefined' && !!window.parent && window.parent !== window;
const type = 'wsx:aidt-dictation';

// Each recording has its own port. Late frames cannot reach the next field or group.
export function startWorkspaceDictation(callbacks: {
  onText: (text: string) => void;
  onPartial?: (text: string) => void;
  onLevel?: (level: number) => void;
  onStatus?: (message: string, listening: boolean) => void;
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
        : t('正在连接…', 'Connecting…'), false);
      return;
    }
    if (data.type !== 'update') return;
    if (!stopping) clearTimeout(timeout);
    if (!listening && !stopping) callbacks.onStatus?.(t('录音中', 'Recording'), true);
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

const microphoneKey = 'aidt_preferred_mic_id';
let sessionPreference: string | undefined;

export function preferredMicrophoneId(): string {
  if (sessionPreference !== undefined) return sessionPreference;
  try {
    const id = localStorage.getItem(microphoneKey);
    return !id || id === 'default' ? '' : id;
  } catch {
    return '';
  }
}

type Microphones = {
  devices: Pick<MediaDeviceInfo, 'deviceId' | 'label'>[];
  selected: string | null;
};

async function listMicrophones(): Promise<Microphones | undefined> {
  if (!hasWorkspaceHost()) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return { devices: devices.filter(d => d.kind === 'audioinput'), selected: preferredMicrophoneId() };
    } catch {
      // Keep the system default available without requesting microphone permission.
      return undefined;
    }
  }
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    const finish = (data?: Microphones) => {
      clearTimeout(timer);
      port1.close();
      resolve(data);
    };
    const timer = window.setTimeout(() => finish(), 5000);
    port1.onmessage = ({ data }) => finish(data);
    window.parent.postMessage({ type, action: 'devices' }, window.location.origin, [port2]);
  });
}

// Several image cards can mount in the same render. Share their discovery request.
let pending: { devices: Promise<Microphones | undefined>; version: number } | undefined;
let selectionVersion = 0;
let latestSelection = '';

export async function refreshMicrophones(select: HTMLSelectElement) {
  pending ??= {
    devices: listMicrophones().finally(() => { pending = undefined; }),
    version: selectionVersion,
  };
  const { devices, version } = pending;
  const data = await devices;
  if (!data) return;
  const options = [new Option(t('默认麦克风', 'Default microphone'), '')];
  for (const { deviceId, label } of data.devices) {
    if (!deviceId || deviceId === 'default') continue;
    options.push(new Option(label || t('麦克风 ', 'Microphone ') + options.length, deviceId));
  }
  // Rebuilding an open native picker can interrupt arrow-key navigation.
  if (options.length !== select.length || options.some((o, i) =>
    o.value !== select.options[i]?.value || o.text !== select.options[i]?.text
  )) select.replaceChildren(...options);
  // A delayed host reply must not revert a newer selection in another control.
  select.value = version === selectionVersion ? data.selected || '' : latestSelection;
  if (select.selectedIndex < 0) select.selectedIndex = 0;
}

function refreshLocalMenus() {
  document.querySelectorAll<HTMLSelectElement>('.aidt-microphone').forEach(refreshMicrophones);
}

export function microphoneMenu() {
  const select = document.createElement('select');
  select.className = 'aidt-microphone';
  select.setAttribute('aria-label', t('选择麦克风', 'Choose microphone'));
  select.title = t('选择麦克风（下次录音生效）', 'Choose microphone for the next recording');
  select.add(new Option(t('默认麦克风', 'Default microphone'), ''));
  // One shared callback per document, with no references to detached controls.
  if (!hasWorkspaceHost()) navigator.mediaDevices?.addEventListener?.('devicechange', refreshLocalMenus);
  select.onchange = () => {
    if (select.disabled) return;
    selectionVersion++;
    latestSelection = select.value;
    if (hasWorkspaceHost()) {
      window.parent.postMessage({ type, action: 'select', deviceId: select.value }, window.location.origin);
    } else {
      try {
        if (select.value) localStorage.setItem(microphoneKey, select.value);
        else localStorage.removeItem(microphoneKey);
        sessionPreference = undefined;
      } catch {
        sessionPreference = select.value;
      }
    }
    document.querySelectorAll<HTMLSelectElement>('.aidt-microphone').forEach(other => {
      if (other !== select) {
        other.value = select.value;
        if (other.selectedIndex < 0) void refreshMicrophones(other);
      }
    });
  };
  select.onfocus = () => { void refreshMicrophones(select); };
  void refreshMicrophones(select);
  return select;
}
