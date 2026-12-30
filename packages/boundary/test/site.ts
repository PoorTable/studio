import { once } from 'node:events'

/** A small website that a job can run: `node -e SITE <port> [address]`. Its WebSocket says everything back. */
export const SITE = `
const { createHash } = require('node:crypto')
require('node:http').createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://site')
  if (pathname === '/echo') return request.pipe(response)
  if (pathname === '/long') return response.setHeader('connection', 'close').end('x'.repeat(searchParams.get('size')))
  if (pathname === '/end') { console.log('good bye'); process.exit(3) }
  response.end('hello')
}).on('upgrade', (request, socket) => {
  const accept = createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n')
  socket.on('error', () => {}).on('data', (frame) => {
    if ((frame[0] & 15) !== 1) return socket.end()
    const text = frame.subarray(6).map((byte, i) => byte ^ frame[2 + i % 4])
    socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]))
  })
}).listen(process.argv[1], process.argv[2] ?? '127.0.0.1')`

/** Says something short over a WebSocket and returns the answer. */
export async function sayTo(url: string, text: string): Promise<string> {
  const socket = new WebSocket(url.replace('http', 'ws'))
  try {
    await once(socket, 'open')
    socket.send(text)
    const [{ data }] = await once(socket, 'message') as [{ data: string }]
    return data
  } finally {
    socket.close()
  }
}
