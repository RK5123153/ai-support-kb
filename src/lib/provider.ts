import type { ProviderConfig } from '../types'

const STORAGE_KEY = 'kb-provider'

export const DEFAULT_PROVIDER: ProviderConfig = {
  mode: 'builtin',
  // 刻意留空：预填 api.openai.com 会诱导用户填出一个在本机不可达的地址，
  // 且密钥类型与地址不匹配时排查成本极高。留空并配合占位提示更安全。
  baseUrl: '',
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
