/**
 * 运行时配置集中读取：避免各模块散落 `process.env.X` 与弱默认值。
 * 生产环境下的必填项在启动时即失败，而不是等到第一次请求才报错。
 */

const isProduction = (): boolean => process.env.NODE_ENV === 'production'

/** JWT 签名密钥：生产环境必须显式配置且强度足够 */
export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim()
  if (secret && secret.length >= 16) return secret
  if (isProduction()) {
    throw new Error('生产环境必须配置 JWT_SECRET（至少 16 位），请在 server/.env 中设置')
  }
  return 'dev-secret-change-me'
}

/** 验证码是否走开发模式（明文回传、不发短信/邮件） */
export function devOtpEnabled(): boolean {
  const flag = process.env.DEV_OTP?.trim().toLowerCase()
  if (flag === 'true') return true
  if (flag === 'false') return false
  // 未显式配置时，仅在非生产环境默认开启开发模式
  return !isProduction()
}

/** 服务监听地址，默认仅本机回环 */
export function serverHost(): string {
  return process.env.HOST?.trim() || '127.0.0.1'
}

export function serverPort(): number {
  return Number(process.env.PORT) || 3001
}

/**
 * CORS 允许的来源。默认放行本机任意端口，
 * 避免 README 里说的「改端口要同时改两处」这种易踩的坑。
 */
export function corsOrigins(): string[] | ((origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => void) {
  const configured = process.env.CORS_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean)
  if (configured?.length) return configured
  return (origin, cb) => {
    if (!origin) return cb(null, true)
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return cb(null, true)
    cb(null, false)
  }
}
