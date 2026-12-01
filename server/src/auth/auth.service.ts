import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import * as bcrypt from 'bcryptjs'
import { createHash, randomInt, timingSafeEqual } from 'crypto'
import { Prisma } from '@prisma/client'
import { devOtpEnabled } from '../config'
import { PrismaService } from '../prisma.service'

/** 同一接收方在窗口期内允许的验证码请求次数 */
const OTP_RATE_LIMIT = 5
const OTP_RATE_WINDOW_MS = 60_000
const OTP_TTL_MS = 5 * 60_1000

export interface AuthResponse {
  token: string
  user: {
    id: string
    email: string | null
    phone: string | null
    displayName: string
    provider: string
  }
}

export interface SendCodeResult {
  verificationId: string
  isExistingUser: boolean
  devCode?: string
}

interface UserRow {
  id: string
  email: string | null
  phone: string | null
  displayName: string
  provider: string
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  private issueToken(user: UserRow): AuthResponse {
    const token = this.jwt.sign({ sub: user.id, email: user.email, phone: user.phone })
    return { token, user }
  }

  private toPublicUser(user: UserRow): UserRow {
    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      displayName: user.displayName,
      provider: user.provider,
    }
  }

  async register(email: string, password: string, displayName?: string): Promise<AuthResponse> {
    const normalized = email.trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(normalized)) throw new BadRequestException('邮箱格式不正确')
    if (password.length < 6) throw new BadRequestException('密码至少 6 位')

    const existing = await this.prisma.user.findUnique({ where: { email: normalized } })
    if (existing) throw new ConflictException('该邮箱已注册')

    const passwordHash = await bcrypt.hash(password, 10)
    try {
      const user = await this.prisma.user.create({
        data: {
          email: normalized,
          passwordHash,
          displayName: displayName?.trim() || normalized.split('@')[0],
          provider: 'password',
        },
      })
      return this.issueToken(this.toPublicUser(user))
    } catch (error) {
      // 并发注册时唯一索引会冲突，转成友好提示而不是 500
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('该邮箱已注册')
      }
      throw error
    }
  }

  async loginWithPassword(email: string, password: string): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    })
    // 无论用户是否存在都走一次哈希比较，避免通过响应时间探测账号是否存在
    const hash = user?.passwordHash ?? DUMMY_HASH
    const ok = await bcrypt.compare(password, hash)
    if (!user?.passwordHash || !ok) throw new UnauthorizedException('账号或密码错误')
    return this.issueToken(this.toPublicUser(user))
  }

  async sendCode(channel: 'email' | 'phone', recipient: string): Promise<SendCodeResult> {
    const target = recipient.trim()
    if (channel === 'email' && !/^\S+@\S+\.\S+$/.test(target)) {
      throw new BadRequestException('邮箱格式不正确')
    }
    if (channel === 'phone' && !/^1\d{10}$/.test(target)) {
      throw new BadRequestException('手机号格式不正确')
    }

    await this.assertOtpRateLimit(channel, target)

    const where = channel === 'email' ? { email: target.toLowerCase() } : { phone: target }
    const existing = await this.prisma.user.findFirst({ where })

    // 旧验证码立即作废，保证同一时刻只有一个有效
    await this.prisma.verificationCode.updateMany({
      where: { channel, recipient: target, consumedAt: null },
      data: { consumedAt: new Date() },
    })

    const code = String(randomInt(100000, 1000000))
    const expiresAt = new Date(Date.now() + OTP_TTL_MS)
    const record = await this.prisma.verificationCode.create({
      // 库里只存验证码的摘要，避免明文落库
      data: { channel, recipient: target, code: hashCode(code), expiresAt },
    })

    const devMode = devOtpEnabled()
    if (devMode) {
      this.logger.warn(`[开发模式] ${channel} ${target} 验证码：${code}`)
    } else {
      // 正式环境：在此接入 SMTP / 短信服务商；未配置时验证码仅打印日志
      this.logger.log(`已生成 ${channel} 验证码（生产通道待配置）`)
    }

    return {
      verificationId: record.id,
      isExistingUser: Boolean(existing),
      ...(devMode ? { devCode: code } : {}),
    }
  }

  async verifyCode(
    channel: 'email' | 'phone',
    verificationId: string,
    token: string,
    password?: string,
  ): Promise<AuthResponse> {
    const record = await this.prisma.verificationCode.findUnique({
      where: { id: verificationId },
    })
    if (!record || record.channel !== channel) throw new BadRequestException('验证码请求无效')
    if (record.consumedAt) throw new BadRequestException('验证码已使用')
    if (record.expiresAt < new Date()) throw new BadRequestException('验证码已过期，请重新获取')
    if (!safeEqual(record.code, hashCode(token.trim()))) throw new UnauthorizedException('验证码错误')

    await this.prisma.verificationCode.update({
      where: { id: record.id },
      data: { consumedAt: new Date() },
    })

    const isEmail = channel === 'email'
    const identity = isEmail ? record.recipient.toLowerCase() : record.recipient
    const existing = await this.prisma.user.findFirst({
      where: isEmail ? { email: identity } : { phone: identity },
    })

    if (existing) return this.issueToken(this.toPublicUser(existing))

    if (isEmail && (!password || password.length < 6)) {
      throw new BadRequestException('新用户请设置至少 6 位密码')
    }

    const user = await this.prisma.user.create({
      data: {
        ...(isEmail
          ? { email: identity, passwordHash: await bcrypt.hash(password!, 10) }
          : { phone: identity }),
        displayName: isEmail ? identity.split('@')[0] : `用户${identity.slice(-4)}`,
        provider: 'code',
      },
    })
    return this.issueToken(this.toPublicUser(user))
  }

  /**
   * OAuth 回调占位：微信 / WorkBuddy 正式接入需平台 AppID/Secret 与回调域名。
   * 未配置凭证时明确拒绝，不伪造登录态。
   */
  async oauthCallback(provider: 'wechat' | 'workbuddy', code: string): Promise<AuthResponse> {
    const configured =
      provider === 'wechat'
        ? Boolean(process.env.WECHAT_APP_ID && process.env.WECHAT_APP_SECRET)
        : Boolean(process.env.WORKBUDDY_CLIENT_ID && process.env.WORKBUDDY_CLIENT_SECRET)
    if (!configured) {
      throw new BadRequestException(
        `${provider} 登录尚未配置平台凭证，请在 server/.env 中设置 AppID/Secret 后启用`,
      )
    }
    // 凭证就绪后在此完成 code -> access_token -> 用户信息 -> 建账号/登录
    throw new BadRequestException(`${provider} 登录回调尚未实现，请完成平台应用配置`)
  }

  /** 同一接收方的验证码请求频率限制 */
  private async assertOtpRateLimit(channel: 'email' | 'phone', recipient: string): Promise<void> {
    const since = new Date(Date.now() - OTP_RATE_WINDOW_MS)
    const count = await this.prisma.verificationCode.count({
      where: { channel, recipient, createdAt: { gte: since } },
    })
    if (count >= OTP_RATE_LIMIT) {
      throw new HttpException('验证码请求过于频繁，请 1 分钟后再试', HttpStatus.TOO_MANY_REQUESTS)
    }
  }
}

/** 账号不存在时用于消耗等量时间的固定哈希（对无效密码的固定 bcrypt 结果） */
const DUMMY_HASH = '$2a$10$Addzt0kpknfItAOZttBgD.AWesxK/sbvgDcJ4rtRVLkiw.SzdD6Se'

/** 定长安全比较，避免通过比较耗时推断验证码 */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/** 验证码摘要：库里不存明文 */
function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex')
}
