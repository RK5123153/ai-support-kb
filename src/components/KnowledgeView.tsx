import { useRef, useState } from 'react'
import { CheckCircle2, Download, FileText, Loader2, Trash2, UploadCloud } from 'lucide-react'
import { downloadDocument, uploadKnowledgeFile, validateFile } from '../lib/kb'
import { deleteDoc, listDocs } from '../lib/api'
import type { DocRow } from '../types'

interface Props {
  docs: DocRow[]
  setDocs: (docs: DocRow[]) => void
  onError: (message: string) => void
  onNotice: (message: string) => void
}

export function KnowledgeView({ docs, setDocs, onError, onNotice }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState('')

  async function refresh() {
    setDocs(await listDocs())
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      for (const file of Array.from(files)) {
        const invalid = validateFile(file)
        if (invalid) {
          onError(invalid)
          continue
        }
        setProgress(`正在解析并上传 ${file.name} …`)
        await uploadKnowledgeFile(file)
        onNotice(`「${file.name}」已加入知识库`)
      }
      await refresh()
    } catch (error) {
      onError(error instanceof Error ? error.message : '上传失败，请重试')
    } finally {
      setUploading(false)
      setProgress('')
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function handleDelete(doc: DocRow) {
    if (!window.confirm(`确定从知识库移除「${doc.name}」吗？此操作不可恢复。`)) return
    try {
      await deleteDoc(doc.id)
      await refresh()
      onNotice('已从知识库移除')
    } catch (error) {
      onError(error instanceof Error ? error.message : '删除失败')
    }
  }

  async function handleDownload(doc: DocRow) {
    try {
      await downloadDocument(doc)
    } catch (error) {
      onError(error instanceof Error ? error.message : '下载失败')
    }
  }

  return (
    <div className="panel knowledge-panel">
      <div className="panel-head">
        <div>
          <h2>知识库</h2>
          <p className="panel-sub">上传业务文档，智能客服将基于这些内容回答</p>
        </div>
        <span className="count-badge">{docs.length} 份文档</span>
      </div>

      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void handleFiles(e.dataTransfer.files)
        }}
        onClick={() => fileInput.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter') fileInput.current?.click() }}
      >
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md,.csv"
          hidden
          onChange={(e) => void handleFiles(e.target.files)}
        />
        {uploading ? (
          <>
            <Loader2 size={28} className="spin" />
            <strong>{progress}</strong>
          </>
        ) : (
          <>
            <UploadCloud size={28} />
            <strong>拖拽文件到此处，或点击选择</strong>
            <span>支持 PDF、DOCX、TXT、MD、CSV，单个文件 ≤ 10 MB</span>
          </>
        )}
      </div>

      <div className="doc-list">
        {docs.length === 0 && !uploading && (
          <div className="empty-state">
            <FileText size={32} />
            <p>知识库还是空的</p>
            <span>上传第一份文档，让客服开始学习你的业务</span>
          </div>
        )}
        {docs.map((doc) => (
          <div className="doc-item" key={doc.id}>
            <div className="doc-icon"><FileText size={18} /></div>
            <div className="doc-info">
              <strong title={doc.name}>{doc.name}</strong>
              <span>
                {formatBytes(doc.sizeBytes)} · {doc.chunkCount} 个片段 · {formatDate(doc.createdAt)}
              </span>
            </div>
            <div className="doc-actions">
              <button title="下载原文" onClick={() => void handleDownload(doc)}><Download size={16} /></button>
              <button title="移除" className="danger" onClick={() => void handleDelete(doc)}><Trash2 size={16} /></button>
            </div>
          </div>
        ))}
      </div>

      <div className="kb-tip">
        <CheckCircle2 size={16} />
        <span>文档解析在你的浏览器内完成，原文保存在你的私有空间，其他用户无法访问。</span>
      </div>
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatDate(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN')
}
