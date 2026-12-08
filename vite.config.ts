import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const require = createRequire(import.meta.url)
const fontPath = require.resolve('pretendard/dist/web/variable/woff2/PretendardVariable.woff2')
const pdfRoot = dirname(require.resolve('pdfjs-dist/package.json'))
const viewerDirectories = ['cmaps', 'standard_fonts', 'wasm']

function pdfAssets(): Plugin {
  const font = 'pdf-assets/print.woff2'
  const assets = new Map([[font, fontPath], ['pdf-assets/pretendard-license.txt', require.resolve('pretendard/dist/LICENSE.txt')]])
  for (const directory of viewerDirectories) {
    for (const name of readdirSync(join(pdfRoot, directory))) {
      if (!name.startsWith('quickjs')) assets.set(`pdf-assets/${directory}/${name}`, join(pdfRoot, directory, name))
    }
  }
  return {
    name: 'rescue-pdf-assets',
    applyToEnvironment: (environment) => environment.name === 'client',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = assets.get(request.url?.slice(1) ?? '')
        if (!file) return next()
        response.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file === fontPath ? 'font/woff2' : 'application/octet-stream')
        response.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const [fileName, path] of assets) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfAssets(), cloudflare({ configPath: process.env.RESCUE_WRANGLER_CONFIG })],
})
