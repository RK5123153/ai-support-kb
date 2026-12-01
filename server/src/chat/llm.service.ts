import { Injectable, Logger } from '@nestjs/common'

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

/** 把用户填写的 baseUrl 规整成完整的 chat/completions 地址 */
export function buildChatUrl(base: string): string {
  const trimmed = base.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('模型地址必须以 http:// 或 https:// 开头')
  }
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`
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

  private async streamOpenAiCompatible(
    base: string,
    apiKey: string,
    model: string,
    messages: ChatMsg[],
    onDelta: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const url = buildChatUrl(base)
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({ model, messages, stream: true }),
        signal,
      })
    } catch (error) {
      if (isAbortError(error)) throw new Error('请求已取消')
      throw new Error(`模型请求失败：${(error as Error).message}`)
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
