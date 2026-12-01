import { useEffect, useState, type FormEvent } from 'react'
import { Bot, Loader2, ShieldCheck } from 'lucide-react'
import {
  register,
  sendEmailCode,
  sendPhoneCode,
  signInWithPassword,
  startOAuth,
  verifyCode,
  type OAuthProvider,
  type PendingOtp,
} from '../lib/auth'

type Tab = 'password' | 'email' | 'phone'

export function AuthPage({ onSuccess }: { onSuccess: () => void }) {
  const [tab, setTab] = useState<Tab>('password')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [pending, setPending] = useState<PendingOtp | null>(null)
  const [phoneError, setPhoneError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [isRegister, setIsRegister] = useState(false)
  const [devCode, setDevCode] = useState('')

  // 倒计时由 effect 驱动：组件卸载时自动清理定时器，避免泄漏
  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((n) => Math.max(0, n - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  function resetOtp() {
    setPending(null)
    setCode('')
    setNotice('')
    setDevCode('')
  }

  function switchTab(next: Tab) {
    setTab(next)
    resetOtp()
    setPhoneError('')
  }

  async function handleSendCode() {
    setNotice('')
    if (busy || countdown > 0) return
    if (tab === 'phone') {
      if (!/^1\d{10}$/.test(phone)) {
        setPhoneError('请输入正确的 11 位手机号')
        return
      }
      setPhoneError('')
    }
    if (tab === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setNotice('请输入有效的邮箱地址')
      return
    }
    setBusy(true)
    try {
      const result = tab === 'email' ? await sendEmailCode(email) : await sendPhoneCode(phone)
      if (result.error) {
        setNotice(result.error)
        return
      }
      setPending(result.pending ?? null)
      const developmentCode = result.pending?.devCode
      setDevCode(developmentCode ?? '')
      if (developmentCode) {
        setCode(developmentCode)
        setNotice('当前为开发模式，验证码已自动填入，请直接点击登录')
      } else {
        setNotice('验证码已发送，请查收后填写')
      }
      setCountdown(60)
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setNotice('')
    setBusy(true)
    try {
      if (tab === 'password') {
        const result = isRegister
          ? await register(email, password)
          : await signInWithPassword(email, password)
        if (!result.ok) {
          setNotice(result.message)
          return
        }
        onSuccess()
        return
      }
      if (!pending) {
        setNotice('请先获取验证码')
        return
      }
      const channel = tab === 'email' ? 'email' : 'phone'
      const recipient = channel === 'email' ? email : phone
      if (pending.recipient !== recipient) {
        setNotice('接收方已变更，请重新获取验证码')
        setPending(null)
        return
      }
      const result = await verifyCode(channel, pending, code.trim(), tab === 'email' ? password : undefined)
      if (!result.ok) {
        setNotice(result.message)
        return
      }
      onSuccess()
    } finally {
      setBusy(false)
    }
  }

  async function handleOAuth(provider: OAuthProvider) {
    setNotice('')
    setBusy(true)
    try {
      const result = await startOAuth(provider)
      if (!result.ok) {
        setNotice(result.message)
        setBusy(false)
      } else {
        onSuccess()
      }
    } catch {
      setNotice('登录跳转失败，请重试')
      setBusy(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-brand">
        <div className="brand-icon"><Bot size={30} /></div>
        <h1>智能客服台</h1>
        <p>上传资料，构建专属知识库。让 AI 基于你的业务资料，为客户提供准确回答。</p>
        <ul className="brand-points">
          <li><ShieldCheck size={16} /> 数据按账号隔离，安全可控</li>
          <li><ShieldCheck size={16} /> 支持 PDF / Word / TXT / Markdown</li>
          <li><ShieldCheck size={16} /> 流式回答，实时引用知识来源</li>
        </ul>
      </div>

      <div className="auth-card">
        <h2>登录 / 注册</h2>
        <p className="auth-sub">一个账号，即刻开始智能问答</p>

        <div className="auth-tabs">
          <button className={tab === 'password' ? 'active' : ''} onClick={() => switchTab('password')}>密码登录</button>
          <button className={tab === 'email' ? 'active' : ''} onClick={() => switchTab('email')}>邮箱验证码</button>
          <button className={tab === 'phone' ? 'active' : ''} onClick={() => switchTab('phone')}>手机验证码</button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {tab !== 'phone' && (
            <label>
              <span>邮箱</span>
              <input
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setPending(null) }}
                placeholder="name@company.com"
                autoComplete="email"
                required
              />
            </label>
          )}

          {tab === 'phone' && (
            <label>
              <span>手机号</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => { setPhone(e.target.value); setPhoneError(''); setPending(null) }}
                placeholder="11 位手机号"
                inputMode="numeric"
                required
              />
              {phoneError && <small className="field-error">{phoneError}</small>}
            </label>
          )}

          {tab === 'password' && (
            <label>
              <span>密码</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isRegister ? '设置密码（至少 6 位）' : '输入密码'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                required
              />
            </label>
          )}

          {tab === 'password' && (
            <button
              type="button"
              className="switch-auth-mode"
              onClick={() => { setIsRegister((v) => !v); setNotice('') }}
            >
              {isRegister ? '已有账号？返回登录' : '没有账号？立即注册'}
            </button>
          )}

          {tab !== 'password' && (
            <label>
              <span>验证码</span>
              <div className="code-row">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="6 位验证码"
                  inputMode="numeric"
                  required
                />
                <button type="button" className="code-btn" onClick={handleSendCode} disabled={busy || countdown > 0}>
                  {countdown > 0 ? `${countdown}s` : pending ? '重新发送' : '获取验证码'}
                </button>
              </div>
              {devCode && (
                <div className="dev-code-tip">
                  <strong>开发模式验证码：{devCode}</strong>
                  <span>系统未接入短信/邮件通道，验证码不会真的发送。已为你自动填入，直接登录即可。</span>
                </div>
              )}
            </label>
          )}

          {tab === 'email' && (
            <label>
              <span>设置密码 <em>（可选，新用户填写后可用密码登录）</em></span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="不填则仅用验证码登录"
                autoComplete="new-password"
              />
            </label>
          )}

          {notice && <div className="auth-notice">{notice}</div>}

          <button type="submit" className="primary-btn" disabled={busy}>
            {busy ? <Loader2 size={18} className="spin" /> : null}
            {tab === 'password' ? (isRegister ? '注册' : '登录') : '登录 / 注册'}
          </button>
        </form>

        <div className="oauth-divider"><span>或使用以下方式</span></div>
        <div className="oauth-buttons">
          <button onClick={() => handleOAuth('workbuddy')} disabled={busy}>使用 WorkBuddy 登录</button>
          <button onClick={() => handleOAuth('wechat')} disabled={busy}>微信扫码登录</button>
        </div>
        <p className="oauth-hint">第三方登录需在正式发布域名下完成授权，本地预览无法回调。</p>
      </div>
    </div>
  )
}
