import { apiUrl, authHeaders } from './http'

const MAX_FILE_BYTES = 10 * 1024 * 1024

export const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.csv']

function extensionOf(name: string): string {
  return name.slice(name.lastIndexOf('.')).toLowerCase()
}

export function validateFile(file: File): string | null {
  const ext = extensionOf(file.name)
  if (!ACCEPTED_EXTENSIONS.includes(ext)) {
    return `暂不支持 ${ext || '无扩展名'} 文件，请上传 PDF / DOCX / TXT / MD / CSV`
  }
  if (file.size > MAX_FILE_BYTES) return '文件不能超过 10 MB'
  if (file.size === 0) return '文件为空'
  return null
}

/** pdfjs 体积较大，按需动态加载，避免拖慢首屏 */
let pdfWorkerReady: Promise<unknown> | null = null

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs
}

/**
 * 在浏览器内解析出纯文本。
 * PDF / DOCX 服务端无法可靠解析，必须由前端提取后随文件一起提交。
 */
export async function extractText(file: File): Promise<string> {
  const ext = extensionOf(file.name)
  if (['.txt', '.md', '.csv'].includes(ext)) return await file.text()
  if (ext === '.docx') {
    const { default: mammoth } = await import('mammoth')
    const buffer = await file.arrayBuffer()
    const result = await mammoth.extractRawText({ arrayBuffer: buffer })
    return result.value
  }
  if (ext === '.pdf') {
    if (!pdfWorkerReady) pdfWorkerReady = loadPdfjs()
    const pdfjs = (await pdfWorkerReady) as typeof import('pdfjs-dist')
    const buffer = await file.arrayBuffer()
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise
    const parts: string[] = []
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo)
      const content = await page.getTextContent()
      const items = content.items as { str?: string }[]
      parts.push(items.map((item) => item.str ?? '').join(' '))
    }
    await pdf.destroy()
    return parts.join('\n\n')
  }
  throw new Error('不支持的文件格式')
}

/** 解析失败时返回 null，让调用方决定是否降级 */
async function tryExtractText(file: File): Promise<string | null> {
  try {
    return await extractText(file)
  } catch {
    return null
  }
}

/**
 * 上传文件到自建后端：一次请求完成文件保存 + 文本切块 + 入库。
 * 同时提交前端解析出的文本，后端据此切块入库。
 */
export async function uploadKnowledgeFile(file: File): Promise<string> {
  const text = await tryExtractText(file)
  if (!text && extensionOf(file.name) === '.pdf') {
    throw new Error('无法解析该 PDF 的文本内容，请改用 TXT / MD，或转换后再上传')
  }

  const form = new FormData()
  form.append('file', file)
  if (text) form.append('text', text)

  const response = await fetch(apiUrl('/kb/upload'), {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  })

  const payload = await response.text()
  let parsed: unknown = null
  if (payload) {
    try {
      parsed = JSON.parse(payload)
    } catch {
      parsed = payload
    }
  }
  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object'
        ? (parsed as { message?: string }).message || '上传失败'
        : '上传失败'
    throw new Error(message)
  }
  return (parsed as { id?: string })?.id || ''
}

/** 下载文档原文 */
export async function downloadDocument(doc: { id: string; name: string }): Promise<void> {
  const response = await fetch(apiUrl(`/kb/documents/${doc.id}/download`), {
    headers: authHeaders(),
  })
  if (!response.ok) throw new Error('下载失败')

  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = doc.name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // 立刻 revoke 会让部分浏览器拿不到内容，延迟释放
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000)
}
