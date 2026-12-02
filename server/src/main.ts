import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { Logger, ValidationPipe } from '@nestjs/common'
import { loadEnvFile } from './env'
import { AppModule } from './app.module'
import { corsOrigins, serverHost, serverPort } from './config'

async function bootstrap() {
  const logger = new Logger('Bootstrap')
  // 必须在读取任何 process.env 之前加载，否则配置全部落空
  loadEnvFile()
  const app = await NestFactory.create(AppModule)

  app.enableCors({
    origin: corsOrigins(),
    credentials: true,
  })
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))
  app.setGlobalPrefix('api')
  // 让 Prisma 等资源在进程退出时正常释放
  app.enableShutdownHooks()

  const port = serverPort()
  const host = serverHost()
  await app.listen(port, host)
  logger.log(`智能客服后端已启动：http://${host}:${port}/api`)
}

void bootstrap()
