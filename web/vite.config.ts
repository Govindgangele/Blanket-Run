import { defineConfig } from 'vite'
import { checkBuildSettings } from './src/config.ts'

export default defineConfig({
  plugins: [{
    name: 'blanket-run-production',
    apply: 'build',
    configResolved(config) {
      if (!config.isProduction || config.env.DEV) throw new Error('Builds require production mode.')
      if (config.build.write) checkBuildSettings(config.env, false)
    },
    generateBundle(_,bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type!=='chunk') continue
        if (Object.keys(output.modules).some(id=>id.endsWith('/src/Demo.tsx') || id.includes('/tests/ConsoleFixture.')))
          throw new Error('Practice or test code found in production build.')
      }
    },
  }],
  build: {
    license: { fileName: 'THIRD_PARTY_LICENSES.md' },
  },
})
