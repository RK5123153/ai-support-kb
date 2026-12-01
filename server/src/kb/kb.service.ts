import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import AdmZip from 'adm-zip'
import { PrismaService } from '../prisma.service'

const MAX_FILE_BYTES = 10 * 1024 * 1024
const CHUNK_SIZE = 700
const CHUNK_OVERLAP = 120
const MAX_DOC_NAME = 120
const MAX_TEXT_LENGTH = 5 * 1024 * 1024
/** 参与检索的关键词上限，避免拼出超长 SQL */
const MAX_QUERY_WORDS = 20
/** 候选片段数量：先召回再打分，因此要比最终返回数大得多 */
const CANDIDATE_LIMIT = 300
/** 最终返回的片段数 */
const RESULT_LIMIT = 4
/** 同一份文档最多贡献的片段数，保证来源多样性 */
const MAX_CHUNKS_PER_DOC = 2
const EXCERPT_LENGTH = 600

export interface SourceRef {
  documentId: string
  documentName: string
  chunkIndex: number
  excerpt: string
}

@Injectable()
export class KbService {
  private readonly logger = new Logger(KbService.name)
  private readonly uploadDir = process.env.UPLOAD_DIR
    ? join(process.cwd(), process.env.UPLOAD_DIR)
    : join(process.cwd(), 'uploads')

  constructor(private readonly prisma: PrismaService) {
    if (!existsSync(this.uploadDir)) mkdirSync(this.uploadDir, { recursive: true })
  }

  private userDir(userId: string): string {
    const dir = join(this.uploadDir, sanitizeUserId(userId))
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    return dir
  }

  /**
   * 服务端文本解析。仅作为兜底：前端已用 pdfjs / mammoth 解析好的文本会随文件一起提交。
   */
  private extractText(buffer: Buffer, filename: string): string {
    const ext = extensionOf(filename)
    if (['.txt', '.md', '.csv'].includes(ext)) return buffer.toString('utf8')
    if (ext === '.docx') {
      // DOCX 是 zip，正文在 word/document.xml；用轻量正则去标签
      const zip = new AdmZip(buffer)
      const xml = zip.readAsText('word/document.xml')
      return decodeXmlEntities(
        xml
          .replace(/<w:p[^>]*>/g, '\n')
          .replace(/<w:tab[^>]*\/>/g, '\t')
          .replace(/<w:br[^>]*\/>/g, '\n')
          .replace(/<[^>]+>/g, ''),
      ).trim()
    }
    if (ext === '.pdf') {
      throw new BadRequestException(
        'PDF 需要先解析出文本再入库：请在页面上传（前端会先解析 PDF 文本），或调用 /kb/import-text 直接提交文本',
      )
    }
    throw new BadRequestException(`不支持的文件格式：${ext || '无扩展名'}`)
  }

  chunkText(text: string): string[] {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    if (!normalized) return []
    const chunks: string[] = []
    let cursor = 0
    while (cursor < normalized.length) {
      let end = Math.min(cursor + CHUNK_SIZE, normalized.length)
      if (end < normalized.length) {
        const breakAt = normalized.lastIndexOf('\n', end)
        if (breakAt > cursor + CHUNK_SIZE * 0.6) end = breakAt
      }
      const piece = normalized.slice(cursor, end).trim()
      if (piece.length >= 20) chunks.push(piece)
      if (end >= normalized.length) break
      cursor = Math.max(end - CHUNK_OVERLAP, cursor + 1)
    }
    return chunks
  }

  async importText(userId: string, name: string, text: string, fileBuffer?: Buffer) {
    const docName = name.trim().slice(0, MAX_DOC_NAME)
    if (!docName) throw new BadRequestException('文档名称不能为空')
    if (text.length > MAX_TEXT_LENGTH) throw new BadRequestException('文档内容过长')

    const chunks = this.chunkText(text)
    if (chunks.length === 0) throw new BadRequestException('文档内容为空或无法解析')

    // 确保用户目录存在（构造时只创建了 uploadDir 根目录）
    const dir = this.userDir(userId)

    let storageKey = ''
    if (fileBuffer) {
      const hash = createHash('sha256').update(fileBuffer).digest('hex').slice(0, 16)
      const filename = `${hash}_${sanitizeFileName(docName)}`
      storageKey = `${sanitizeUserId(userId)}/${filename}`
      writeFileSync(join(dir, filename), fileBuffer)
    } else {
      const filename = `${Date.now()}_${sanitizeFileName(docName)}.txt`
      storageKey = `${sanitizeUserId(userId)}/${filename}`
      writeFileSync(join(dir, filename), text, 'utf8')
    }

    const doc = await this.prisma.document.create({
      data: {
        ownerId: userId,
        name: docName,
        storageKey,
        sizeBytes: fileBuffer?.length ?? Buffer.byteLength(text, 'utf8'),
        chunkCount: chunks.length,
      },
    })
    await this.prisma.chunk.createMany({
      data: chunks.map((content, index) => ({
        ownerId: userId,
        documentId: doc.id,
        chunkIndex: index,
        content,
      })),
    })
    return this.serializeDocument(doc)
  }

  /**
   * 上传入库。
   * @param extractedText 前端已解析好的纯文本；提供时以它为准（PDF 必须走这条路）
   */
  async upload(userId: string, file: Express.Multer.File, extractedText?: string) {
    if (file.size > MAX_FILE_BYTES) throw new PayloadTooLargeException('文件不能超过 10 MB')
    const originalName = decodeOriginalName(file.originalname)
    const provided = extractedText?.trim()
    const text = provided ? provided : this.extractText(file.buffer, originalName)
    return this.importText(userId, originalName, text, file.buffer)
  }

  private serializeDocument(doc: {
    id: bigint
    name: string
    sizeBytes: number
    chunkCount: number
    status: string
    createdAt: Date
  }) {
    return {
      id: doc.id.toString(),
      name: doc.name,
      sizeBytes: doc.sizeBytes,
      chunkCount: doc.chunkCount,
      status: doc.status,
      createdAt: doc.createdAt.toISOString(),
    }
  }

  async list(userId: string) {
    const docs = await this.prisma.document.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'desc' },
    })
    return docs.map((d) => this.serializeDocument(d))
  }

  async remove(userId: string, id: string) {
    const doc = await this.prisma.document.findFirst({ where: { id: BigInt(id), ownerId: userId } })
    if (!doc) throw new NotFoundException('文档不存在')
    const filePath = join(this.uploadDir, doc.storageKey)
    try {
      if (existsSync(filePath)) unlinkSync(filePath)
    } catch (e) {
      this.logger.warn(`删除文件失败：${(e as Error).message}`)
    }
    await this.prisma.document.delete({ where: { id: BigInt(id) } })
    return { ok: true }
  }

  async download(userId: string, id: string): Promise<{ path: string; name: string }> {
    const doc = await this.prisma.document.findFirst({ where: { id: BigInt(id), ownerId: userId } })
    if (!doc) throw new NotFoundException('文档不存在')
    return { path: join(this.uploadDir, doc.storageKey), name: doc.name }
  }

  /**
   * 中文滑窗关键词检索。
   * 先按关键词召回候选片段，再打分排序，并限制单文档的片段占比，保证来源多样。
   */
  async search(userId: string, query: string): Promise<SourceRef[]> {
    const words = extractKeywords(query)
    if (words.size === 0) return []

    const candidates = await this.prisma.chunk.findMany({
      where: {
        ownerId: userId,
        OR: [...words].slice(0, MAX_QUERY_WORDS).map((w) => ({ content: { contains: w, mode: 'insensitive' } })),
      },
      take: CANDIDATE_LIMIT,
      include: { document: { select: { name: true } } },
    })

    const scored = candidates
      .map((chunk) => {
        const content = chunk.content.toLowerCase()
        let score = 0
        let matched = 0
        let firstHit = -1
        for (const word of words) {
          const index = content.indexOf(word.toLowerCase())
          if (index === -1) continue
          matched += 1
          score += word.length
          if (firstHit === -1) firstHit = index
        }
        if (firstHit === -1) return null
        // 命中的关键词越多、覆盖越广，片段越相关
        return { chunk, score: score + matched * 2, firstHit, content }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score)

    const perDocument = new Map<string, number>()
    const picked: typeof scored = []
    for (const item of scored) {
      const docId = item.chunk.documentId.toString()
      const used = perDocument.get(docId) ?? 0
      if (used >= MAX_CHUNKS_PER_DOC) continue
      perDocument.set(docId, used + 1)
      picked.push(item)
      if (picked.length >= RESULT_LIMIT) break
    }

    return picked.map(({ chunk, firstHit, content }) => ({
      documentId: chunk.documentId.toString(),
      documentName: chunk.document.name,
      chunkIndex: chunk.chunkIndex,
      excerpt: buildExcerpt(content, firstHit),
    }))
  }
}

/** 以命中位置为中心截取摘录，让片段开头就是最相关的部分 */
function buildExcerpt(content: string, hitAt: number): string {
  const start = Math.max(0, hitAt - 100)
  return content.slice(start, start + EXCERPT_LENGTH)
}

/** 中文按 2~4 字滑窗切词，拉丁文按空格切词 */
function extractKeywords(query: string): Set<string> {
  const words = new Set<string>()
  const normalized = query.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, ' ')
  for (const token of normalized.split(/\s+/).filter(Boolean)) {
    if (/^[\u4e00-\u9fa5]+$/.test(token)) {
      for (let n = 2; n <= Math.min(4, token.length); n++) {
        for (let i = 0; i + n <= token.length; i++) words.add(token.slice(i, i + n))
      }
    } else if (token.length >= 2) {
      words.add(token.toLowerCase())
    }
  }
  return words
}

function extensionOf(filename: string): string {
  return filename.slice(filename.lastIndexOf('.')).toLowerCase()
}

/**
 * multer 2.x 固定用 latin1 解析 multipart 文件名，
 * 中文名会变成乱码，这里把 latin1 字节还原回 UTF-8。
 */
function decodeOriginalName(name: string): string {
  if (!/[\u0080-\u00ff]/.test(name)) return name
  const decoded = Buffer.from(name, 'latin1').toString('utf8')
  // 原字节不是合法 UTF-8 时保持原样，避免二次损坏
  return decoded.includes('\ufffd') ? name : decoded
}

function sanitizeUserId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9-]/g, '')
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, '_')
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}
