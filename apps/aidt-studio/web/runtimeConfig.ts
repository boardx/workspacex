export function isEmbeddedRuntime(): boolean {
  if (typeof __AIDT_ENTRY_MODE__ !== 'undefined' && __AIDT_ENTRY_MODE__ === 'embedded') {
    return true;
  }
  if (typeof window !== 'undefined' && window.location?.pathname?.startsWith('/_aidt')) {
    return true;
  }
  return false;
}

export function getAidtApiBase(): string {
  const defaultBase = isEmbeddedRuntime() ? '/_aidt/api' : '/api';
  const base =
    (typeof window !== 'undefined' && window.__AIDT_API_BASE__) ||
    import.meta.env.VITE_AIDT_API_BASE ||
    defaultBase;
  return base.replace(/\/+$/, '');
}

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (/^(https?:\/\/|data:|blob:)/i.test(path)) return path;
  const base = getAidtApiBase();
  if (path === '/api') return base;
  if (path.startsWith('/api/')) return `${base}${path.slice(4)}`;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getAidtMediaBase(): string {
  const base =
    (typeof window !== 'undefined' && window.__AIDT_MEDIA_BASE__) ||
    import.meta.env.VITE_AIDT_MEDIA_BASE ||
    '.';
  return base.replace(/\/+$/, '');
}

export function resolveMediaUrl(path: string): string {
  if (!path) return path;
  if (/^(https?:\/\/|data:|blob:)/i.test(path)) return path;
  const base = getAidtMediaBase();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}
