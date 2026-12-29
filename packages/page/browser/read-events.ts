export interface StudioEvent { event: string; data: any }

/** The events of a stream, one by one. `EventSource` would do this, but it can't send the page's secret. */
export async function* eventsIn(body: ReadableStream<Uint8Array>): AsyncGenerator<StudioEvent> {
  const decoder = new TextDecoder()
  const reader = body.getReader()
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      text += decoder.decode(value, { stream: true })
      const whole = text.split('\n\n')
      text = whole.pop()!
      for (const each of whole) {
        const [event, data] = each.split('\n') as [string, string]
        yield { event: event.slice('event: '.length), data: JSON.parse(data.slice('data: '.length)) }
      }
    }
  } finally {
    reader.releaseLock()
  }
}
