// A project-owned workshop must never fall through to the personal/guest store.
export const projectGroup = new URLSearchParams(location.search).get('groupId');

export function groupRequest(path: string, init: RequestInit = {}): Promise<Response> | null {
  if (!projectGroup || !/^\/api\/workshops(?:\/|$)/.test(path)) return null;
  if (window.parent === window) throw new Error('Open the group from its WorkspaceX project.');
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
    if (init.signal?.aborted) return abort();
    init.signal?.addEventListener('abort', abort, { once: true });
    port1.onmessage = ({ data }) => {
      close();
      resolve(new Response(data.body, { status: data.status }));
    };
    window.parent.postMessage({
      type: 'wsx:aidt-group', path, method: init.method ?? 'GET', body: init.body,
    }, window.location.origin, [port2]);
  });
}
