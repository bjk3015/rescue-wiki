import { useAdminData } from './admin-client'

interface Metrics { requests:number|null;rowsRead:number|null;rowsWritten:number|null;classA:number|null;classB:number|null;cpuP95:number|null;cpuMax:number|null;memoryMax:number|null }
interface Usage {
  updatedAt:string;environment:string;accountId:string|null;r2:{bytes:number|null;count:number|null};d1Bytes:number|null;browserMs:number|null
  analytics:{site:Metrics;account:Metrics;accountBrowserMs:number|null}|null;uploadLimit:number|null
  groups:{kind:string;bytes:number;count:number}[];equipment:{id:string;name:string;bytes:number}[]
}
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
  const result = useAdminData<Usage>('/usage')
  const data = result?.data
  return <section className="card operations-form">
    <h2>저장 용량 및 서비스 사용량</h2>
    {result?.error && <p role="alert">{result.error}</p>}
    {!result && <p role="status">사용량을 불러오는 중…</p>}
    {data && <>
      <p className="muted">{data.environment} · 갱신 {new Date(data.updatedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</p>
      <nav className="content-controls" aria-label="Cloudflare 사용량 확인">
        <a href={data.accountId ? 'https://dash.cloudflare.com/' + data.accountId + '/billing' : 'https://dash.cloudflare.com/'} target="_blank" rel="noreferrer">Cloudflare 사용량 및 청구</a>
        <a href="https://developers.cloudflare.com/workers/platform/pricing/" target="_blank" rel="noreferrer">Cloudflare Workers 공식 요금</a>
      </nav>
      <h3>현재 환경</h3>
      <dl className="usage-grid">
        <div><dt>R2 현재 객체 저장량</dt><dd>{storage(data.r2.bytes)}</dd></div>
        <div><dt>R2 전체 파일 수</dt><dd>{data.r2.count === null ? '조회할 수 없음' : format(data.r2.count) + '개'}</dd></div>
        <Meter label="D1 현재 데이터베이스 크기" value={data.d1Bytes === null ? null : data.d1Bytes/1_000_000} limit={500} unit=" MB" />
        <div><dt>신규 업로드 설정 한도</dt><dd>{data.uploadLimit === null ? '미설정' : storage(data.uploadLimit)}</dd></div>
        <Meter label="오늘 PDF 작업 브라우저 시간" value={data.browserMs === null ? null : data.browserMs/60000} limit={10} unit="분" />
        <Meter label="Workers CPU p95" value={data.analytics?.site.cpuP95 == null ? null : data.analytics.site.cpuP95/1000} limit={10} unit=" ms" />
        <Meter label="Workers CPU 최대" value={data.analytics?.site.cpuMax == null ? null : data.analytics.site.cpuMax/1000} limit={10} unit=" ms" />
        <Meter label="Workers 메모리 최대" value={data.analytics?.site.memoryMax == null ? null : data.analytics.site.memoryMax/1024**2} limit={128} unit=" MiB" />
        {labels.map(([key,label,limit]) => <Meter key={key} label={label} value={data.analytics?.site[key] ?? null} limit={limit} />)}
      </dl>
      <h3>Cloudflare 계정 전체</h3>
      <dl className="usage-grid">
        {labels.map(([key,label,limit]) => <Meter key={key} label={label} value={data.analytics?.account[key] ?? null} limit={limit} />)}
        <Meter label="R2 월간 청구 저장량(GB-month)" value={null} limit={10} />
        <Meter label="Browser Run 일일 사용시간" value={data.analytics?.accountBrowserMs == null ? null : data.analytics.accountBrowserMs/60000} limit={10} unit="분" />
        <Meter label="D1 전체 저장량(GB)" value={null} limit={5} />
      </dl>
      <p className="muted">일일·월간 집계는 UTC 기준입니다. 경고 기준은 무료 참고 한도의 70%와 90%입니다. R2 현재 용량은 파일 크기의 합계이며 GB-month는 청구 기간의 일별 최고 용량 평균입니다. 현재 계정의 요금제와 GB-month는 Cloudflare에서 확인하세요.</p>
      <details><summary>파일 유형별 및 장비별 등록 파일 용량</summary>
        <h4>파일 유형별</h4>
        <ul>{data.groups.map(row => <li key={row.kind}>{kinds[row.kind] ?? row.kind} · {row.count}개 · {storage(row.bytes)}</li>)}</ul>
        <h4>용량 상위 장비 50개</h4>
        <ul>{data.equipment.map(row => <li key={row.id}>{row.name ?? row.id} · {storage(row.bytes)}</li>)}</ul>
      </details>
    </>}
  </section>
}
