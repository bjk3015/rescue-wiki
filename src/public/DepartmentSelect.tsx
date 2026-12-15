import { useEffect, useState } from 'react'
import { usePublicData } from './use-public-data'

const key='rescue-equipment-department'
type Department={id:string;name:string;stationName:string}

export function useEquipmentDepartment() {
  const [selected,setSelected]=useState(()=>{
    try{return localStorage.getItem(key)??''}catch{return ''}
  })
  useEffect(()=>{
    const sync=()=>{try{setSelected(localStorage.getItem(key)??'')}catch{setSelected('')}}
    window.addEventListener('storage',sync)
    window.addEventListener('rescue-department-change',sync)
    return()=>{window.removeEventListener('storage',sync);window.removeEventListener('rescue-department-change',sync)}
  },[])
  return selected
}

export function DepartmentSelect() {
  const selected=useEquipmentDepartment()
  const result=usePublicData<{items:Department[]}>('/api/equipment-departments')
  const options=result.status==='ready'?result.data.items:[]
  useEffect(()=>{
    if(result.status==='ready'&&selected&&!options.some(unit=>unit.id===selected)){
      try{localStorage.removeItem(key)}catch{/* Storage may be disabled. */}
      window.dispatchEvent(new Event('rescue-department-change'))
    }
  },[result.status,selected,options])
  return <label className="equipment-department-select">보유 부서
    <select value={options.some(unit=>unit.id===selected)?selected:''} onChange={(event)=>{
      try{if(event.target.value)localStorage.setItem(key,event.target.value);else localStorage.removeItem(key)}catch{/* Selection remains in this page. */}
      window.dispatchEvent(new Event('rescue-department-change'))
    }}><option value="">전체 부서</option>{options.map(unit=><option key={unit.id} value={unit.id}>{unit.stationName} · {unit.name}</option>)}</select>
  </label>
}
