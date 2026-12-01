/** 与后端接口一一对应的数据结构（后端 ID 为 BigInt，统一用字符串传输） */

export interface DocRow {
  id: string
  name: string
  sizeBytes: number
  chunkCount: number
  status: string
  createdAt: string
}

export interface ConversationRow {
  id: string
  title: string
  modelId: string | null
  createdAt: string
  updatedAt: string
}

export interface MessageRow {
  id: string
  conversationId: string
  role: 'user' | 'assistant'
  content: string
  sources: SourceRef[]
  createdAt: string
}

export interface SourceRef {
  documentId: string
  documentName: string
  chunkIndex: number
  excerpt: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources?: SourceRef[]
  pending?: boolean
}

export interface ProviderConfig {
  mode: 'builtin' | 'custom'
  baseUrl: string
  apiKey: string
  model: string
}
