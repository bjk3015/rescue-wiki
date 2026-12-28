import { readJson } from './admin-data'
import type { AdminIdentity } from './admin-auth'
import { sha256 } from './sha256'

const station = 'station-jungbu'
const cookieName = '__Host-rescue-admin'
const sessionSeconds = 8 * 60 * 60
const attemptsSeconds = 15 * 60
const iterations = 600_000
const encoder = new TextEncoder()

interface Credential { station_id:string; password_salt:string; password_hash:string; iterations:number; version:number }
interface StoredSession { session_hash:string; station_id:string; kind:'shared'|'access'; email:string|null;
  access_sub:string|null; credential_version:number|null; current_version:number|null; expires_at:number }

const nowSeconds = () => Math.floor(Date.now()/1000)
const encode = (bytes:Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const decode = (value:string) => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0))
const random = (length:number) => encode(crypto.getRandomValues(new Uint8Array(length)))
const clearCookie = `${cookieName}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`
const sessionCookie = (value:string) => `${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${sessionSeconds}`

function cookie(request:Request) {
  const value = request.headers.get('Cookie')?.split(';').map(part=>part.trim()).find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1)
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null
}

function response(data:unknown,status=200,cookieValue?:string) {
  const result=Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
  if(cookieValue) result.headers.set('Set-Cookie',cookieValue)
  return result
}

async function derive(password:string,salt:string,rounds:number) {
  const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:decode(salt),iterations:rounds},key,256))
}

async function matches(password:string,record:Credential) {
  const actual=await derive(password,record.password_salt,record.iterations)
  const expected=decode(record.password_hash)
  if(actual.length!==expected.length) return false
  let difference=0
  for(let i=0;i<actual.length;i++) difference|=actual[i]^expected[i]
  return difference===0
}

async function credential(db:D1DatabaseSession) {
  return db.prepare('SELECT * FROM admin_station_credentials WHERE station_id=?').bind(station).first<Credential>()
}

async function createSession(db:D1DatabaseSession,kind:'shared'|'access',version:number|null,access?:AdminIdentity) {
  const token=random(32)
  const hash=await sha256(encoder.encode(token))
  const expires=nowSeconds()+sessionSeconds
  await db.prepare(`INSERT INTO admin_sessions(session_hash,station_id,kind,email,access_sub,credential_version,created_at,expires_at)
    VALUES (?,?,?,?,?,?,?,?)`).bind(hash,station,kind,access?.email??null,access?.sub??null,version,nowSeconds(),expires).run()
  return {token,expires}
}

export async function sharedIdentity(request:Request,db:D1Database):Promise<AdminIdentity|null> {
  const value=cookie(request)
  if(!value) return null
  const hash=await sha256(encoder.encode(value))
  const row=await db.withSession('first-primary').prepare(`SELECT s.*,c.version AS current_version FROM admin_sessions s
    LEFT JOIN admin_station_credentials c ON c.station_id=s.station_id
    WHERE s.session_hash=? AND s.expires_at>?`).bind(hash,nowSeconds()).first<StoredSession>()
  if(!row || row.station_id!==station || row.kind==='shared' && (row.current_version===null || row.current_version!==row.credential_version)) return null
  return {sub:row.kind==='access'?row.access_sub!:`shared:${row.station_id}`,
    email:row.kind==='access'?row.email!:'중부소방서 공용 관리자',expiresAt:row.expires_at,
    authMethod:row.kind==='access'?'access-session':'shared',stationId:row.station_id,sessionHash:hash}
}

export async function accessRecovery(db:D1Database,identity:AdminIdentity) {
  const {token}=await createSession(db.withSession('first-primary'),'access',null,identity)
  return new Response(null,{status:303,headers:{Location:'/admin','Set-Cookie':sessionCookie(token),
    'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}})
}

async function failedAttempt(db:D1DatabaseSession,clientHash:string,now:number) {
  const blocked=now+attemptsSeconds
  await db.prepare(`INSERT INTO admin_login_attempts(station_id,client_hash,window_start,failures,blocked_until)
    VALUES (?,?,?,1,0) ON CONFLICT(station_id,client_hash) DO UPDATE SET
    failures=CASE WHEN window_start<? THEN 1 ELSE failures+1 END,
    blocked_until=CASE WHEN window_start>=? AND failures>=4 THEN ? ELSE 0 END,
    window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END`)
    .bind(station,clientHash,now,now-attemptsSeconds,now-attemptsSeconds,blocked,now-attemptsSeconds).run()
}

export async function staffAuth(request:Request,url:URL,db:D1Database,origin:string|undefined) {
  if(!origin || url.origin!==origin) return response({error:'허용되지 않은 주소입니다.'},403)
  if(url.pathname==='/api/staff-auth/stations' && request.method==='GET') {
    const rows=await db.prepare(`SELECT o.id,o.name FROM measurement_org_units o JOIN admin_station_credentials c ON c.station_id=o.id
      WHERE o.id=? AND o.active=1`).bind(station).all()
    return response(rows.results)
  }
  if(url.pathname!=='/api/staff-auth/login' || request.method!=='POST') return response({error:'경로를 찾을 수 없습니다.'},404)
  if(request.headers.get('Origin')!==origin || request.headers.get('X-Rescue-CSRF')!=='1')
    return response({error:'허용되지 않은 요청입니다.'},403)
  const input=await readJson(request,1024)
  if(!input || input.stationId!==station || typeof input.password!=='string' || !input.password || input.password.length>256)
    return response({error:'관서와 비밀번호를 확인하세요.'},400)
  const session=db.withSession('first-primary')
  const record=await credential(session)
  if(!record) return response({error:'관서 공용 비밀번호가 아직 설정되지 않았습니다.'},503)
  const ip=request.headers.get('CF-Connecting-IP')??'unknown'
  const clientHash=await sha256(encoder.encode(`${station}:${record.password_salt}:${ip}`))
  const now=nowSeconds()
  // Reserve each attempt atomically before checking the password. Concurrent requests
  // cannot all pass a separate read of the same stale failure count.
  const attempts=await session.prepare(`INSERT INTO admin_login_attempts(station_id,client_hash,window_start,failures,blocked_until)
    VALUES (?,?,?,1,0) ON CONFLICT(station_id,client_hash) DO UPDATE SET
    failures=CASE WHEN window_start<? AND blocked_until<=? THEN 1 ELSE failures+1 END,
    blocked_until=CASE WHEN blocked_until>? THEN blocked_until
      WHEN window_start>=? AND failures>=5 THEN ? ELSE 0 END,
    window_start=CASE WHEN window_start<? AND blocked_until<=? THEN excluded.window_start ELSE window_start END
    RETURNING failures,blocked_until`)
    .bind(station,clientHash,now,now-attemptsSeconds,now,now,now-attemptsSeconds,now+attemptsSeconds,
      now-attemptsSeconds,now).first<{failures:number;blocked_until:number}>()
  if(!attempts || attempts.failures>5 || attempts.blocked_until>now)
    return response({error:'로그인 시도가 너무 많습니다. 15분 뒤 다시 시도하세요.'},429)
  if(!await matches(input.password,record)) return response({error:'관서 또는 비밀번호가 일치하지 않습니다.'},401)
  await session.prepare('DELETE FROM admin_login_attempts WHERE station_id=? AND client_hash=?').bind(station,clientHash).run()
  const {token,expires}=await createSession(session,'shared',record.version)
  return response({location:'/admin',expiresAt:expires},200,sessionCookie(token))
}

export async function changeStationPassword(request:Request,db:D1DatabaseSession,identity:AdminIdentity) {
  const input=await readJson(request,2048)
  if(!input || typeof input.password!=='string' || input.password.trim().length<14 || input.password.length>128
    || typeof input.currentPassword!=='string' || input.currentPassword.length>256)
    return response({error:'새 비밀번호는 14~128자로 입력하세요.'},400)
  const record=await credential(db)
  if(identity.authMethod==='shared') {
    const attemptKey=identity.sessionHash!
    const now=nowSeconds()
    const attempts=await db.prepare(`SELECT window_start,failures,blocked_until FROM admin_login_attempts
      WHERE station_id=? AND client_hash=?`).bind(station,attemptKey).first<{window_start:number;failures:number;blocked_until:number}>()
    if(attempts && (attempts.blocked_until>now || attempts.window_start>now-attemptsSeconds && attempts.failures>=5))
      return response({error:'비밀번호 변경 시도가 너무 많습니다. 15분 뒤 다시 시도하세요.'},429)
    if(!record || !await matches(input.currentPassword,record)) {
      await failedAttempt(db,attemptKey,now)
      return response({error:'현재 비밀번호가 일치하지 않습니다.'},403)
    }
  }
  if(record && await matches(input.password,record)) return response({error:'기존 비밀번호와 다른 값을 입력하세요.'},400)
  const salt=random(16)
  const hash=encode(await derive(input.password,salt,iterations))
  if(record) {
    const changed=await db.prepare(`UPDATE admin_station_credentials SET password_salt=?,password_hash=?,iterations=?,
      version=version+1,changed_by=?,changed_at=CURRENT_TIMESTAMP WHERE station_id=? AND version=?`)
      .bind(salt,hash,iterations,identity.sub,station,record.version).run()
    if(!changed.meta.changes) return response({error:'비밀번호 설정이 바뀌었습니다. 다시 시도하세요.'},409)
  } else {
    const created=await db.prepare(`INSERT INTO admin_station_credentials(station_id,password_salt,password_hash,iterations,changed_by)
      SELECT id,?,?,?,? FROM measurement_org_units WHERE id=? AND unit_type='station' AND active=1`)
      .bind(salt,hash,iterations,identity.sub,station).run()
    if(!created.meta.changes) return response({error:'관서 설정을 확인하세요.'},409)
  }
  await db.prepare("DELETE FROM admin_sessions WHERE station_id=? AND kind='shared'").bind(station).run()
  await db.prepare('DELETE FROM admin_login_attempts WHERE station_id=?').bind(station).run()
  return response({changed:true,loginRequired:identity.authMethod==='shared'},200,
    identity.authMethod==='shared'?clearCookie:undefined)
}

export async function logoutAdmin(db:D1DatabaseSession,identity:AdminIdentity) {
  if(identity.sessionHash) await db.prepare('DELETE FROM admin_sessions WHERE session_hash=?').bind(identity.sessionHash).run()
  return response({location:identity.authMethod==='shared'?'/staff-login':'/cdn-cgi/access/logout'},200,clearCookie)
}

export async function pruneAdminSessions(db:D1Database) {
  const now=nowSeconds()
  await db.batch([
    db.prepare('DELETE FROM admin_sessions WHERE session_hash IN (SELECT session_hash FROM admin_sessions WHERE expires_at<? LIMIT 500)').bind(now),
    db.prepare('DELETE FROM admin_login_attempts WHERE rowid IN (SELECT rowid FROM admin_login_attempts WHERE window_start<? AND blocked_until<? LIMIT 500)')
      .bind(now-attemptsSeconds,now),
  ])
}
