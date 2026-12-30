// Looks into the windows of an app that `try-app` started, over pipes that only the two of them have.
import { spawn, type ChildProcess } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import type { Readable, Writable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'

export interface Target { targetId: string; type: string; url: string; title: string }

export interface Page {
  /** The value of an expression in the page. */
  read<T>(expression: string): Promise<T>
  /** Clicks where the element is, as a person does. */
  click(selector: string): Promise<void>
  picture(file: string, width?: number, height?: number): Promise<void>
  send(method: string, params?: object): Promise<any>
}

export function startWatched(program: string, args: string[], env: NodeJS.ProcessEnv, cwd: string) {
  const child: ChildProcess = spawn(program, ['--remote-debugging-pipe', ...args], { env, cwd, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] })
  const [input, output] = [child.stdio[3] as Writable, child.stdio[4] as Readable]
  const answers = new Map<number, { resolve(value: any): void; reject(error: Error): void }>()
  const says = { all: '' }
  for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding('utf8').on('data', (text: string) => { says.all += text })
  input.on('error', () => {})
  const ended = new Promise<number | string | null>((resolve) => child.once('exit', (code, signal) => {
    resolve(code ?? signal)
    for (const { reject } of answers.values()) reject(new Error(`The app has ended. It printed: ${says.all}`))
  }))
  let rest = ''
  output.setEncoding('utf8').on('data', (text: string) => {
    const parts = (rest + text).split('\0')
    rest = parts.pop()!
    for (const { id, result, error } of parts.map((part) => JSON.parse(part))) {
      if (error) answers.get(id)?.reject(new Error(error.message))
      else answers.get(id)?.resolve(result)
      answers.delete(id)
    }
  })
  let count = 0
  const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) return reject(new Error(`The app has ended. It printed: ${says.all}`))
    const id = ++count
    answers.set(id, { resolve, reject })
    setTimeout(() => {
      if (answers.delete(id)) reject(new Error(`The app didn't answer to ${method}. It printed: ${says.all}`))
    }, 30_000).unref()
    input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`)
  })

  const targets = async (): Promise<Target[]> => (await send('Target.getTargets')).targetInfos
  const target = async (fits: (target: Target) => boolean, what: string): Promise<Target> => {
    for (const end = performance.now() + 30_000; performance.now() < end; await wait(100)) {
      const found = (await targets()).find((each) => each.type === 'page' && fits(each))
      if (found) return found
    }
    throw new Error(`There was no window with ${what}. There were: ${(await targets()).map(({ url }) => url).join(', ')}. The app printed: ${says.all}`)
  }

  async function page({ targetId }: Target): Promise<Page> {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const own = (method: string, params?: object) => send(method, params, sessionId)
    const read = async (expression: string) => {
      const { result, exceptionDetails } = await own('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: false })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    }
    return {
      read,
      async click(selector) {
        // The page may still be scrolling or growing, and then the click would land next to it.
        const place = () => read(`(() => {
          const each = document.querySelector(${JSON.stringify(selector)})
          each.scrollIntoView({ block: 'center', behavior: 'instant' })
          const { x, y, width, height } = each.getBoundingClientRect()
          const middle = [x + width / 2, y + height / 2]
          return { middle, isOnTop: each.contains(document.elementFromPoint(...middle)) }
        })()`)
        const [x, y] = await until(async () => {
          const before = await place()
          await wait(100)
          const { middle, isOnTop } = await place()
          if (!isOnTop || String(middle) !== String(before.middle)) throw new Error(`${selector} doesn't stand still, or something covers it.`)
          return middle
        })
        for (const type of ['mousePressed', 'mouseReleased']) await own('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      },
      async picture(file, width = 1360, height = 860) {
        await own('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false })
        await wait(300)
        const { data } = await own('Page.captureScreenshot', { format: 'png' })
        await writeFile(file, Buffer.from(data, 'base64'))
        await own('Emulation.clearDeviceMetricsOverride')
      },
      send: own,
    }
  }
  return { child, ended, says, targets, target, page }
}

/** Asks until `works` doesn't throw any more. */
export async function until<T>(works: () => Promise<T> | T, limitMs = 30_000): Promise<T> {
  for (const end = performance.now() + limitMs; ; await wait(100)) {
    try {
      return await works()
    } catch (error) {
      if (performance.now() > end) throw error
    }
  }
}
