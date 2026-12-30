import { useState } from 'preact/hooks'
import { html } from './html.ts'

/**
 * A generated website in a frame. It runs its own code at its own address, which the browser keeps apart from this page.
 * The frame can't open windows or lead this page elsewhere. The server checks that the address is never this page's own.
 */
export function Site({ address, title }: { address: string; title: string }) {
  const [loaded, setLoaded] = useState('')
  return html`
    <div class="browser">
      <${Bar} address=${address} />
      <div class="site">
        ${loaded !== address && html`<p class="loading" role="status">Loading the site</p>`}
        <iframe key=${address} src=${address} title=${title} sandbox="allow-scripts allow-forms allow-same-origin" referrerpolicy="no-referrer" onLoad=${() => setLoaded(address)}></iframe>
      </div>
    </div>`
}

export function NoSite({ title, text }: { title: string; text: string }) {
  return html`<div class="browser"><${Bar} address="" /><div class="site nothing"><h2>${title}</h2><p>${text}</p></div></div>`
}

function Bar({ address }: { address: string }) {
  // The site can lead its own frame elsewhere on this computer, and nobody tells this page. So it says no more than it knows.
  const { hostname } = address ? new URL(address) : { hostname: '' }
  return html`<div class="bar" aria-hidden="true"><span class="dots"><i></i><i></i><i></i></span><span class="address">${hostname}</span></div>`
}
