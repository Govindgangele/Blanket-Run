import {parse} from 'acorn'
import {isBuiltin} from 'node:module'

// Inspect syntax without executing arbitrary module initialization or opening AWS connections.
export function checkHandler(code:string,path:string) {
  if(!code.trim()||code.includes('BOUNDARY_STUB'))throw Error('Refusing stub or empty bundle '+path)
  const ast=parse(code,{ecmaVersion:'latest',sourceType:'module'})
  let found=false
  for(const node of ast.body){
    if(node.type==='ImportDeclaration'||node.type==='ExportAllDeclaration'||node.type==='ExportNamedDeclaration'){
      const name=node.source?.value
      if(typeof name==='string'&&!isBuiltin(name)&&!name.startsWith('@aws-sdk/'))
        throw Error('Bundle external dependencies before deployment: '+path)
    }
    if(node.type!=='ExportNamedDeclaration')continue
    const dec=node.declaration
    if(dec?.type==='FunctionDeclaration'&&dec.id?.name==='handler')found=true
    if(dec?.type==='VariableDeclaration'&&dec.declarations.some(x=>x.id.type==='Identifier'&&x.id.name==='handler'))found=true
    if(node.specifiers.some(x=>x.exported.type==='Identifier'&&x.exported.name==='handler'))found=true
  }
  if(!found)throw Error('Missing named handler export in '+path)
}
