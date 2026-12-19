import { useMemo, useState } from 'react'
import { createApi } from './api'
import { Console } from './Console'
import { names, type Mutation } from './commands'
import { Notice } from './ui'

const people = {W:'Warehouse',N:'North Shelter',R:'River Shelter',V01:'Volunteer 01',V02:'Volunteer 02'}
const scenes = {waiting:'Waiting',reserved:'Reserved',claimed:'Claimed',picked:'Picked up',
  review:'Needs review',rerouted:'Rerouted',acknowledged:'Acknowledged',delivered:'Delivered'}
const examples:Partial<Record<Mutation['op'],keyof typeof scenes>>={
  allocate:'reserved',claim:'claimed',unclaim:'reserved',pickup:'picked',release:'waiting',
}

export function Demo() {
  const [as,user] = useState('W')
  const [scene,step] = useState('review')
  const [action,practice] = useState<Mutation['op']>()
  const next=action && examples[action]
  const api = useMemo(()=>createApi({
    fixtureUrl: path => 'http://127.0.0.1:4100/api' + path + '?' + new URLSearchParams({scene,as}),
  },()=>{}),[as,scene])
  return <Console key={as+scene} api={api} example={scene} practice={c=>{
    practice(c.op)
    window.scrollTo(0,0)
  }} feedback={action && <Notice><strong>{names[action]} · Practice complete</strong>
    This sample is read-only. No changes were sent or saved.
    {next && <button onClick={()=>{
      practice(undefined)
      step(next)
      if (action==='claim') user('V01')
    }}>View {scenes[next]} sample{action==='claim'?' as Volunteer 01':''}</button>}
    <button className="plain" onClick={()=>practice(undefined)}>Dismiss</button>
  </Notice>} controls={<div className="sample">
    <strong>Synthetic · Practice</strong>
    <select value={as} aria-label="Sample account" onChange={e=>{practice(undefined);user(e.target.value)}}>
      {Object.entries(people).map(([key,name])=><option value={key} key={key}>{name}</option>)}
    </select>
    <select value={scene} aria-label="Sample scene" onChange={e=>{practice(undefined);step(e.target.value)}}>
      {Object.entries(scenes).map(([key,name])=><option value={key} key={key}>{name}</option>)}
    </select>
  </div>}/>
}
