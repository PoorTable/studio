/** What the one-time address shows for a moment. Its script keeps the secret for this address only, and goes on to the page. */
export function entryPage(secret: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Studio</title><meta name="studio-secret" content="${secret}"><link rel="stylesheet" href="/page/style.css"><script type="module" src="/page/enter.ts"></script></head>
<body><p class="opening">Opening Studio<span class="late">If this stays here, your browser may not keep cookies and data for this address. Allow that, and open the newest address that your terminal shows.</span></p></body></html>`
}
