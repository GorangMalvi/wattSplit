import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
// The app's version (also the Android versionName): the update check compares
// it with the latest GitHub release.
const { version: appVersion } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'))

// Content-Security-Policy for the web build: scripts only from this site, and
// network calls only to the API, Supabase and GitHub (update check). The
// Android builds skip it: Capacitor's WebView loads its own bridge script.
function contentSecurityPolicy(mode, env) {
  const origin = (url) => {
    try {
      return new URL(url).origin
    } catch {
      return null
    }
  }
  const api = origin(env.VITE_API_URL || '')
  const supabase = origin(env.VITE_SUPABASE_URL || env.SUPABASE_URL || '')
  const connect = ["'self'", api, supabase, supabase && supabase.replace(/^http/, 'ws'), 'https://api.github.com']
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect.filter(Boolean).join(' ')}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'wattsplit-csp',
    apply: 'build',
    transformIndexHtml() {
      if (mode === 'android' || mode === 'play') return undefined
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }]
    },
  }
}

export default defineConfig(({ mode }) => {
  // Supabase settings live in the repo-root .env shared with the backend (or in
  // build args under Docker). Only the public URL and anon key reach the bundle.
  const env = loadEnv(mode, '..', '')

  // The Android app has no /api proxy, so it calls the deployed backend directly.
  // mode 'play' is the Google Play build: the same app without the GitHub update banner.
  const mobileDefines = {
    'import.meta.env.VITE_PLAY_STORE': JSON.stringify(mode === 'play'),
  }
  if (mode === 'android' || mode === 'play') {
    const apiUrl = (env.MOBILE_API_URL || '').replace(/\/$/, '')
    if (!apiUrl.startsWith('https://')) {
      throw new Error('Set MOBILE_API_URL in .env to the deployed backend, e.g. https://wattsplit-api.onrender.com/api')
    }
    mobileDefines['import.meta.env.VITE_API_URL'] = JSON.stringify(apiUrl)
  }

  return {
    plugins: [react(), contentSecurityPolicy(mode, env)],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    define: {
      ...mobileDefines,
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(
        env.VITE_SUPABASE_URL || env.SUPABASE_URL || ''
      ),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(
        env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || ''
      ),
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          // npm run local points this at its own backend (API_PROXY_TARGET).
          target: env.API_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  }
})
