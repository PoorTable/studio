// The Node that comes inside the app, from nodejs.org.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const VERSION = '24.24.0'
/** From https://nodejs.org/dist/v24.24.0/SHASUMS256.txt. Change them together with the version. */
const SUMS: Record<string, string> = {
  'darwin-arm64': 'b44dda7ea8b483f634fc68905757ce3f75f20a52467d748a12dfc364eb605960',
  'darwin-x64': '9f749d88dc6e897408052afabe47634f9543b3f79a1e019324cbc8adba4c4862',
  'linux-arm64': '1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31',
  'linux-x64': 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17',
}

/** Puts Node and its npm into `target`. Keeps the download in `cache`, and checks it every time. */
export async function putNode(target: string, cache: string, system: string): Promise<void> {
  const sum = SUMS[system]
  if (!sum) throw new Error(`There's no Node for ${system} here. Choose ${Object.keys(SUMS).join(', ')}.`)
  const name = `node-v${VERSION}-${system}`
  const archive = join(cache, `${name}.tar.xz`)
  await mkdir(cache, { recursive: true })
  const isRight = async () => createHash('sha256').update(await readFile(archive).catch(() => '')).digest('hex') === sum
  if (!await isRight()) {
    const answer = await fetch(`https://nodejs.org/dist/v${VERSION}/${name}.tar.xz`)
    if (!answer.ok) throw new Error(`nodejs.org answered ${answer.status} for ${name}.`)
    await writeFile(archive, await answer.bytes())
    if (!await isRight()) {
      await rm(archive)
      throw new Error(`The Node from nodejs.org isn't the one that Studio expects: ${name} has another checksum.`)
    }
  }
  const unpacked = join(cache, name)
  await rm(unpacked, { recursive: true, force: true })
  execFileSync('tar', ['-xf', archive, '-C', cache])
  // What compiles programs, the manuals and corepack stay out.
  await mkdir(join(target, 'bin'), { recursive: true })
  for (const part of ['LICENSE', 'bin/node', 'lib/node_modules/npm']) await cp(join(unpacked, part), join(target, part), { recursive: true, verbatimSymlinks: true })
  for (const tool of ['npm', 'npx']) await symlink(`../lib/node_modules/npm/bin/${tool}-cli.js`, join(target, 'bin', tool))
  await rm(unpacked, { recursive: true })
}
