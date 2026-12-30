// Loaded into Studio and its helpers by the slow test. Notes every connection that they open: when, and to where.
// Jobs don't get it. They reach the network only through a proxy that runs in one of these processes.
const { appendFileSync } = require('node:fs')
const net = require('node:net')

const { connect } = net.Socket.prototype
net.Socket.prototype.connect = function (...given) {
  // Node's own callers hand over a list that holds the options.
  const [first, second] = Array.isArray(given[0]) ? given[0] : given
  const { host, port, path } = typeof first === 'object' && first !== null ? first : { port: first, host: typeof second === 'string' ? second : undefined }
  if (!path) appendFileSync(process.env.STUDIO_TEST_CONNECTIONS, `${Date.now()} ${host ?? 'localhost'} ${port}\n`)
  return connect.apply(this, given)
}
