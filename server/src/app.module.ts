import { Module } from '@nestjs/common'
import { PrismaService } from './prisma.service'
import { AuthModule } from './auth/auth.module'
import { KbModule } from './kb/kb.module'
import { ChatModule } from './chat/chat.module'

@Module({
  imports: [AuthModule, KbModule, ChatModule],
  providers: [PrismaService],
})
export class AppModule {}
