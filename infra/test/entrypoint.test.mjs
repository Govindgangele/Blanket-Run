import test from 'node:test'
import assert from 'node:assert/strict'
import {checkHandler} from '../entrypoint.ts'

test('bundled ESM handlers can use function, constant and esbuild alias syntax',()=>{
  for(const source of [
    'export async function handler(event){ return event }',
    'import fs from "node:fs"; export const handler = () => fs',
    'const h = () => 1; export { h as handler }'
  ])assert.doesNotThrow(()=>checkHandler(source,'test.mjs'))
})
test('a comment, a default export, a stub, a sibling chunk or a syntax error cannot pass',()=>{
  for(const source of [
    '// handler','export default function handler(){}','// BOUNDARY_STUB\nexport const handler=()=>1',
    'import "./chunk.js";export const handler=()=>1','export async function handler('
  ])assert.throws(()=>checkHandler(source,'test.mjs'))
})
