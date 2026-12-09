import tls from 'node:tls'

// Minimal SMTP client for Gmail (smtp.gmail.com:465, implicit TLS, XOAUTH2). Used for "normal" group sends:
// the envelope (RCPT TO) holds ONE recipient while the headers show everybody's To / Cc, which the Gmail API
// cannot do (it always delivers to every address in the headers).

const HOST = 'smtp.gmail.com'
const PORT = 465
const TIMEOUT_MS = 30_000

export class SmtpError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

/** Reads SMTP replies (multi-line aware) from a socket, one per await. */
function replyReader(socket) {
  let buffer = ''
  const queue = []
  const waiters = []
  let failure = null
  const push = (r) => (waiters.length ? waiters.shift().resolve(r) : queue.push(r))
  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8')
    let lines = []
    let idx
    while ((idx = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      lines.push(line)
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
        push({ code: Number(line.slice(0, 3)), text: lines.join('\n') })
        lines = []
      }
    }
    if (lines.length) buffer = `${lines.join('\r\n')}\r\n${buffer}`
  })
  const fail = (err) => {
    failure = err
    while (waiters.length) waiters.shift().reject(err)
  }
  socket.on('error', (e) => fail(new SmtpError(`SMTP connection error: ${e.message}`, 'SMTP_NETWORK')))
  socket.on('close', () => fail(new SmtpError('SMTP connection closed', 'SMTP_NETWORK')))
  return () =>
    queue.length
      ? Promise.resolve(queue.shift())
      : failure
        ? Promise.reject(failure)
        : new Promise((resolve, reject) => waiters.push({ resolve, reject }))
}

/** Dot-stuffing and CRLF line endings for the DATA section. */
export function toSmtpData(raw) {
  return `${String(raw).replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..').replace(/(\r\n)?$/, '\r\n')}.\r\n`
}

/**
 * Opens one authenticated session, sends every message, closes it.
 * messages: [{ to: 'one@recipient', raw: '<full MIME>' }]. Returns [{ ok, error? }] in the same order.
 */
export async function smtpSendAll({ user, accessToken, messages }) {
  const socket = tls.connect({ host: HOST, port: PORT, servername: HOST })
  socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('timeout')))
  const next = replyReader(socket)
  const cmd = async (line, expect) => {
    if (line !== null) socket.write(`${line}\r\n`)
    const r = await next()
    if (!expect.includes(r.code)) throw new SmtpError(`SMTP ${r.code}: ${r.text.split('\n').pop().slice(4, 200)}`, r.code >= 500 ? 'SMTP_REJECTED' : 'SMTP_FAILED')
    return r
  }
  try {
    await cmd(null, [220])
    await cmd('EHLO mailpulse', [250])
    const xoauth = Buffer.from(`user=${user}\x01auth=Bearer ${accessToken}\x01\x01`).toString('base64')
    socket.write(`AUTH XOAUTH2 ${xoauth}\r\n`)
    const auth = await next()
    if (auth.code === 334) {
      socket.write('\r\n') // Gmail sends the error details as a 334 challenge; an empty line ends it
      const fin = await next()
      throw new SmtpError(`Gmail refused the login (${fin.code})`, 'SMTP_AUTH')
    }
    if (auth.code !== 235) throw new SmtpError(`Gmail refused the login (${auth.code})`, 'SMTP_AUTH')

    const results = []
    for (const m of messages) {
      try {
        await cmd(`MAIL FROM:<${user}>`, [250])
        await cmd(`RCPT TO:<${m.to}>`, [250, 251])
        await cmd('DATA', [354])
        socket.write(toSmtpData(m.raw))
        await cmd(null, [250])
        results.push({ ok: true })
      } catch (err) {
        if (err.code === 'SMTP_NETWORK') throw err
        results.push({ ok: false, error: err.message })
        await cmd('RSET', [250]).catch(() => {})
      }
    }
    socket.write('QUIT\r\n')
    return results
  } finally {
    socket.end()
  }
}

/** Indirection so tests can replace the network transport. */
export const smtpTransport = { sendAll: smtpSendAll }
