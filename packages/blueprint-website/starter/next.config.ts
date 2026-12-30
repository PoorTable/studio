import type { NextConfig } from 'next'

// Next.js sends usage data unless this is set.
process.env.NEXT_TELEMETRY_DISABLED = '1'

const isDev = process.env.NODE_ENV === 'development'

// `next dev` asks this server whether there's a newer version. Nothing answers here, so it stays quiet.
if (isDev) process.env.npm_config_registry = 'http://127.0.0.1:9/'

/** Studio sets this when it shows the site in a frame of its own page. Without it, no page can frame the site. */
const isPreview = process.env.STUDIO_PREVIEW === '1'

/** The browser may load and send things here only, so nothing on a page can reach another server. */
const contentSecurityPolicy = [
  "default-src 'self'",
  // Next.js puts small scripts into its pages. In development it also needs eval.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${isPreview ? 'http://localhost:* http://127.0.0.1:*' : "'none'"}`,
].join('; ')

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // Otherwise a package-lock.json in a folder above this one makes Next.js start from there.
  turbopack: { root: import.meta.dirname },
  // For places where the system doesn't tell programs about changed files, such as containers.
  watchOptions: { pollIntervalMs: Number(process.env.WATCHPACK_POLLING) || undefined },
  // AGENTS.md is written by hand, and versions change only when you change them.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }]
  },
}

export default config
