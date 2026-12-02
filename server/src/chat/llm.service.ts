import { Injectable, Logger } from '@nestjs/common'
import { ProxyAgent, type Dispatcher } from 'undici'

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmConfig {
  mode: 'builtin' | 'custom'
  baseUrl?: string
  apiKey?: string
  model?: string
}

export interface StreamOptions {
  messages: ChatMsg[]
  config: LlmConfig
  signal?: AbortSignal
  onDelta: (text: string) => void
}

/** fetch 初始化参数：Node 的 fetch 额外支持 dispatcher（用于走代理） */
interface FetchInit extends RequestInit {
  dispatcher?: Dispatcher
}

/** 把用户填写的 baseUrl 规整成完整的 chat/completions 地址 */
export function buildChatUrl(base: string): string {
  const trimmed = base.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('模型地址必须以 http:// 或 https:// 开头')
  }
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`
}

/** 从系统环境变量里取代理地址，兼容大小写两种写法 */
export function readProxyFromEnv(): string | undefined {
  const raw =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    ''
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  // 只认 http/https 代理；socks5 等协议 undici 的 ProxyAgent 不支持
  if (!/^https?:\/\//i.test(trimmed)) return undefined
  return trimmed.replace(/\/+$/, '')
}

/**
 * Node 内置 fetch 默认不读取 HTTP(S)_PROXY 环境变量，
 * 而 undici 的 ProxyAgent 能把请求导向代理。代理只在配置了时才启用，
 * 未配置时行为与之前完全一致（直连）。
 */
function createDispatcher(proxy: string | undefined): Dispatcher | undefined {
  if (!proxy) return undefined
  try {
    return new ProxyAgent(proxy)
  } catch (error) {
    throw new Error(`代理地址无效：${(error as Error).message}`)
  }
}

/**
 * 把 Node fetch 的底层失败翻译成能直接指导排查的中文提示。
 * 原先这里只返回 "fetch failed"，用户完全看不出是网络不通、
 * 证书问题还是地址填错。
 */
export function describeFetchError(error: unknown): string {
  const err = error as { message?: string; cause?: { code?: string; message?: string } }
  const cause = err?.cause
  const code = cause?.code || ''
  const detail = cause?.message || err?.message || ''

  // 常见系统错误码 → 可操作的说明
  const codeHints: Record<string, string> = {
    ENOTFOUND: '域名解析失败（DNS 查不到该地址）',
    EAI_AGAIN: '域名解析临时失败（DNS 不通或网络不稳定）',
    ECONNREFUSED: '连接被拒绝（端口未开放或服务未启动）',
    ECONNRESET: '连接被重置（中途断开）',
    ETIMEDOUT: '连接超时',
    EHOSTUNREACH: '目标主机不可达',
    ENETUNREACH: '网络不可达',
    CERT_HAS_EXPIRED: '目标站点的 HTTPS 证书已过期',
    DEPTH_ZERO_SELF_SIGNED_CERT: '目标站点使用自签名证书，无法校验',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: '无法校验目标站点的证书链',
    ERR_TLS_CERT_ALTNAME_INVALID: '证书域名与所填地址不匹配',
    UND_ERR_CONNECT_TIMEOUT: '连接目标地址超时',
  }

  const hint = codeHints[code]
  const target = detail.includes('address:')
    ? detail.slice(detail.indexOf('address:') + 8).split(' ')[0]
    : ''

  if (hint) {
    return target
      ? `${hint}：${target}`
      : `${hint}（${code}）`
  }
  if (/timeout/i.test(detail)) return `连接超时${target ? `：${target}` : ''}`
  return detail || '未知网络错误'
}

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name)

  /**
   * 流式问答。
   * - custom：走用户自带 OpenAI 兼容 API（key 从请求传入，不落库）
   * - builtin：读环境变量 BUILTIN_LLM_BASE_URL / BUILTIN_LLM_API_KEY；
   *   未配置时明确报错，不伪造模型响应。
   */
  async stream({ messages, config, signal, onDelta }: StreamOptions): Promise<void> {
    if (config.mode === 'custom') {
      const { baseUrl, apiKey, model } = config
      if (!baseUrl || !apiKey || !model) throw new Error('第三方模型配置不完整')
      await this.streamOpenAiCompatible(baseUrl, apiKey, model, messages, onDelta, signal)
      return
    }

    const baseUrl = process.env.BUILTIN_LLM_BASE_URL
    const apiKey = process.env.BUILTIN_LLM_API_KEY || ''
    const model = process.env.BUILTIN_LLM_MODEL || 'gpt-4o-mini'
    if (!baseUrl) {
      throw new Error(
        '未配置内置模型通道，请在 server/.env 设置 BUILTIN_LLM_BASE_URL 与 BUILTIN_LLM_API_KEY，或在前端设置中切换到第三方 API',
      )
    }
    await this.streamOpenAiCompatible(baseUrl, apiKey, model, messages, onDelta, signal)
  }

  /**
   * 连通性自检：只验证「地址可达 + 密钥有效 + 模型存在」，
   * 不做真实推理，便于用户填完配置立刻看到明确结论。
   */
  async check(baseUrl: string, apiKey: string, model: string): Promise<{
    ok: boolean
    message: string
    detail?: string
  }> {
    let url: string
    try {
      url = buildChatUrl(baseUrl)
    } catch (error) {
      return { ok: false, message: (error as Error).message }
    }

    const dispatcher = createDispatcher(readProxyFromEnv())
    const init: FetchInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'hi' }],
        stream: false,
        max_tokens: 1,
      }),
      signal: AbortSignal.timeout(20_000),
    }
    if (dispatcher) init.dispatcher = dispatcher

    let response: Response
    try {
      response = await fetch(url, init)
    } catch (error) {
      const reason = describeFetchError(error)
      return {
        ok: false,
        message: `无法连接到 ${url}`,
        detail: reason,
      }
    }

    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: '密钥无效或无权限（HTTP ' + response.status + '）', detail: '请检查 API Key 是否正确、是否已过期' }
    }
    if (response.status === 404) {
      return { ok: false, message: '地址不存在（HTTP 404）', detail: '请确认地址是否需要以 /v1 结尾，例如 https://xxx.com/v1' }
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      return { ok: false, message: `服务返回错误（HTTP ${response.status}）`, detail: detail.slice(0, 300) }
    }

    await response.text().catch(() => '')
    return { ok: true, message: '连接正常，密钥有效，模型可用' }
  }

  private async streamOpenAiCompatible(
    base: string,
    apiKey: string,
    model: string,
    messages: ChatMsg[],
    onDelta: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const url = buildChatUrl(base)
    const dispatcher = createDispatcher(readProxyFromEnv())
    const init: FetchInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ model, messages, stream: true }),
      signal,
    }
    if (dispatcher) init.dispatcher = dispatcher

    let response: Response
    try {
      response = await fetch(url, init)
    } catch (error) {
      if (isAbortError(error)) throw new Error('请求已取消')
      const reason = describeFetchError(error)
      throw new Error(`模型请求失败：${reason}`)
    }

    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => '')
      throw new Error(`模型请求失败 (${response.status})：${detail.slice(0, 200)}`)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        // 保留最后一段不完整的行，等下一批数据到达后再解析
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const payload = trimmed.slice(5).trim()
          if (!payload || payload === '[DONE]') {
            if (payload === '[DONE]') return
            continue
          }
          const delta = this.parseDelta(payload)
          if (delta) onDelta(delta)
        }
      }
    } catch (error) {
      if (isAbortError(error)) throw new Error('请求已取消')
      throw error
    } finally {
      reader.cancel().catch(() => undefined)
    }
  }

  /** 解析一帧 SSE 数据，非法 JSON 视为心跳并忽略 */
  private parseDelta(payload: string): string | null {
    try {
      const parsed = JSON.parse(payload) as {
        choices?: { delta?: { content?: string }; message?: { content?: string } }[]
      }
      const choice = parsed.choices?.[0]
      return choice?.delta?.content ?? choice?.message?.content ?? null
    } catch {
      this.logger.debug(`忽略无法解析的 SSE 帧：${payload.slice(0, 120)}`)
      return null
    }
  }
}

function isAbortError(error: unknown): boolean {
  return (error as { name?: string })?.name === 'AbortError'
}
