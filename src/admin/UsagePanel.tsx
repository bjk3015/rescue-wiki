import { useEffect, useState } from 'react'
import type { AnalyticsDataset, AnalyticsStatus, UsageReport } from '../../shared/usage'
import { mutate, useAdminData } from './admin-client'

const datasetNames: Record<AnalyticsDataset, string> = {
  workers: 'Workers', d1: 'D1', r2: 'R2', browser: 'Browser Run',
}
const explanations: Record<Exclude<AnalyticsStatus, 'ok'>, string> = {
  pending: 'Cloudflare 사용량을 조회 중입니다.',
  not_configured: 'Analytics 비밀값과 계정 설정을 확인하세요.',
  authentication: 'Cloudflare가 분석 토큰을 인증하지 못했습니다. 토큰의 활성 상태와 만료일을 확인하세요.',
  permission: 'Cloudflare가 조회를 허용하지 않았습니다. 토큰의 계정 범위와 Account Analytics 읽기 권한을 확인하세요.',
  graphql: 'Cloudflare 분석 API가 집계 쿼리 오류를 반환했습니다.',
  timeout: 'Cloudflare 응답이 제한 시간 안에 도착하지 않았습니다.',
  no_data: 'Cloudflare가 이 기간의 집계 데이터를 반환하지 않았습니다.',
  rate_limit: 'Cloudflare 요청 한도에 도달했습니다. 잠시 후 다시 조회하세요.',
  network: 'Cloudflare 분석 API에 연결할 수 없습니다.',
  redirect: 'Cloudflare 분석 API가 3xx 응답을 반환해 조회를 중단했습니다.',
  invalid_response: 'Cloudflare 응답에서 예상한 사용량 값을 확인할 수 없습니다.',
  upstream: 'Cloudflare 분석 API가 오류를 반환했습니다.',
}
const displayTime = (value: string) => new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
const format = (value:number) => value.toLocaleString('ko-KR',{maximumFractionDigits:2})
function storage(bytes:number|null) {
  if (bytes === null) return '조회할 수 없음'
  if (bytes < 1024) return format(bytes) + ' B'
  if (bytes < 1024**2) return format(bytes/1024) + ' KiB'
  return format(bytes/1024**2) + ' MiB'
}
const kinds:Record<string,string> = {cover:'대표사진',inline_image:'본문 사진',uploaded_pdf:'원본 PDF',generated_pdf:'생성 PDF',reference_pdf:'참고 PDF'}
const labels = [
  ['requests','Workers 일일 HTTP 요청 수',100000],['rowsRead','D1 일일 읽은 행',5000000],['rowsWritten','D1 일일 쓴 행',100000],
  ['classA','R2 Standard 월간 Class A',1000000],['classB','R2 Standard 월간 Class B',10000000],
] as const

function Meter({label,value,limit,unit=''}: {label:string;value:number|null;limit:number;unit?:string}) {
  const percent = value === null ? null : value/limit*100
  return <div className="usage-meter">
    <dt>{label}</dt>
    <dd>{value === null ? '조회할 수 없음' : <>{format(value)} / {format(limit)}{unit} · {format(percent!)}%
      {percent! >= 90 ? ' · 경고' : percent! >= 70 ? ' · 주의' : ''}</>}</dd>
    {percent !== null && <progress aria-label={label} value={Math.min(percent,100)} max={100}
      data-level={percent >= 90 ? 'danger' : percent >= 70 ? 'warning' : undefined} />}
  </div>
}

export function UsagePanel() {
  const result = useAdminData<UsageReport>('/usage')
  const [refreshed, setRefreshed] = useState<UsageReport>()
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState<string>()
  const [clock, setClock] = useState(Date.now)
  const data = refreshed ?? result?.data
  const refreshAt = data?.refreshAfter ? Date.parse(data.refreshAfter) : 0
  const cooling = refreshAt > clock
  useEffect(() => {
    if (!cooling) return
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, refreshAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [cooling, refreshAt, clock])
  async function refresh() {
    setRefreshing(true)
    setRefreshError(undefined)
    try { setRefreshed(await mutate<UsageReport>('/usage', 'POST')) }
    catch (error) { setRefreshError(error instanceof Error ? error.message : '사용량을 갱신하지 못했습니다.') }
    finally {
      setClock(Date.now())
      setRefreshing(false)
    }
  }
  const issues = new Map<string, string[]>()
  for (const diagnostic of data?.analyticsDiagnostics ?? []) {
    if (diagnostic.status === 'ok') continue
    const http = diagnostic.httpStatus && diagnostic.httpStatus >= 400 ? ' (HTTP ' + diagnostic.httpStatus + ')' : ''
    const message = explanations[diagnostic.status] + http
    issues.set(message, [...(issues.get(message) ?? []), datasetNames[diagnostic.dataset]])
  }
  const billing = data?.accountId ? 'https://dash.cloudflare.com/' + data.accountId + '/billing' : 'https://dash.cloudflare.com/?to=/:account/billing'
  const d1 = data?.accountId ? 'https://dash.cloudflare.com/' + data.accountId + '/workers/d1' : 'https://dash.cloudflare.com/?to=/:account/workers/d1'
  return <section className="card operations-form">
    <h2>저장 용량 및 서비스 사용량</h2>
    {(refreshError ?? result?.error) && <p role="alert">{refreshError ?? result?.error}</p>}
    {!result && <p role="status">사용량을 불러오는 중…</p>}
    {data && <>
      <p className="muted">{data.environment} · 화면 조회 {displayTime(data.updatedAt)}</p>
      <p className="muted">Workers·D1·R2 마지막 정상 조회 {data.lastAnalyticsSuccessAt ? displayTime(data.lastAnalyticsSuccessAt) : '기록 없음'}</p>
      <nav className="content-controls" aria-label="Cloudflare 사용량 확인">
        <button type="button" className="button button-quiet" onClick={refresh} disabled={refreshing || cooling}>
          {refreshing ? '사용량 조회 중…' : '사용량 새로고침'}
        </button>
        <a href={billing} target="_blank" rel="noreferrer">Cloudflare 청구 사용량</a>
        <a href="https://developers.cloudflare.com/workers/platform/pricing/" target="_blank" rel="noreferrer">Cloudflare Workers 공식 요금</a>
      </nav>
      {cooling && <p className="muted">{data.refreshStatus === 'rate_limited' ? '최근 조회 결과를 표시했습니다. ' : ''}
        {displayTime(data.refreshAfter!)}부터 다시 조회할 수 있습니다.</p>}
      {issues.size > 0 && <ul aria-label="Cloudflare 조회 안내">{[...issues].map(([message, names]) =>
        <li key={message}>{names.join('·')} — {message}</li>)}</ul>}
      <h3>현재 환경</h3>
      <dl className="usage-grid">
        <div><dt>R2 현재 객체 저장량</dt><dd>{storage(data.r2.bytes)}</dd></div>
        <div><dt>R2 전체 파일 수</dt><dd>{data.r2.count === null ? '조회할 수 없음' : format(data.r2.count) + '개'}</dd></div>
        <Meter label="D1 현재 데이터베이스 크기" value={data.d1Bytes === null ? null : data.d1Bytes/1_000_000} limit={500} unit=" MB" />
        <div><dt>신규 업로드 설정 한도</dt><dd>{data.uploadLimit === null ? '미설정' : storage(data.uploadLimit)}</dd></div>
        <Meter label="오늘 PDF 작업 브라우저 시간" value={data.browserMs === null ? null : data.browserMs/60000} limit={10} unit="분" />
        {labels.map(([key,label,limit]) => <Meter key={key} label={label} value={data.analytics?.site[key] ?? null} limit={limit} />)}
      </dl>
      <h3>Cloudflare 계정 전체</h3>
      <dl className="usage-grid">
        {labels.map(([key,label,limit]) => <Meter key={key} label={label} value={data.analytics?.account[key] ?? null} limit={limit} />)}
        <div><dt>R2 월간 청구 저장량(GB-month)</dt><dd><a href={billing} target="_blank" rel="noreferrer">Cloudflare 청구 사용량에서 확인</a></dd></div>
        <Meter label="Browser Run 일일 사용시간" value={data.analytics?.accountBrowserMs == null ? null : data.analytics.accountBrowserMs/60000} limit={10} unit="분" />
        <div><dt>D1 계정 전체 저장량(GB)</dt><dd><a href={d1} target="_blank" rel="noreferrer">Cloudflare D1에서 확인</a></dd></div>
      </dl>
      <p className="muted">일일·월간 집계는 UTC 기준입니다. 경고 기준은 무료 참고 한도의 70%와 90%입니다. R2 현재 용량은 파일 크기의 합계이며, 청구 GB-month는 기간 내 일별 최고 용량의 평균입니다. 무료 저장량 기준은 R2 Standard 월 10 GB-month, D1 계정 전체 5 GB입니다.</p>
      <h3>시스템 성능 · 개별 요청</h3>
      <p className="muted">오늘의 HTTP 요청 집계입니다. 일반 열람·검색과 관리 요청은 CPU 10ms 이내를 목표로 합니다. 사진·PDF 업로드와 통합 PDF 생성은 반복 성공 여부와 오류를 함께 확인합니다. Worker 인스턴스 메모리 참고 한도는 128MiB입니다.</p>
      <dl className="usage-grid">
        <div><dt>Workers CPU 95백분위</dt><dd>{data.analytics?.site.cpuP95 == null ? '조회할 수 없음' : format(data.analytics.site.cpuP95/1000) + ' ms'}</dd></div>
        <div><dt>Workers CPU 최대</dt><dd>{data.analytics?.site.cpuMax == null ? '조회할 수 없음' : format(data.analytics.site.cpuMax/1000) + ' ms'}</dd></div>
        <div><dt>Workers 메모리 최대</dt><dd>{storage(data.analytics?.site.memoryMax ?? null)}</dd></div>
      </dl>
      {(data.analytics?.site.cpuMax ?? 0) > 10_000 && <p role="status">10ms를 초과한 요청이 관측됐습니다. 요청별 로그에서 작업 유형과 실패 여부를 확인하세요.</p>}
      <details><summary>파일 유형별 및 장비별 등록 파일 용량</summary>
        <h4>파일 유형별</h4>
        <ul>{data.groups.map(row => <li key={row.kind}>{kinds[row.kind] ?? row.kind} · {row.count}개 · {storage(row.bytes)}</li>)}</ul>
        <h4>용량 상위 장비 50개</h4>
        <ul>{data.equipment.map(row => <li key={row.id}>{row.name ?? row.id} · {storage(row.bytes)}</li>)}</ul>
      </details>
    </>}
  </section>
}
