import { useMemo, useState } from 'react'
import { createApi } from './api'
import { Console } from './Console'

const people = {W:'Warehouse',N:'North Shelter',R:'River Shelter',V01:'Volunteer 01',V02:'Volunteer 02'}
const scenes = {waiting:'Waiting',reserved:'Reserved',claimed:'Claimed',picked:'Picked up',
  review:'Needs review',rerouted:'Rerouted',acknowledged:'Acknowledged',delivered:'Delivered'}

export function Demo() {
  const [as,user] = useState('W')
  const [scene,step] = useState('review')
  const api = useMemo(()=>createApi({
    fixtureUrl: path => 'http://127.0.0.1:4100/api' + path + '?' + new URLSearchParams({scene,as}),
  },()=>{}),[as,scene])
  return <Console key={as+scene} api={api} example={scene} controls={<div className="sample">
    <strong>Synthetic · Read only</strong>
    <select value={as} aria-label="Sample account" onChange={e=>user(e.target.value)}>
      {Object.entries(people).map(([key,name])=><option value={key} key={key}>{name}</option>)}
    </select>
    <select value={scene} aria-label="Sample scene" onChange={e=>step(e.target.value)}>
      {Object.entries(scenes).map(([key,name])=><option value={key} key={key}>{name}</option>)}
    </select>
  </div>}/>
}
