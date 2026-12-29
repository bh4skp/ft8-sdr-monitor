import type { SdrAdapterType, SdrSitePreset } from '../adapters';

const STORAGE_KEY = 'ft8-sdr-monitor:custom-sites:v1';

export function normalizeSiteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const u = new URL(withProto);
    // Keep origin + pathname + search, normalize trailing slash on bare root
    return u.toString();
  } catch {
    return withProto;
  }
}

export function isSameSiteUrl(a: string, b: string): boolean {
  const na = normalizeSiteUrl(a).replace(/\/+$/, '').toLowerCase();
  const nb = normalizeSiteUrl(b).replace(/\/+$/, '').toLowerCase();
  return na !== '' && na === nb;
}

export function loadCustomSites(): SdrSitePreset[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SdrSitePreset =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.url === 'string' &&
          (item.type === 'websdr' || item.type === 'kiwisdr')
      )
      .map((item) => ({ ...item, isCustom: true }));
  } catch {
    return [];
  }
}

export function saveCustomSites(sites: SdrSitePreset[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sites));
  } catch {
    // Ignore storage quota errors
  }
}

export function createCustomSite(params: {
  name: string;
  url: string;
  type: SdrAdapterType;
  region?: string;
}): SdrSitePreset {
  const normalizedUrl = normalizeSiteUrl(params.url);
  let fallbackName = normalizedUrl;
  try {
    fallbackName = new URL(normalizedUrl).host;
  } catch {
    // Keep raw
  }
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: params.name.trim() || fallbackName,
    url: normalizedUrl,
    type: params.type,
    region: params.region?.trim() || '收藏',
    isCustom: true,
  };
}
