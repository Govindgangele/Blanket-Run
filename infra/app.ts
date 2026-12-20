import { checkHandler } from './entrypoint.ts'
import { App } from 'aws-cdk-lib'
import { DemoStack } from './stack.ts'
import { readFileSync, lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function inspect(path:string) {
  const url = new URL('../'+path,import.meta.url)
  if (!lstatSync(url).isFile()) throw new Error('Expected a file for '+path)
  const code = readFileSync(url,'utf8')
  if (!code.trim() || code.includes('BOUNDARY_STUB')) throw new Error('Missing real implementation for '+path)
  return code
}
inspect('domain/index.ts')
for (const id of ['http','sweep']) {
  const path = 'api/dist/'+id+'.mjs'
  checkHandler(inspect(path),path)
}
const app = new App()
new DemoStack(app,fileURLToPath(new URL('../api/dist',import.meta.url)))
app.synth()
