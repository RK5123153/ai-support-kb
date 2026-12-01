const BASE = 'http://127.0.0.1:3011/api'
let token = '', ok = 0, fail = 0
const check = (l, c, e = '') => { c ? (ok++, console.log(`  PASS  ${l}`)) : (fail++, console.log(`  FAIL  ${l} ${e}`)) }
async function api(path, { method = 'GET', body, raw } = {}) {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  let payload
  if (raw) payload = raw
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload })
  const t = await res.text(); let p = null
  try { p = t ? JSON.parse(t) : null } catch { p = t }
  return { status: res.status, body: p }
}
async function main() {
  const email = `e2e_${Date.now()}@test.com`
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'test123456' } })
  check('注册成功', reg.status === 201 || reg.status === 200, `status=${reg.status}`)
  token = reg.body?.token || ''
  const form = new FormData()
  const text = '产品优势\n\n响应速度快。\n\n售后申请流程：联系客服提交工单，7 个工作日处理完成。'
  form.append('file', new Blob([text], { type: 'text/plain' }), '产品说明.txt')
  form.append('text', text)
  const up = await api('/kb/upload', { method: 'POST', raw: form })
  check('上传成功', up.status === 201 || up.status === 200, `status=${up.status} ${JSON.stringify(up.body)}`)
  check('中文文件名正确', up.body?.name === '产品说明.txt', up.body?.name)
  const res = await fetch(`${BASE}/chat/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ question: '售后申请流程是什么？', history: [], config: { mode: 'builtin' } }) })
  check('SSE 200', res.status === 200)
  const t = await res.text()
  const evs = t.split('\n\n').filter(f => f.trim().startsWith('data:')).map(f => { try { return JSON.parse(f.slice(5).trim()) } catch { return null } }).filter(Boolean)
  const done = evs.find(e => e.done)
  check('无 error 事件', !evs.find(e => e.error), JSON.stringify(evs.find(e => e.error)))
  check('流式增量正常', evs.filter(e => e.delta).map(e => e.delta).join('') === '根据知识库资料（检索命中：是），这是模拟回答。', evs.filter(e=>e.delta).map(e=>e.delta).join(''))
  check('done 带来源', (done?.sources || []).length > 0)
  const convs = await api('/chat/conversations')
  check('只建了 1 个会话', (convs.body || []).length === 1, `count=${convs.body?.length}`)
  const msgs = await api(`/chat/conversations/${done.conversationId}/messages`)
  check('恰好 2 条消息（无重复）', (msgs.body || []).length === 2, `count=${msgs.body?.length}`)
  console.log(`\n===== 结果：${ok} 通过 / ${fail} 失败 =====`)
  process.exit(fail === 0 ? 0 : 1)
}
main().catch((e) => { console.error('异常：', e); process.exit(1) })
