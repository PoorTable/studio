#!/usr/bin/env node
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 5)) {
  console.error(`Studio needs Node 24.5 or newer. This is ${process.versions.node}.`)
  process.exitCode = 2
} else {
  await import('@studio/cli/src/main.js')
}
