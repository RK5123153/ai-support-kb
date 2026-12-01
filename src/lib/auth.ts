import { ApiError, isSignedIn, request, setToken } from './http'

export type AuthResult = { ok: true } | { ok: false; message: string }

export interface PendingOtp {
  recipient: string
  verificationId: string
  isExistingUser: boolean
  /** 开发模式下后端返回验证码，便于本地测试 */
  devCode?: string
}

interface AuthResponse {
  token: string
  user: {
    id: string
    email: string | null
    phone: string | null
    displayName: string
    provider: string
  }
}

/** 把异常转成可展示的中文提示 */
function msg(error: unknown, fallback = '操作失败，请重试'): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof TypeError) return '无法连接后端服务，请确认后端已启动'
  const e = error as { message?: string }
  return e?.message || fallback
}

function applyAuth(data: AuthResponse): void {
  setToken(data.token)
}

export async function register(email: string, password: string, displayName?: string): Promise<AuthResult> {
  try {
    const data = await request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: { email, password, displayName },
    })
    applyAuth(data)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: msg(error) }
  }
}

export async function sendEmailCode(email: string): Promise<{ pending?: PendingOtp; error?: string }> {
  try {
    const data = await request<{ verificationId: string; isExistingUser: boolean; devCode?: string }>(
      '/auth/send-code',
      { method: 'POST', body: { channel: 'email', recipient: email } },
    )
    return {
      pending: {
        recipient: email,
        verificationId: data.verificationId,
        isExistingUser: data.isExistingUser,
        devCode: data.devCode,
      },
    }
  } catch (error) {
    return { error: msg(error) }
  }
}

export async function sendPhoneCode(phone: string): Promise<{ pending?: PendingOtp; error?: string }> {
  try {
    const data = await request<{ verificationId: string; isExistingUser: boolean; devCode?: string }>(
      '/auth/send-code',
      { method: 'POST', body: { channel: 'phone', recipient: phone } },
    )
    return {
      pending: {
        recipient: phone,
        verificationId: data.verificationId,
        isExistingUser: data.isExistingUser,
        devCode: data.devCode,
      },
    }
  } catch (error) {
    return { error: msg(error) }
  }
}

export async function verifyCode(
  channel: 'email' | 'phone',
  pending: PendingOtp,
  token: string,
  password?: string,
): Promise<AuthResult> {
  if (!pending) return { ok: false, message: '请先获取验证码' }
  // 开发模式：后端把验证码放到 devCode，用户可直接用它，也可输入页面收到的验证码
  const code = token.trim() || pending.devCode || ''
  if (!code) return { ok: false, message: '请输入验证码' }
  try {
    const data = await request<AuthResponse>('/auth/verify-code', {
      method: 'POST',
      body: {
        channel,
        verificationId: pending.verificationId,
        token: code,
        ...(password ? { password } : {}),
      },
    })
    applyAuth(data)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: msg(error) }
  }
}

export async function signInWithPassword(email: string, password: string): Promise<AuthResult> {
  try {
    const data = await request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
    })
    applyAuth(data)
    return { ok: true }
  } catch (error) {
    // 凭证错误由后端返回明确文案，其他错误（如限流）保留原始提示
    if (error instanceof ApiError && error.status === 401) {
      return { ok: false, message: '账号或密码错误' }
    }
    return { ok: false, message: msg(error) }
  }
}

export type OAuthProvider = 'workbuddy' | 'wechat'

/** OAuth 预留：凭证未配置时后端会明确拒绝，不伪造登录 */
export async function startOAuth(provider: OAuthProvider): Promise<AuthResult> {
  try {
    const data = await request<AuthResponse>('/auth/oauth/' + provider + '/callback', {
      method: 'POST',
      body: { code: '' },
    })
    applyAuth(data)
    return { ok: true }
  } catch {
    return {
      ok: false,
      message: `${provider === 'wechat' ? '微信扫码' : 'WorkBuddy'}登录尚未配置平台凭证，请在 server/.env 中设置后启用`,
    }
  }
}

export type RestoreState = 'signed-in' | 'signed-out'

/** 校验本地 token 是否仍然有效 */
export async function restoreAuth(): Promise<RestoreState> {
  if (!isSignedIn()) return 'signed-out'
  try {
    await request<{ user: unknown }>('/auth/me')
    return 'signed-in'
  } catch {
    setToken(null)
    return 'signed-out'
  }
}

export async function signOut(): Promise<void> {
  setToken(null)
  window.location.reload()
}
