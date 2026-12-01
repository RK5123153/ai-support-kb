import { BadRequestException, Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import { AuthService } from './auth.service'
import { CurrentUser } from './current-user.decorator'
import type { CurrentUser as User } from './current-user.decorator'
import { JwtAuthGuard } from './jwt-auth.guard'
import { LoginDto, OAuthCallbackDto, RegisterDto, SendCodeDto, VerifyCodeDto } from './dto'

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto.email, dto.password, dto.displayName)
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.loginWithPassword(dto.email, dto.password)
  }

  @Post('send-code')
  sendCode(@Body() dto: SendCodeDto) {
    return this.auth.sendCode(dto.channel, dto.recipient)
  }

  @Post('verify-code')
  verifyCode(@Body() dto: VerifyCodeDto) {
    return this.auth.verifyCode(dto.channel, dto.verificationId, dto.token, dto.password)
  }

  @Post('oauth/:provider/callback')
  oauthCallback(
    @Param('provider') provider: 'wechat' | 'workbuddy',
    @Body() dto: OAuthCallbackDto,
  ) {
    if (provider !== 'wechat' && provider !== 'workbuddy') {
      throw new BadRequestException('不支持的登录方式')
    }
    return this.auth.oauthCallback(provider, dto.code)
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: User) {
    return { user }
  }
}
