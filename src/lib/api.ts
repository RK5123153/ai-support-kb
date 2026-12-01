/** 后端 REST 接口封装：返回结构与后端保持一致（camelCase，ID 为字符串） */

import { request } from './http'
import type { ConversationRow, DocRow, MessageRow } from '../types'

/** 知识库文档 */
export async function listDocs(): Promise<DocRow[]> {
  return request<DocRow[]>('/kb/documents')
}

export async function deleteDoc(id: string): Promise<void> {
  await request(`/kb/documents/${id}`, { method: 'DELETE' })
}

/** 会话 */
export async function listConversations(): Promise<ConversationRow[]> {
  return request<ConversationRow[]>('/chat/conversations')
}

export async function listMessages(conversationId: string): Promise<MessageRow[]> {
  return request<MessageRow[]>(`/chat/conversations/${conversationId}/messages`)
}

export async function deleteConversation(id: string): Promise<void> {
  await request(`/chat/conversations/${id}`, { method: 'DELETE' })
}
