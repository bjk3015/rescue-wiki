import { useEffect, useState, type FormEvent } from 'react'
import { derivePasswordProof } from './password-proof'
import './admin.css'

interface Station { id:string; name:string; salt:string; iterations:number }

export function StaffLogin() {
  const [stations,setStations]=useState<Station[]>([])
  const [stationId,setStationId]=useState('station-jungbu')
  const [password,setPassword]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    fetch('/api/staff-auth/stations',{cache:'no-store',signal:controller.signal}).then(response=>response.json())
      .then((data:Station[])=>{if(!controller.signal.aborted)setStations(data)})
      .catch(()=>{if(!controller.signal.aborted)setMessage('관서 로그인 설정을 불러올 수 없습니다.')})
    return ()=>controller.abort()
  },[])
  async function submit(event:FormEvent) {
    event.preventDefault();setBusy(true);setMessage('')
    try {
      const station=stations.find(item=>item.id===stationId)
      if(!station)throw new Error('관서 로그인 설정을 확인하세요.')
      const proof=await derivePasswordProof(password,station.salt,station.iterations)
      const response=await fetch('/api/staff-auth/login',{method:'POST',cache:'no-store',credentials:'same-origin',
        headers:{'Content-Type':'application/json','X-Rescue-CSRF':'1'},body:JSON.stringify({stationId,proof})})
      const result=await response.json() as {location?:string;error?:string}
      if(!response.ok)throw new Error(result.error??'로그인에 실패했습니다.')
      setPassword('')
      window.location.assign(result.location??'/admin')
    } catch(error) {setMessage((error as Error).message)}
    finally {setBusy(false)}
  }
  return <section className="card staff-login" aria-labelledby="staff-login-title">
    <h1 id="staff-login-title">관리자 로그인</h1>
    <p className="muted">관서 공용 비밀번호로 로그인하세요. 관리자 자료는 인증 후에만 열립니다.</p>
    <form onSubmit={event=>void submit(event)}>
      <label>관서<select value={stationId} onChange={event=>setStationId(event.target.value)} disabled={busy || !stations.length}>
        {stations.length?stations.map(item=><option key={item.id} value={item.id}>{item.name}</option>):<option value="station-jungbu">설정된 관서 없음</option>}
      </select></label>
      <label>공용 비밀번호<input type="password" autoComplete="current-password" value={password}
        onChange={event=>setPassword(event.target.value)} disabled={busy || !stations.length} required /></label>
      <button className="button button-primary" disabled={busy || !stations.length || !password}>{busy?'확인 중…':'로그인'}</button>
    </form>
    {!stations.length&&<p role="status">공용 비밀번호 설정 전입니다. 총괄관리자가 Access로 접속해 먼저 설정해야 합니다.</p>}
    {message&&<p role="alert">{message}</p>}
    <p><a href="/admin/access">총괄관리자·비상 복구용 Access 로그인</a></p>
  </section>
}
