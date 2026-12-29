// What the window shows while there is no page: when Studio starts, stops, or has stopped by itself.
import { createHash } from 'node:crypto'

export const STATUS_SCHEME = 'studio-app'
export const STATUS = `${STATUS_SCHEME}://status/`
/** Where the button leads. Nothing is there: the window starts the engine instead of going. */
export const AGAIN = `${STATUS_SCHEME}://again/`

export interface Status { title: string; text?: string; button?: string; isBusy?: boolean }

const STYLE = `@font-face{font-family:"Instrument Sans";font-weight:400 700;src:url("${STATUS}font.woff2") format("woff2")}
body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;box-sizing:border-box;background:#fff;color:#19191b;font:16px/1.5 "Instrument Sans","Helvetica Neue",Arial,sans-serif;text-align:center;-webkit-app-region:drag;user-select:none}
svg{width:52px;height:52px;margin-bottom:6px}h1{margin:0;font-size:26px;line-height:1.15;letter-spacing:-.02em;font-weight:600}
p{margin:0;max-width:34em;color:#575752;white-space:pre-line;overflow-wrap:anywhere;user-select:text;-webkit-app-region:no-drag}
.button{margin-top:8px;padding:11px 20px;border-radius:13px;background:#19191b;color:#fff;font-weight:600;text-decoration:none;-webkit-app-region:no-drag}.button:focus-visible{outline:3px solid #dd4a1b;outline-offset:2px}
@media(prefers-reduced-motion:no-preference){.busy .front{animation:move 1.6s ease-in-out infinite alternate}@keyframes move{to{transform:translate(-2.5px,-2.5px)}}}`

export const STATUS_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': `default-src 'none'; style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'; font-src ${STATUS_SCHEME}:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
}

const MARK = '<svg viewBox="0 0 26 26" aria-hidden="true"><rect x="1" y="1" width="16" height="16" rx="5" fill="#19191b"/><g class="front"><rect x="9" y="9" width="16" height="16" rx="5" fill="#ff6a3d"/><rect x="9" y="9" width="8" height="8" rx="2.5" fill="#fff"/></g></svg>'

/** `text` can hold anything, such as a message with a path in it. */
export function statusPage({ title, text, button, isBusy }: Status): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Studio</title><style>${STYLE}</style></head>
<body${isBusy ? ' class="busy"' : ''}>${MARK}<h1>${escaped(title)}</h1>${text ? `<p role="status">${escaped(text)}</p>` : ''}${button ? `<a class="button" href="${AGAIN}">${escaped(button)}</a>` : ''}</body></html>`
}

const escaped = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)
