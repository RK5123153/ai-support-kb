import { useCallback, useEffect, useState } from 'react'
import { Bot, Database, LogOut, MessageCircle, X } from 'lucide-react'
import { AuthPage } from './components/AuthPage'
import { ChatView } from './components/ChatView'
import { KnowledgeView } from './components/KnowledgeView'
import { restoreAuth, signOut } from './lib/auth'
import { listDocs } from './lib/api'
import { loadProvider } from './lib/provider'
import type { DocRow, ProviderConfig } from './types'
import './styles.css'

export default function App() {
  const [ready, setReady] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const [view, setView] = useState<'chat' | 'knowledge'>('chat')
  const [docs, setDocs] = useState<DocRow[]>([])
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [provider, setProvider] = useState<ProviderConfig>(loadProvider)

  const onError = useCallback((message: string) => setToast({ kind: 'error', text: message }), [])
  const onNotice = useCallback((message: string) => setToast({ kind: 'ok', text: message }), [])

  const loadDocs = useCallback(async () => {
    try {
      setDocs(await listDocs())
    } catch (error) {
      onError(error instanceof Error ? error.message : '知识库加载失败')
    }
  }, [onError])

  /** 登录成功后直接进入主界面，无需手动刷新 */
  const handleAuthSuccess = useCallback(() => {
    setSignedIn(true)
    void loadDocs()
  }, [loadDocs])

  useEffect(() => {
    let active = true
    void (async () => {
      const state = await restoreAuth()
      if (!active) return
      if (state === 'signed-in') {
        setSignedIn(true)
        await loadDocs()
      }
      setReady(true)
    })()
    return () => { active = false }
  }, [loadDocs])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  if (!ready) {
    return (
      <div className="loading-screen">
        <div className="brand-icon"><Bot size={28} /></div>
        <p>正在连接智能客服…</p>
      </div>
    )
  }

  if (!signedIn) return <AuthPage onSuccess={handleAuthSuccess} />

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-icon small"><Bot size={19} /></div>
          <strong>智能客服台</strong>
        </div>
        <nav className="topbar-nav">
          <button className={view === 'chat' ? 'active' : ''} onClick={() => setView('chat')}>
            <MessageCircle size={16} /> 在线问答
          </button>
          <button className={view === 'knowledge' ? 'active' : ''} onClick={() => setView('knowledge')}>
            <Database size={16} /> 知识库管理
          </button>
        </nav>
        <button className="logout-btn" onClick={() => void signOut()} title="退出登录">
          <LogOut size={16} /> 退出
        </button>
      </header>

      <main className="app-content">
        {view === 'chat' ? (
          <ChatView provider={provider} setProvider={setProvider} onError={onError} />
        ) : (
          <KnowledgeView docs={docs} setDocs={setDocs} onError={onError} onNotice={onNotice} />
        )}
      </main>

      {toast && (
        <div className={`toast ${toast.kind}`}>
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)}><X size={15} /></button>
        </div>
      )}
    </div>
  )
}
