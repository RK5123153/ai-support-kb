import type { ProviderConfig } from '../types'

const STORAGE_KEY = 'kb-provider'

export const DEFAULT_PROVIDER: ProviderConfig = {
  mode: 'builtin',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
}

/** 从本地存储读取模型配置，异常时回落到默认值 */
export function loadProvider(): ProviderConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PROVIDER }
    return { ...DEFAULT_PROVIDER, ...(JSON.parse(raw) as Partial<ProviderConfig>) }
  } catch {
    return { ...DEFAULT_PROVIDER }
  }
}

export function saveProvider(config: ProviderConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
}
