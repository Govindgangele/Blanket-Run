import { build } from 'vite'
import { checkBuildSettings } from '../src/config.ts'

// Check the exact settings Vite resolved for this build, without logging their values.
await build({plugins:[{
  name:'blanket-run-live',
  configResolved(config) {
    checkBuildSettings(config.env,true)
  },
}]})
