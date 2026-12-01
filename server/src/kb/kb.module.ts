import { Module } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { KbController } from './kb.controller'
import { KbService } from './kb.service'

@Module({
  controllers: [KbController],
  providers: [KbService, PrismaService],
  exports: [KbService],
})
export class KbModule {}
