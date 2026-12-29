import { kiwisdrAdapter } from './kiwisdr';
import type { SdrAdapter, SdrAdapterType } from './types';
import { websdrAdapter } from './websdr';

export * from './types';

export function detectAdapterType(url: string): SdrAdapterType {
  const lower = url.toLowerCase();
  if (lower.includes('kiwi') || lower.includes(':8073')) {
    return 'kiwisdr';
  }
  return 'websdr';
}

export function getSdrAdapter(type: SdrAdapterType): SdrAdapter {
  return type === 'kiwisdr' ? kiwisdrAdapter : websdrAdapter;
}
