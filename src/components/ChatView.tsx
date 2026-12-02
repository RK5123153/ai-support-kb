import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Bot, ChevronDown, CircleStop, MessageSquarePlus, Send, Settings2,
  Sparkles, Trash2, UserRound,
} from 'lucide-react'
import { deleteConversation, listConversations, listMessages, checkLlm, type LlmCheckResult } from '../lib/api'
import { friendlyError, listModels, streamChat, type ChatMsg, type ModelOption } from '../lib/llm'
import { DEFAULT_PROVIDER, saveProvider } from '../lib/provider'
import type {
  ChatMessage,
  ConversationRow,
  ProviderConfig,
  SourceRef,
} from '../types'

interface Props {
  provider: ProviderConfig
  setProvider: (config: ProviderConfig) => void
  onError: (message: string) => void
}

/** 送给模型的历史轮数 */
const HISTORY_LIMIT = 8

export function ChatView({ provider, setProvider, onError }: Props) {
  const [conversations, setConversations] = useState<ConversationRow[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [models, setModels] = useState<ModelOption[]>([])
  const [model, setModel] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [draft, setDraft] = useState<ProviderConfig>({ ...DEFAULT_PROVIDER })
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<LlmCheckResult | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  /** 自增序号，保证同一次提问里的气泡 id 不重复 */
  const seqRef = useRef(0)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const rows = await listConversations()
        if (!active) return
        setConversations(rows)
        const enabled = listModels().filter((m) => !m.disabled)
        setModels(enabled)
        if (enabled.length > 0) setModel((current) => current || enabled[0].id)
      } catch (error) {
        onError(error instanceof Error ? error.message : '初始化失败')
      }
    })()
    return () => { active = false }
  }, [onError])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function openConversation(id: string) {
    if (busy) return
    setActiveId(id)
    try {
      const rows = await listMessages(id)
      setMessages(
        rows.map((m) => ({
          id: String(m.id),
          role: m.role,
          content: m.content,
          sources: m.sources || [],
        })),
      )
    } catch (error) {
      onError(error instanceof Error ? error.message : '加载对话失败')
    }
  }

  function startNew() {
    if (busy) return
    setActiveId(null)
    setMessages([])
    setInput('')
  }

  async function handleDeleteConversation(id: string) {
    if (busy || !window.confirm('确定删除这段对话吗？')) return
    try {
      await deleteConversation(id)
      setConversations((prev) => prev.filter((c) => c.id !== id))
      if (activeId === id) startNew()
    } catch (error) {
      onError(error instanceof Error ? error.message : '删除失败')
    }
  }

  /** 把当前界面上的消息转成模型需要的简写形式（不含当前问题） */
  function buildHistory(): ChatMsg[] {
    return messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-HISTORY_LIMIT)
      .map((m) => ({ role: m.role, content: m.content }))
  }

  async function handleSend() {
    const question = input.trim()
    if (!question || busy) return
    const chosenModel = provider.mode === 'custom' ? provider.model : model
    if (!chosenModel) {
      onError('暂无可用模型，请稍后再试或在设置中配置第三方模型')
      return
    }

    setInput('')
    setBusy(true)
    const controller = new AbortController()
    abortRef.current = controller

    const history = buildHistory()
    const seq = ++seqRef.current
    const assistantId = `a-${seq}`

    try {
      // 先把用户气泡与待填充的助手气泡渲染出来
      setMessages((prev) => [
        ...prev,
        { id: `u-${seq}`, role: 'user', content: question },
        { id: assistantId, role: 'assistant', content: '', pending: true },
      ])

      let answer = ''
      const result = await streamChat(
        {
          question,
          conversationId: activeId ?? undefined,
          history,
          config: provider,
          model: chosenModel,
        },
        (delta) => {
          answer += delta
          setMessages((prev) => {
            const index = prev.findIndex((m) => m.id === assistantId)
            if (index === -1) return prev
            const next = [...prev]
            next[index] = { ...next[index], content: answer }
            return next
          })
        },
        controller.signal,
      )

      const sources: SourceRef[] = result.sources || []
      const content = answer.trim() ? answer : '未能生成回答，请重试。'
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content, sources, pending: false } : m)),
      )

      // 会话与消息都由后端落库，这里只同步侧边栏状态
      if (result.conversationId) {
        setActiveId(result.conversationId)
        setConversations((prev) => syncConversation(prev, result.conversationId, result.conversation, question, chosenModel))
      }
    } catch (error) {
      const message = friendlyError(error)
      if (message !== '已停止生成') onError(message)
      setMessages((prev) => {
        const last = prev[prev.length - 1]
        if (last?.pending) {
          return [
            ...prev.slice(0, -1),
            { ...last, content: last.content || message, pending: false },
          ]
        }
        return prev
      })
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  function handleStop() {
    abortRef.current?.abort()
  }

  function saveSettings() {
    const next = { ...draft }
    if (next.mode === 'custom' && (!next.baseUrl.trim() || !next.apiKey.trim() || !next.model.trim())) {
      onError('请填写完整的 API 地址、密钥和模型名')
      return
    }
    saveProvider(next)
    setProvider(next)
    setShowSettings(false)
    setModel(next.mode === 'custom' ? next.model : model)
  }

  /** 测试模型通道：填完配置立刻能看到结论，不必发消息去猜哪里错了 */
  async function handleCheck() {
    if (!draft.baseUrl.trim() || !draft.apiKey.trim() || !draft.model.trim()) {
      setCheckResult({ ok: false, message: '请先填写完整的 API 地址、密钥和模型名' })
      return
    }
    setChecking(true)
    setCheckResult(null)
    try {
      const result = await checkLlm({
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim(),
        model: draft.model.trim(),
      })
      setCheckResult(result)
    } catch (error) {
      setCheckResult({ ok: false, message: error instanceof Error ? error.message : '检测失败' })
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="chat-layout">
      <aside className="conversation-sidebar">
        <button className="new-chat-btn" onClick={startNew} disabled={busy}>
          <MessageSquarePlus size={17} /> 新建对话
        </button>
        <div className="sidebar-title">历史对话</div>
        <div className="conversation-list">
          {conversations.length === 0 && <p className="sidebar-empty">还没有对话记录</p>}
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`conversation-item ${activeId === c.id ? 'active' : ''}`}
              onClick={() => void openConversation(c.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter') void openConversation(c.id) }}
            >
              <span className="conv-title">{c.title}</span>
              <button
                className="conv-delete"
                title="删除对话"
                onClick={(e) => { e.stopPropagation(); void handleDeleteConversation(c.id) }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      <section className="chat-main">
        <header className="chat-header">
          <div className="chat-header-title">
            <Bot size={20} />
            <div>
              <strong>智能客服</strong>
              <span>{provider.mode === 'builtin' ? '内置模型' : '第三方模型'}</span>
            </div>
          </div>
          <div className="chat-header-actions">
            <div className="model-select">
              {provider.mode === 'custom' ? (
                <span className="model-static">{provider.model}</span>
              ) : models.length > 0 ? (
                <>
                  <select value={model} onChange={(e) => setModel(e.target.value)} disabled={busy}>
                    {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  <ChevronDown size={14} />
                </>
              ) : null}
            </div>
            <button
              className="icon-btn"
              title="模型设置"
              onClick={() => { setDraft(provider); setCheckResult(null); setShowSettings((v) => !v) }}
            >
              <Settings2 size={18} />
            </button>
          </div>
        </header>

        {showSettings && (
          <div className="settings-bar">
            <div className="settings-row">
              <label>模型来源</label>
              <select
                value={draft.mode}
                onChange={(e) => setDraft({ ...draft, mode: e.target.value as ProviderConfig['mode'] })}
              >
                <option value="builtin">内置模型（需在 .env 配置）</option>
                <option value="custom">第三方 OpenAI 兼容 API</option>
              </select>
            </div>
            {draft.mode === 'custom' && (
              <>
                <input placeholder="API 地址，如 https://api.deepseek.com/v1" value={draft.baseUrl} onChange={(e) => { setDraft({ ...draft, baseUrl: e.target.value }); setCheckResult(null) }} />
                <input placeholder="模型名称，如 deepseek-chat" value={draft.model} onChange={(e) => { setDraft({ ...draft, model: e.target.value }); setCheckResult(null) }} />
                <input type="password" placeholder="API Key（仅保存在本机浏览器）" value={draft.apiKey} onChange={(e) => { setDraft({ ...draft, apiKey: e.target.value }); setCheckResult(null) }} />
              </>
            )}
            <div className="settings-actions">
              {draft.mode === 'custom' && (
                <button className="secondary-btn small" onClick={handleCheck} disabled={checking}>
                  {checking ? '检测中…' : '测试连接'}
                </button>
              )}
              <button className="primary-btn small" onClick={saveSettings}>保存设置</button>
            </div>
            {checkResult && (
              <div className={`check-result ${checkResult.ok ? 'ok' : 'fail'}`}>
                <strong>{checkResult.ok ? '✓ ' : '✕ '}{checkResult.message}</strong>
                {checkResult.detail && <span>{checkResult.detail}</span>}
              </div>
            )}
          </div>
        )}

        <div className="message-area">
          {messages.length === 0 && (
            <div className="welcome">
              <div className="welcome-icon"><Sparkles size={30} /></div>
              <h3>你好，我是你的智能客服</h3>
              <p>先上传业务文档到知识库，然后问我任何相关问题。</p>
              <div className="welcome-chips">
                {['产品有哪些优势？', '如何申请售后？', '总结一下知识库要点'].map((q) => (
                  <button key={q} onClick={() => setInput(q)}>{q}</button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`message ${m.role}`}>
              <div className="avatar">{m.role === 'user' ? <UserRound size={17} /> : <Bot size={17} />}</div>
              <div className="message-body">
                {m.role === 'user' ? (
                  <p className="user-bubble">{m.content}</p>
                ) : (
                  <div className="assistant-content">
                    {m.content ? (
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                    ) : (
                      <span className="typing"><i /><i /><i /> 正在思考…</span>
                    )}
                    {m.pending && m.content && <span className="cursor-blink" />}
                    {m.sources && m.sources.length > 0 && !m.pending && (
                      <div className="sources">
                        <span className="sources-label">参考来源</span>
                        {m.sources.map((s, i) => (
                          <div className="source-item" key={`${s.documentId}-${s.chunkIndex}-${i}`}>
                            <FileSource name={s.documentName} index={s.chunkIndex} excerpt={s.excerpt} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        <div className="composer">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void handleSend()
              }
            }}
            placeholder="输入你的问题，Enter 发送，Shift + Enter 换行"
            rows={2}
            disabled={busy}
          />
          {busy ? (
            <button className="send-btn stop" onClick={handleStop} title="停止生成"><CircleStop size={19} /></button>
          ) : (
            <button className="send-btn" onClick={() => void handleSend()} disabled={!input.trim()} title="发送"><Send size={19} /></button>
          )}
        </div>
      </section>
    </div>
  )
}

/** 把后端返回的会话信息同步到侧边栏列表 */
function syncConversation(
  list: ConversationRow[],
  conversationId: string,
  server: ConversationRow | null | undefined,
  question: string,
  modelId: string,
): ConversationRow[] {
  const now = new Date().toISOString()
  const existing = list.find((c) => c.id === conversationId)
  if (existing) {
    return list.map((c) =>
      c.id === conversationId ? { ...c, ...(server ?? { updatedAt: now }) } : c,
    )
  }
  return [
    {
      id: conversationId,
      title: server?.title || question.replace(/\s+/g, ' ').trim().slice(0, 24),
      modelId: server?.modelId ?? modelId,
      createdAt: server?.createdAt ?? now,
      updatedAt: server?.updatedAt ?? now,
    },
    ...list,
  ]
}

function FileSource({ name, index, excerpt }: { name: string; index: number; excerpt: string }) {
  const [open, setOpen] = useState(false)
  return (
    <button className="source-toggle" onClick={() => setOpen((v) => !v)}>
      <span className="source-name">📄 {name} · 第 {index + 1} 段</span>
      {open && <span className="source-excerpt">{excerpt}</span>}
    </button>
  )
}
