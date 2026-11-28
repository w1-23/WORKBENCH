// SPDX-License-Identifier: AGPL-3.0-only
import {resolve} from 'node:path'
import {defineConfig} from 'vite'
import upstream from './vite.upstream.config.ts'

export default defineConfig({
  ...upstream,
  publicDir: false,
  define: {'process.env.NODE_ENV': JSON.stringify('production')},
  build: {
    emptyOutDir: true,
    lib: {entry: resolve('typography-entry.tsx'), formats: ['es'], fileName: () => 'editor.mjs', cssFileName: 'editor'},
    rollupOptions: {output: {codeSplitting: false}},
  },
})
