import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Res,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Response } from 'express'
import { existsSync } from 'fs'
import { CurrentUser } from '../auth/current-user.decorator'
import type { CurrentUser as User } from '../auth/current-user.decorator'
import { JwtAuthGuard } from '../auth/jwt-auth.guard'
import { KbService } from './kb.service'

const MAX_FILE_BYTES = 10 * 1024 * 1024

@Controller('kb')
@UseGuards(JwtAuthGuard)
export class KbController {
  constructor(private readonly kb: KbService) {}

  @Get('documents')
  list(@CurrentUser() user: User) {
    return this.kb.list(user.id)
  }

  /**
   * 上传入库：文件与可选的已解析文本一起提交。
   * PDF 无法在服务端解析，前端会先用 pdfjs 取出文本放进 text 字段。
   */
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }))
  upload(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { text?: string },
  ) {
    if (!file) throw new BadRequestException('未收到文件')
    return this.kb.upload(user.id, file, body?.text)
  }

  @Post('import-text')
  importText(
    @CurrentUser() user: User,
    @Body() body: { name: string; text: string },
  ) {
    if (!body?.name || typeof body.text !== 'string') {
      throw new BadRequestException('name 与 text 为必填项')
    }
    return this.kb.importText(user.id, body.name, body.text)
  }

  @Delete('documents/:id')
  remove(@CurrentUser() user: User, @Param('id') id: string) {
    return this.kb.remove(user.id, id)
  }

  @Get('documents/:id/download')
  @HttpCode(200)
  async download(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const file = await this.kb.download(user.id, id)
    if (!existsSync(file.path)) throw new BadRequestException('文件已丢失')
    res.download(file.path, file.name)
  }

  @Post('search')
  search(@CurrentUser() user: User, @Body() body: { query: string }) {
    return this.kb.search(user.id, body?.query || '')
  }
}
