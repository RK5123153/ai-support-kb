import { Module } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { KbModule } from '../kb/kb.module'
import { ChatController } from './chat.controller'
import { ChatService } from './chat.service'
import { LlmService } from './llm.service'

@Module({
  imports: [KbModule],
  controllers: [ChatController],
  providers: [ChatService, LlmService, PrismaService],
})
export class ChatModule {}
