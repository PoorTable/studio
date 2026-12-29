import { createHash } from 'node:crypto'

// The style is part of this page, because the style sheet is only for a browser that got in.
const STYLE = 'body{margin:0;min-height:100vh;display:grid;place-content:center;gap:12px;padding:24px;background:#f1f1ed;color:#19191b;font:17px/1.5 "Helvetica Neue",Arial,sans-serif}h1{margin:0;font-size:30px;line-height:1.1;letter-spacing:-.02em}p{margin:0;max-width:34em}code{background:#fff;border-radius:6px;padding:2px 7px}'

export const STYLE_HASH = `sha256-${createHash('sha256').update(STYLE).digest('base64')}`

/** What someone sees who opens an old address. */
export function refusalPage(message: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Studio</title><style>${STYLE}</style></head>
<body><h1>Studio can't show this page here</h1><p>${message.replace(/[&<>]/g, (sign) => `&#${sign.charCodeAt(0)};`)}</p><p>If Studio is still running, go back to the page it opened. Otherwise start it again in your terminal with <code>studio</code>. It then opens a new page, and your apps are still there.</p></body></html>`
}
