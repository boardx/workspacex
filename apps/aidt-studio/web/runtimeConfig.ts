export function getAidtApiBase(): string {
  const base =
    (typeof window !== 'undefined' && window.__AIDT_API_BASE__) ||
    import.meta.env.VITE_AIDT_API_BASE ||
    '/api';
  return base.replace(/\/+$/, '');
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getAidtApiBase();
  if (path === '/api') return base;
  if (path.startsWith('/api/')) return `${base}${path.slice(4)}`;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getAidtMediaBase(): string {
  const base =
    (typeof window !== 'undefined' && window.__AIDT_MEDIA_BASE__) ||
    import.meta.env.VITE_AIDT_MEDIA_BASE ||
    'https://files.workspacex.cn/aidt/media';
  return base.replace(/\/+$/, '');
}

export function resolveMediaUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getAidtMediaBase();
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
