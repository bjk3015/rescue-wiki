# 운영 편의 기능

## 이용자

장비 상세, 카드 및 목록에서 즐겨찾기를 등록하거나 해제합니다. 즐겨찾기 화면은 등록순 또는 장비명순으로 정렬하고 공개 API에서 최신 정보를 읽습니다. 비공개·삭제 장비는 기존 이름과 자료 없이 해제 버튼만 표시합니다. 즐겨찾기는 현재 브라우저에 장비 슬러그와 등록 시각으로 저장됩니다.

장비 상세의 **오류 및 수정 요청**에서 유형, 구역과 요청 내용을 입력합니다. 이름과 연락처는 입력하지 않습니다. 새 공개본이 게시되면 페이지를 다시 열어 현재 내용을 확인해야 접수됩니다.

## 관리자

- **오류 및 수정 요청**에서 상태, 장비명과 접수 순서로 조회합니다. 신고 당시 버전을 확인하고 상태, 처리 결과와 관리자 메모를 저장합니다.
- **QR코드**에서 개별 PNG·SVG와 주소를 복사할 수 있습니다. 여러 장비를 선택하면 SVG가 포함된 JSON 파일 또는 A4 라벨로 출력할 수 있습니다. 비공개·검증 주소가 포함된 라벨에는 안내를 표시합니다.
- **통계**에서는 오늘, 최근 7·30일, 이번 달, 올해 및 직접 지정한 기간의 조회수를 확인합니다. 조회 추이는 일별 또는 월별로 볼 수 있고 장비별·분류별 통계를 제공합니다.
- **수정이력**에서 신고 및 이전 버전을 열고 현재 공개본과 비교합니다. 봉인 버전은 새 작업용 수정본으로 복원됩니다. 작업용 수정본이 이미 있으면 해당 작업을 먼저 마쳐야 합니다.
- **휴지통**에서 보존된 이력을 열고 비공개 상태로 장비를 복원합니다. 최초 장비 ID와 URL은 계속 사용됩니다.
- **환경설정**에서 공개 화면 문구, 접수 사용 여부, 기본 보기와 QR 인쇄 크기·배치를 설정합니다. Access, 비밀값과 서비스 주소는 Worker 설정으로 관리합니다.

## 집계와 운영 설정

공개 상세를 활성 탭에서 열면 열람 신호를 별도로 보냅니다. Worker는 Cloudflare 연결 정보에서 계산한 단기 해시로 같은 장비의 1분 단위 중복을 줄이고, 접속 위치별로 요청량을 제한합니다. 한국 시간으로 날짜를 정하며, 통계는 조회수의 근사치로 사용합니다. 관리자 화면과 파일 열람은 집계에서 제외합니다. 단기 집계 행 정리는 별도 예약 작업에서 실행합니다.

오류 접수는 Turnstile 사이트 키 `TURNSTILE_SITE_KEY`, 비밀 키 `TURNSTILE_SECRET`과 별도 서버 비밀값 `CORRECTION_RATE_SECRET`을 설정해야 이용할 수 있습니다. 토큰은 Worker에서 검증하고 작업 이름과 호스트도 대조합니다. 반복 접수를 확인하는 단기 해시에 원본 IP를 함께 저장하지 않습니다. 로컬 자동 검증은 별도 테스트 Worker에서만 검증 결과를 주입합니다. [Cloudflare Turnstile 서버 검증](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

Cloudflare 검증 시 확인할 항목과 실제 기기 검사 순서는 [인수 검증표](ACCEPTANCE.md)에 정리했습니다.

## 사용량과 업로드 한도

관리자 대시보드는 R2 목록, 현재 D1 크기, PDF 작업 기록을 바탕으로 현재 환경을 집계한다. R2 목록은 최대 여덟 페이지까지 조회한다. 한도를 넘어 정확한 합계를 구할 수 없으면 조회 불가로 표시한다.

승인된 환경의 Cloudflare 대시보드에서 별도 API 토큰을 만든다. **Account → Account Analytics → Read** 권한 한 개와 해당 계정만 리소스로 지정한다. 대상 Worker의 **Settings → Variables and Secrets**에서 **Secret** 유형으로 `CF_ANALYTICS_TOKEN`을 등록하거나, `npm run release -- secret staging 터미널에_표시된_대상확인값 CF_ANALYTICS_TOKEN`을 실행하고 프롬프트에 값을 넣는다. 배포 스크립트가 대상 계정·Worker·D1·R2를 검증 설정에서 연결한다. 토큰은 배포용 토큰 및 소스와 분리한다. [Cloudflare Analytics 시작하기](https://developers.cloudflare.com/analytics/graphql-api/getting-started/)

선택적으로 해당 환경의 `cloudflare.<환경>.local`에 `uploadStorageLimitBytes`를 양의 정수 바이트로 지정한다. 실제 운영 한도값은 운영 공개 전에 확정한다. 장비 사진·원본 PDF, 공통 참고자료 PDF, 인사이트 사진은 D1에서 현재 등록 합계와 신규 크기를 비교하는 같은 쓰기로 용량을 확보한다. 대기 상태도 합계에 들어간다. 생성 PDF와 기존 자료는 다음 업로드의 합계에 반영된다. 백업 객체와 Cloudflare 청구량은 계정 사용량에서 별도로 확인한다.

Cloudflare GraphQL에서 환경 필터와 계정 전체를 구분해 UTC 일일 Workers HTTP 호출·CPU·메모리, D1 행 및 월간 R2 Standard 작업을 조회한다. 환경의 PDF 시간은 앱 작업 기록이고 Browser Run 계정 총량은 Analytics 지표다. 권한·데이터 부족으로 계산할 수 없는 값은 조회 불가로 표시한다. 70%부터 주의, 90%부터 경고를 표시한다. R2 현재 바이트는 버킷 목록의 합계다. 청구 GB-month는 일별 최고 용량을 청구 기간에 걸쳐 평균낸 값이며 연결된 Cloudflare 청구 페이지에서 확인한다.

- Workers·D1·R2·Browser Run별로 인증 거부, 권한 부족, GraphQL 오류, 시간 초과, 데이터 없음, 요청 한도, 리다이렉트 차단과 응답 오류를 표시한다. 요청은 Cloudflare GraphQL 주소로만 보내며 3xx 응답을 받으면 후속 요청을 보내지 않는다. 토큰, 인증 헤더, Cloudflare 오류 원문은 관리자 응답이나 로그에 넣지 않는다. [Cloudflare Workers 요청과 리다이렉트](https://developers.cloudflare.com/workers/runtime-apis/request/#redirect-handling)
- 성공한 집계는 같은 UTC 기간 안에서 5분간 재사용한다. 실패하거나 데이터가 비어 있는 항목은 30초 뒤 다음 화면 요청에서 다시 조회한다. UTC 자정에 일일 집계를, UTC 월초에 R2 월간 집계를 만료시키며, 재조회 제한 중에도 이전 기간의 값은 표시하지 않는다. 수동 새로고침은 전체 집계를 다시 요청한다. D1을 이용해 여러 Worker 인스턴스에서도 환경당 30초에 한 번만 실행한다. 마지막 정상 조회는 해당일의 Workers·D1·R2 정상 집계 기록이다. Browser Run의 데이터 유무는 이 기록에 영향을 주지 않는다.
- R2 저장량 Analytics는 관측치를 제공한다. 실제 청구 GB-month는 Cloudflare **Billing → Billable Usage**에서 확인한다. D1 저장량 Analytics는 DB별·시점별 최대 크기를 제공한다. 같은 시점의 계정 전체 현재 용량을 보장할 수 없어 **Workers & Pages → D1** 화면을 연결한다. [Cloudflare 청구 사용량](https://developers.cloudflare.com/billing/manage/billable-usage/) · [D1 지표](https://developers.cloudflare.com/d1/observability/metrics-analytics/)

PDF 생성의 Worker CPU 최고치를 조사할 때는 생성 시각과 함께 요청 경로 `POST /api/admin/equipment/{id}/pdf`, 호출 결과 및 CPU 시간을 같은 요청 로그에서 대조한다. 분별 최고치만으로는 원인을 배정할 수 없다. 무료 플랜의 CPU 한도에서 대형 문서 병합이 반복 실패하면 관리 PC에서 A4 PDF를 생성해 검증된 원본 업로드 흐름으로 등록하는 방법을 우선 비교한다. 로컬 생성은 계정 사용량을 줄일 수 있으며 담당자의 생성·버전 관리 절차가 필요하다.
