import { streamRequest, type StreamResult } from './http'
import type { ProviderConfig } from '../types'

export interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
}

export interface ModelOption {
  id: string
  label: string
  disabled: boolean
}

export interface AskParams {
  question: string
  /** 续聊时传入；首次提问留空，由后端创建会话 */
  conversationId?: string
  /** 之前的对话记录（不含当前问题） */
  history: ChatMsg[]
  config: ProviderConfig
  model: string
}

/** 自建后端不提供模型目录，给出常用 OpenAI 兼容模型供选择 */
const MODEL_OPTIONS: ModelOption[] = [
  { id: 'gpt-4o-mini', label: 'GPT-4o mini', disabled: false },
  { id: 'gpt-4o', label: 'GPT-4o', disabled: false },
  { id: 'deepseek-chat', label: 'DeepSeek Chat', disabled: false },
  { id: 'qwen-plus', label: '通义千问 Plus', disabled: false },
]

export function listModels(): ModelOption[] {
  return MODEL_OPTIONS
}

/**
 * 流式问答：系统提示词与知识库检索都由后端完成，
 * 前端只负责把问题、历史与模型配置发过去。
 */
export async function streamChat(
  { question, conversationId, history, config, model }: AskParams,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<StreamResult> {
  return streamRequest(
    '/chat/ask',
    {
      question,
      ...(conversationId ? { conversationId } : {}),
      history,
      config: {
        mode: config.mode === 'custom' ? 'custom' : 'builtin',
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        model,
      },
    },
    onDelta,
    signal,
  )
}

export function friendlyError(error: unknown): string {
  const e = error as { name?: string; message?: string }
  if (e?.name === 'AbortError') return '已停止生成'
  return e?.message || '生成失败，请重试'
}
