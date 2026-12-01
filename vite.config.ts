import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const port = Number(process.env.PORT) || 5188
// 默认只监听本机回环，避免把开发服务器暴露到局域网
const host = process.env.HOST || '127.0.0.1'

export default defineConfig({
  plugins: [react()],
  // strictPort：端口被占用时直接报错，而不是悄悄换端口导致访问到旧地址
  server: { host, port, strictPort: true },
  preview: { host, port, strictPort: true },
})
