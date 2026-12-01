import { IsEmail, IsIn, IsOptional, IsString, Length, MinLength } from 'class-validator'

export class RegisterDto {
  @IsEmail()
  email: string

  @IsString()
  @MinLength(6)
  password: string

  @IsOptional()
  @IsString()
  displayName?: string
}

export class LoginDto {
  @IsEmail()
  email: string

  @IsString()
  password: string
}

export class SendCodeDto {
  @IsIn(['email', 'phone'])
  channel: 'email' | 'phone'

  @IsString()
  recipient: string
}

export class VerifyCodeDto {
  @IsIn(['email', 'phone'])
  channel: 'email' | 'phone'

  @IsString()
  verificationId: string

  @IsString()
  @Length(6, 6, { message: '验证码为 6 位数字' })
  token: string

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string
}

export class OAuthCallbackDto {
  @IsString()
  code: string
}
