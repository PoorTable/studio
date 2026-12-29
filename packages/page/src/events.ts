import type { Studio } from '@studio/project'
import type { ServerResponse } from 'node:http'
import { cardOf, pageApp } from './view.ts'

/** Work changes state many times a second, and nobody can read that fast. */
const PAUSE_MS = 60

interface Reader { response: ServerResponse; app: string | null; home: boolean; stale: boolean; timer: NodeJS.Timeout | null; full: boolean }

/** Keeps every open page up to date. Each event holds the whole state, so a missed one does no harm. */
export function eventsFor(studio: Studio, port: number) {
  const readers = new Set<Reader>()

  const write = (reader: Reader) => {
    reader.timer = null
    const { response, app } = reader
    if (response.writableNeedDrain) {
      reader.full = true
      response.once('drain', () => {
        reader.full = false
        plan(reader)
      })
      return
    }
    if (reader.home) {
      response.write(message('home', { apps: studio.apps().map((each) => cardOf(each, studio.app(each.id))), defaults: studio.defaults() }))
    }
    if (reader.stale && app !== null) {
      const state = studio.app(app)
      response.write(message('app', state ? pageApp(state, port) : null))
    }
    reader.home = reader.stale = false
  }
  const plan = (reader: Reader) => {
    if (readers.has(reader) && !reader.full) reader.timer ??= setTimeout(write, PAUSE_MS, reader)
  }
  const changed = (id: string | null) => {
    for (const reader of readers) {
      reader.home = true
      if (id === reader.app) reader.stale = true
      plan(reader)
    }
  }
  const stop = studio.onChange(changed)

  return {
    /** Sends the overview, and the state of one app if the page has one open: now, and with every change. */
    follow(response: ServerResponse, app: string | null) {
      response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
      const reader: Reader = { response, app, home: true, stale: true, timer: null, full: false }
      readers.add(reader)
      response.on('close', () => {
        readers.delete(reader)
        if (reader.timer) clearTimeout(reader.timer)
      })
      write(reader)
    },
    /** For what Studio doesn't announce itself, such as new defaults. */
    refresh: () => changed(null),
    close() {
      stop()
      for (const { response } of readers) response.end()
    },
  }
}

function message(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}
