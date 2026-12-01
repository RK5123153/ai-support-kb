const http = require('http')
http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    const parsed = JSON.parse(body || '{}')
    const q = (parsed.messages || []).filter((m) => m.role === 'user').pop()?.content || ''
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
    for (const c of ['根据', '知识库资料', `（检索命中：${q.includes('【知识库资料】') ? '是' : '否'}）`, '，这是模拟回答。']) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
    }
    res.write('data: [DONE]\n\n'); res.end()
  })
}).listen(3999, '127.0.0.1', () => console.log('mock-llm on 3999'))
