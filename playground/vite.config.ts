import { defineConfig } from 'vite'
import webTracingPlugin from '../src/index'

export default defineConfig({
  plugins: [
    webTracingPlugin({
      appCode: 'playground',
      commitMessageCount: 3,
    }),
  ],
})
