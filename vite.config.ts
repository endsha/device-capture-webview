import { defineConfig, loadEnv } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { pviProxyPlugin, resolvePviConfig } from './vite-plugin-pvi-proxy'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Empty prefix loads server-only vars (PVI_*) — they are NOT exposed to the
  // client bundle, only consumed by the dev proxy middleware below.
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      react(),
      babel({ presets: [reactCompilerPreset()] }),
      pviProxyPlugin(resolvePviConfig(env)),
    ],
  }
})
