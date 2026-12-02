import { existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 显式加载 server/.env。
 *
 * 背景：NestJS 本身不会读取 .env。之前项目能读到 DATABASE_URL 等变量，
 * 是因为 @prisma/client 在导入时顺带调用了它内部的 dotenv 加载器。
 * 这属于隐式依赖 —— 一旦 Prisma 升级、换驱动或调整导入顺序，
 * 所有环境变量会静默失效，且报错信息与真实原因毫不相干。
 *
 * 这里用 Node 内置的 process.loadEnvFile（Node 20.12+ / 22+）显式加载，
 * 不引入新依赖。语义与 dotenv 一致：已存在的环境变量不会被覆盖。
 */
export function loadEnvFile(): void {
  const envPath = join(process.cwd(), '.env')
  if (!existsSync(envPath)) return

  try {
    process.loadEnvFile(envPath)
  } catch (error) {
    // .env 解析失败不应让整个服务起不来，但必须让人看见
    console.warn(`[env] 加载 ${envPath} 失败：${(error as Error).message}`)
  }
}
