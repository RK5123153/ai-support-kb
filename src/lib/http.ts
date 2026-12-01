/** 自建 NestJS 后端的 HTTP 客户端：统一注入 JWT、解析错误 */

import type { ConversationRow, SourceRef } from '../types'

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://127.0.0.1:3001/api'
const TOKEN_KEY = 'kb-token'

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export function isSignedIn(): boolean {
  return Boolean(getToken())
}

/** 需要鉴权的请求统一带上 Authorization 头 */
export function authHeaders(): Record<string, string> {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'ApiError'
  }
}

function errorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'string' && payload) return payload
  if (payload && typeof payload === 'object') {
    const obj = payload as { message?: string | string[] }
    if (Array.isArray(obj.message)) return obj.message.join('；')
    if (obj.message) return obj.message
  }
  return fallback
}

/** 统一解析响应体：JSON 优先，失败则按纯文本处理 */
async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export async function request<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  })

  const payload = await parseBody(response)
  if (!response.ok) {
    if (response.status === 401) setToken(null)
    throw new ApiError(errorMessage(payload, `请求失败 (${response.status})`), response.status)
  }
  return payload as T
}

/** 服务端推送的事件 */
export interface StreamEvent {
  delta?: string
  done?: boolean
  error?: string
  conversationId?: string
  sources?: SourceRef[]
  conversation?: ConversationRow | null
}

export interface StreamResult {
  conversationId: string
  sources: SourceRef[]
  conversation: ConversationRow | null
}

/**
 * 消费 SSE 流：逐帧回调增量文本，返回结束时的汇总信息。
 * 心跳等非 JSON 帧会被安静忽略；服务端 error 事件直接抛出。
 */
export async function streamRequest(
  path: string,
  body: unknown,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<StreamResult> {
  const response = await fetch(apiUrl(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok || !response.body) {
    const payload = await parseBody(response)
    throw new ApiError(errorMessage(payload, `请求失败 (${response.status})`), response.status)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const result: StreamResult = { conversationId: '', sources: [], conversation: null }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      // 最后一段可能不完整，留到下一批数据再解析
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const payload = trimmed.slice(5).trim()
        if (!payload) continue
        const event = parseEvent(payload)
        if (!event) continue
        if (event.error) throw new ApiError(event.error, 500)
        if (event.delta) onDelta(event.delta)
        if (event.done) {
          result.conversationId = event.conversationId || result.conversationId
          result.sources = event.sources || []
          result.conversation = event.conversation ?? null
        }
      }
    }
  } finally {
    reader.cancel().catch(() => undefined)
  }

  return result
}

/** 解析一帧事件；非法 JSON 视为心跳并忽略 */
function parseEvent(payload: string): StreamEvent | null {
  try {
    return JSON.parse(payload) as StreamEvent
  } catch {
    return null
  }
}

export { API_BASE }
