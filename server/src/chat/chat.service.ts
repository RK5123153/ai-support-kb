import { Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma.service'

export interface ChatMessageInput {
  role: 'user' | 'assistant'
  content: string
  sources?: unknown[]
}

const MAX_TITLE_LENGTH = 60

@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  private serializeConversation(c: {
    id: bigint
    title: string
    modelId: string | null
    createdAt: Date
    updatedAt: Date
  }) {
    return {
      id: c.id.toString(),
      title: c.title,
      modelId: c.modelId,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }
  }

  private serializeMessage(m: {
    id: bigint
    conversationId: bigint
    role: string
    content: string
    sources: unknown
    createdAt: Date
  }) {
    return {
      id: m.id.toString(),
      conversationId: m.conversationId.toString(),
      role: m.role,
      content: m.content,
      sources: m.sources,
      createdAt: m.createdAt.toISOString(),
    }
  }

  /** 按 id 取会话，校验归属；不存在或不属于该用户时抛 404 */
  async requireConversation(userId: string, conversationId: string) {
    let id: bigint
    try {
      id = BigInt(conversationId)
    } catch {
      throw new NotFoundException('会话不存在')
    }
    const conversation = await this.prisma.conversation.findFirst({
      where: { id, ownerId: userId },
    })
    if (!conversation) throw new NotFoundException('会话不存在')
    return conversation
  }

  async listConversations(userId: string) {
    const rows = await this.prisma.conversation.findMany({
      where: { ownerId: userId },
      orderBy: { updatedAt: 'desc' },
    })
    return rows.map((r) => this.serializeConversation(r))
  }

  /** 取单个会话（校验归属），用于回传最新标题 */
  async getConversation(userId: string, conversationId: string) {
    const conversation = await this.requireConversation(userId, conversationId)
    return this.serializeConversation(conversation)
  }

  async createConversation(userId: string, title?: string, modelId?: string) {
    const row = await this.prisma.conversation.create({
      data: {
        ownerId: userId,
        title: title?.trim().slice(0, MAX_TITLE_LENGTH) || '新对话',
        modelId: modelId || null,
      },
    })
    return this.serializeConversation(row)
  }

  async deleteConversation(userId: string, id: string) {
    const { count } = await this.prisma.conversation.deleteMany({
      where: { id: BigInt(id), ownerId: userId },
    })
    if (count === 0) throw new NotFoundException('会话不存在')
    return { ok: true }
  }

  async listMessages(userId: string, conversationId: string) {
    await this.requireConversation(userId, conversationId)
    const rows = await this.prisma.message.findMany({
      where: { conversationId: BigInt(conversationId), ownerId: userId },
      orderBy: { createdAt: 'asc' },
    })
    return rows.map((r) => this.serializeMessage(r))
  }

  async appendMessage(userId: string, conversationId: string, input: ChatMessageInput) {
    await this.requireConversation(userId, conversationId)

    const message = await this.prisma.message.create({
      data: {
        ownerId: userId,
        conversationId: BigInt(conversationId),
        role: input.role,
        content: input.content,
        sources: (input.sources ?? []) as never,
      },
    })
    await this.prisma.conversation.update({
      where: { id: BigInt(conversationId) },
      data: { updatedAt: new Date() },
    })
    return this.serializeMessage(message)
  }

  /** 首问生成标题；已有标题则保持不变 */
  async autoTitle(userId: string, conversationId: string, question: string) {
    const conversation = await this.requireConversation(userId, conversationId)
    if (conversation.title !== '新对话') return
    const title = question.replace(/\s+/g, ' ').trim().slice(0, 24)
    if (!title) return
    await this.prisma.conversation.update({
      where: { id: BigInt(conversationId) },
      data: { title },
    })
  }
}
