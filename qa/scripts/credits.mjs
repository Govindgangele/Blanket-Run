import {existsSync,readFileSync,writeFileSync} from 'node:fs'
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const rows=new Map(),pending=[]
for(const part of ['domain','api','web','infra','qa']){
  const path=new URL('../../'+part+'/package-lock.json',import.meta.url)
  if(!existsSync(path)){pending.push(part);continue}
  const packages=read(path).packages
  const deps={...packages[''].dependencies,...packages[''].devDependencies}
  for(const [key,p] of Object.entries(packages)){
    if(!key||p.link)continue
    const name=p.name??key.split('node_modules/').pop(), id=name+'@'+p.version
    const use=part+(deps[name]?' direct':' transitive')
    if(!rows.has(id))rows.set(id,{id,name,version:p.version,license:p.license??'Review upstream',use:new Set()})
    rows.get(id).use.add(use)
  }
}
const header=[
  '# Dependencies and assets','',
  'The v4 fixtures, names, locations and quantities are fictional. No operational shelter data, weather feed or personal records are used by the platform. The team supplied the v4 test matrix. The infrastructure and QA code use Node 24 and the AWS CLI v2. No external library source was edited by Member D. Preserve applicable upstream notices in distributed builds.','',
  'Local verification used [DynamoDB Local 3.3.2](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) under the Amazon DynamoDB Local License Agreement, [OpenJDK 21](https://openjdk.org/projects/jdk/21/) under GPL v2 with the Classpath Exception, [cfn-lint 1.64.0](https://pypi.org/project/cfn-lint/1.64.0/) under MIT-0 and [Node.js 24.24.0](https://nodejs.org/) under its MIT and bundled third-party licenses. These tools are unmodified and their binaries are not redistributed. The optional live CLI steps require [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html).','',
  'Run node qa/scripts/credits.mjs on the integrated revision. Check licenses, notices, media, fonts and templates manually with each owner before publication. Missing package manifests at generation time — '+(pending.join(', ')||'none')+'.','',
  '| Package and source | Version | License from lock | Use |','|---|---|---|---|'
]
for(const p of [...rows.values()].sort((a,b)=>a.id.localeCompare(b.id))){
  header.push('| ['+p.name+'](https://www.npmjs.com/package/'+p.name+'/v/'+p.version+') | '+p.version+' | '+p.license+' | '+[...p.use].join(', ')+' |')
}
writeFileSync(new URL('../../docs/CREDITS.md',import.meta.url),header.join('\n')+'\n')
