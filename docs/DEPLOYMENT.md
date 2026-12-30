# 배포와 운영 한도

STEP 3-10의 준비 단계에서는 로컬 및 GitHub Actions로 검증한다. Cloudflare 검증환경을 만들고 배포하는 작업, 정식 운영환경을 만들고 공개하는 작업은 각각 승인을 받은 뒤 진행한다.

## 환경 구성

| 환경 | Worker | D1 / 비공개 R2 | 인증 및 데이터 |
| --- | --- | --- | --- |
| 개발 | 로컬 Wrangler | `rescue-wiki-local` | 로컬 자동검증에서 임시 서명키와 가상 자료 사용 |
| 검증 `staging` | `rescue-wiki-staging` | 각각 `rescue-wiki-staging` | 검증용 Access 앱, Turnstile 위젯, 시험 담당자, 검증용 장비 |
| 운영 `production` | `info` | 각각 `rescue-wiki-production` | 운영용 Access 앱, Turnstile 위젯, 실제 관리자, 승인된 장비 |

`wrangler.jsonc`의 D1 UUID는 자리표시자다. 실제 대상은 승인 후 아래 파일로 제공한다. 두 환경의 파일을 같은 준비 작업 디렉터리에서 관리하여 대상 중복 검사를 적용한다. `*.local` 파일은 Git에서 제외된다.

`cloudflare.staging.local` 또는 `cloudflare.production.local`에 다음 JSON을 작성한다. 검증과 운영은 각각 해당하는 값으로 채운다.

```json
{
  "mode": "staging",
  "accountId": "<Cloudflare 계정 ID>",
  "databaseId": "<이 환경에 생성한 D1 UUID>",
  "publicOrigin": "https://rescue-wiki-staging.<계정 하위도메인>.workers.dev",
  "adminOrigin": "https://rescue-wiki-staging.<계정 하위도메인>.workers.dev",
  "accessTeam": "<팀 이름>.cloudflareaccess.com",
  "accessAudience": "<해당 Access 애플리케이션 AUD>",
  "turnstileSiteKey": "<이 환경의 실제 사이트 키>"
}
```

`DEPLOYMENT_MODE`, `PUBLIC_SITE_ORIGIN`, `ADMIN_ORIGIN`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `TURNSTILE_SITE_KEY`는 위 설정으로 정한다. `ADMIN_EMAILS`는 쉼표로 구분한 허용 목록을 Worker 비밀값으로 등록한다. `TURNSTILE_SECRET`, `CORRECTION_RATE_SECRET`, `VIEW_RATE_SECRET`도 Worker 비밀값으로 개별 등록한다. 마지막 두 값은 환경별로 서로 다른 32바이트 이상의 무작위 값을 사용한다. 배포에 사용하는 Cloudflare 인증 정보와 비밀값은 담당자의 보호된 저장소에 보관한다.

## 검증환경 승인 후 적용 순서

1. Cloudflare 계정의 Workers, D1, R2, Browser Run 및 Zero Trust 사용 가능 여부와 사용하는 요금제를 확인한다. R2 계정 활성화에 결제수단 등록이 필요한 경우 사용자에게 확인한다.
2. 검증 D1·R2와 Access 애플리케이션, Turnstile 위젯을 준비한다. R2의 공개 `r2.dev`와 공개 사용자 도메인을 비활성화한다. Turnstile에 검증 호스트를 허용한다. Browser Run은 Wrangler의 `BROWSER` 바인딩을 사용한다.
3. 처음에는 `workers.dev`를 검토한다. Access 앱 하나에 해당 호스트의 `/admin`, `/admin/*`, `/api/admin`, `/api/admin/*`를 넣고 승인된 관리자만 허용한다. 서비스 토큰 정책이나 공개 우회 정책을 쓰지 않는다. 대시보드의 `workers.dev` 전체 보호 설정은 공개 페이지에도 로그인을 요구할 수 있으므로 경로별 앱이 해당 주소에서 작동하는지 먼저 확인한다. 무료 주소에서 경로별 앱과 같은 AUD를 사용할 수 없으면 검증용 사용자 도메인 또는 기존 도메인의 하위 도메인을 검토하고 적용 전 승인받는다. [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [Access 앱 구성](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/)
4. 다음 명령으로 대상과 번들을 확인한다. 이후 명령의 `대상확인값`은 `plan`에 표시된 `환경:Worker:D1 UUID`이다.

```sh
npm ci
npm run release -- plan staging
npm run release -- dry-run staging
npm run release -- migrate staging '대상확인값'
npm run release -- secret staging '대상확인값' ADMIN_EMAILS
npm run release -- secret staging '대상확인값' TURNSTILE_SECRET
npm run release -- secret staging '대상확인값' CORRECTION_RATE_SECRET
npm run release -- secret staging '대상확인값' VIEW_RATE_SECRET
npm run release -- deploy staging '대상확인값'
```

비밀값은 명령이 요청할 때 입력한다. 새 Worker에 처음 비밀값을 등록할 때 Wrangler가 Worker 생성을 묻는다면 승인받은 대상 이름과 계정을 대조한다. 자동 연결되는 미리보기 주소는 비활성화한다. 배포 직후 `/api/health`, 공개 장비 상세, 실제 관리자 로그인 및 로그아웃, 비공개 파일, 수정 접수, PDF, 백업을 [인수 검증표](ACCEPTANCE.md)에 따라 확인한다.

## 운영 승인과 전환

운영 주소는 `https://info.rescuewiki.workers.dev`, 검증 주소는 `https://rescue-wiki-staging.rescuewiki.workers.dev`를 사용한다. 검증 결과와 남은 제약을 사용자에게 보고한다. 운영 주소·데이터·관리자·요금·복구 계획을 확인하고 별도 최종 승인을 받은 다음 같은 순서로 `production` 대상에 적용한다. 검증 DB·R2와 시험용 QR을 운영으로 복사하지 않는다. 운영 자료 반영 직전과 마이그레이션 직전에 [전체 백업](BACKUP.md)을 완료한다. 적용한 Git 커밋, 이전/새 Worker 버전, D1 마이그레이션 파일명과 적용 시각, R2 버킷 및 검증 결과를 인수인계 기록에 남긴다.

현재 운영 주소 결정은 이 문서의 확정된 `workers.dev` 호스트를 기준으로 한다. 향후 Custom Domain으로 변경하려면 승인된 Cloudflare 영역과 별도 전환 검토가 필요하다. 확정 주소는 장비 상세·인쇄 QR·개별/통합 PDF 안의 QR·참고자료 연결·Access·Turnstile에 함께 적용한다. 주소가 바뀌면 장비 슬러그를 보존하고 이전 호스트의 인증서와 서비스 또는 HTTPS 리디렉션을 유지한다. 다시 생성한 PDF와 새 QR 라벨을 사용하며 이미 인쇄된 QR은 이전 주소가 살아 있어야 연결된다.

장애 때는 Workers의 **Deployments**에서 정상 Worker 버전을 확인하고 DB 스키마와 호환되면 그 버전으로 되돌린다. D1 변경이 원인이면 별도 복구 DB와 R2를 준비해 데이터와 파일을 대조하고 승인 후 바인딩을 전환한다. Worker 버전 롤백과 데이터 복원은 개별 절차다. [Worker 롤백](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

## 공식 무료 한도와 사용량 예시

2026-12-08 기준 공식 문서 수치다. Cloudflare 및 GitHub 연결 계정의 실제 요금제, 공유 사용량, R2 활성화 조건은 검증환경 승인 후 대시보드에서 확인한다.

| 지표 | 무료 범위 | 70% 확인 / 90% 조치 검토 |
| --- | --- | --- |
| Workers | 동적 요청 100,000건/일, CPU 10 ms/요청, 메모리 128 MB/isolate, 외부 하위 요청 50건/요청, 내부 서비스 하위 요청 1,000건/요청 | 70,000 / 90,000건, CPU p95 7 / 9 ms, 메모리 약 90 / 115 MB. 실패와 최대치도 함께 확인 |
| D1 | 읽기 500만 행/일, 쓰기 10만 행/일, 전체 5 GB | 읽기 350만 / 450만, 쓰기 7만 / 9만, 저장 3.5 / 4.5 GB |
| R2 Standard | 10 GB·월, Class A 100만 건/월, Class B 1,000만 건/월 | 7 / 9 GB·월, A 70만 / 90만, B 700만 / 900만 |
| Browser Run | 10분/일, 동시 브라우저 3개 | 7 / 9분. PDF 생성 실패·재시도와 다른 Worker의 소비량도 포함 |
| Access | 무료 플랜 최대 50명 기준 | 35 / 45명. 관리자 변경 시 기존 계정 회수 |
| Turnstile | 위젯 최대 20개, 검증 요청 수 무제한 | 위젯 14 / 18개. 실제 접수 오류율과 앱 자체 제한 확인 |
| 백업 | 오프사이트 매체·계정의 사용 가능 공간 | 저장공간의 70%에서 보존기간 검토, 90%에서 공간 확보 및 새 백업 완료 확인 |
| GitHub Actions | 표준 호스팅 러너는 공개 저장소에서 무료. 비공개 저장소는 계정별 포함량 확인 | 사용 가능 분의 70% / 90%에서 PR 재실행 횟수와 계정 예산 확인 |

[Workers 요금 및 한도](https://developers.cloudflare.com/workers/platform/pricing/) · [Workers 상세 한도](https://developers.cloudflare.com/workers/platform/limits/) · [D1 요금](https://developers.cloudflare.com/d1/platform/pricing/) · [R2 요금](https://developers.cloudflare.com/r2/pricing/) · [Browser Run 요금](https://developers.cloudflare.com/browser-run/pricing/) · [Zero Trust 요금](https://www.cloudflare.com/plans/zero-trust-services/) · [Turnstile 플랜](https://developers.cloudflare.com/turnstile/plans/) · [GitHub Actions 청구](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

예시로 장비 100대 × 사진·PDF·이전 버전 20 MB는 R2 약 2 GB다. 1,000회/일 열람에 상세·집계·파일 등을 합쳐 1회당 Worker 호출 6건, 조회 관련 D1 읽기 100행, 신규 집계 4행 쓰기(색인·정리 포함)를 가정하면 약 6천 요청, 10만 행 읽기, 4천 행 쓰기/일이다. 반면 500대 × 20 MB는 R2 약 10 GB로 파일 교체, 개발·검증, 기존 백업 사용량을 합치면 무료 범위를 넘을 수 있다. 하루 1만 회 열람을 같은 비율로 계산하면 Worker 6만 요청, D1 100만 행 읽기, 4만 행 쓰기이며, PDF Range 요청과 검색의 실제 D1 행 수에 따라 달라진다. 1회 생성 30초 × 하루 10회라면 Browser Run 5분이다. 2 GB 사본을 7개 유지하려면 오프사이트에 약 14 GB와 증분 여유 공간이 필요하다.

대시보드의 Workers Metrics에서 CPU·실패, D1에서 읽고 쓴 행 수, R2에서 저장량·요청, Browser Run에서 실행 시간, Zero Trust에서 등록 좌석, GitHub Billing에서 실행 시간을 확인한다. 70%에서는 증가 원인과 추이를 조사하고 90%에서는 PDF 일괄 생성 일정·외부 요청 제한·자료 용량을 조정한다. Workers Paid 설정의 `limits.cpu_ms`는 요청당 연산 상한이다. GitHub 예산의 지출 중지 옵션은 지원되는 제품·계정 범위에서 확인한다. Cloudflare 알림과 대시보드 경보만으로 청구가 중지된다고 가정하지 않는다.

무료 Workers의 10 ms CPU 또는 128 MB로 이미지 디코딩, SHA-256, 복잡한 PDF 분석·병합이 처리되는지는 실제 원격 측정이 필요하다. 업로드 상한은 25 MiB이며 통합 PDF는 별도 24 MiB 입력·출력 한도를 적용하므로 상한에 가까운 원본은 그대로 보존해도 한 통합본에 들어가지 않을 수 있다. 실패할 경우 승인된 작은 원본으로 분할하거나 검증을 유지하는 별도 처리 경로를 검토한다. Workers Paid는 공식 최저 USD 5/월부터이며 R2와 Browser Run 등의 초과 사용량은 각 요금표를 따른다.

## STEP 6-3E 검증 절차

마이그레이션 `0013_measurement_excel.sql`은 가져오기 행의 재시도 영수증만 추가한다. 검증환경 배포 전에 D1·R2 전체 백업과 체크섬, 격리 복원을 확인한다. 기존 전체 자동검증·새 엑셀 기능 시험·PC/모바일 화면 시험·PR CI를 통과한 뒤 검증 D1에만 적용한다. 단계별 사용자 직접 검수는 요청하지 않고 연결 제한 등으로 확인하지 못한 항목은 인수 검증표에 남긴다. 심각한 실패·보안·데이터 손상 위험을 해결한 다음 후속 개발을 지속한다. 운영 Worker `info`와 운영 D1·R2는 별도 사용자 승인 전까지 변경하지 않는다.

## STEP 6-4 검증환경 적용

`0014_public_calibration.sql`은 기존 실물과 사업의 공개 플래그를 기본 비공개로 추가한다. 검증 D1·R2 전체 백업의 무결성 및 격리 복원을 먼저 확인한다. `release plan`의 대상과 실제 Worker 바인딩·Secret 존재 여부를 대조하고 dry-run 뒤 검증 D1에만 마이그레이션한다. 공개 API는 기존 자료가 자동 노출되지 않는지 확인하고 가상 자료로만 개별 공개를 시험한다. 운영 D1·R2·Worker `info`는 별도 승인 전까지 변경하지 않는다.

STEP 6-4 적용 기록: 검증환경 전체 백업(25개 R2 객체) 무결성·격리 복원, dry-run, D1 0014 및 Worker `a67d2316-1c5b-4948-b23f-17b3b43eb98b` 적용 완료. 기존 자료 건수와 Secret·바인딩은 유지됐고 실물·사업 공개 승인은 0건이다. 운영 `info`는 변경하지 않았다. 실행 환경의 검증 호스트 요청이 403으로 차단돼 실제 화면 응답은 최종 일괄 검수에서 확인한다.

## STEP 6-5 운영 적용 기록

2026-12-15 PR #25 병합 커밋 `3a2b233`과 main CI 성공 후 운영 D1·R2 전체 백업, 무결성 확인, 격리 복원, dry-run을 마쳤다. D1 0010~0014를 순차 적용하고 `info` Worker를 `0bdcce74-37aa-4bef-b945-ea1b2ec13447`로 갱신했다. 기존 D1·R2 자료 지문과 바인딩·Secret 이름을 확인했다. 이번 배포에 한해 오프사이트 백업 보관을 생략하도록 승인받았다. 로컬 백업 위치와 직접 확인하지 못한 운영 호스트 응답은 [인수인계](HANDOVER.md)에 기록한다.

## STEP 7-2 운영 적용 기록

2026-12-15 PR #26 main 병합 `71600bb` 및 CI 통과 후 운영 D1·R2 백업의 체크섬과 격리 복원을 검증했다. 운영 dry-run과 Secret 5종 이름을 대조한 뒤 0015를 적용하고 `info` Worker를 `11e82c34-fd2c-4358-9f09-33b452c92326`으로 갱신했다. 기존 D1 행과 R2 파일의 배포 전후 비교 결과 및 운영 호스트 접속 제한은 [인수인계](HANDOVER.md)에 기록한다. 이번 배포에 한해 로컬 백업만 사용한다.

STEP 9 검증환경은 [관리자 인증 전환 순서](ADMIN.md#step-9-검증환경-공용-비밀번호-전환)를 따른다. 마이그레이션 0016 전에 검증 D1·R2 전체 백업·무결성·격리 복원을 확인하고 dry-run 뒤 검증 D1에만 적용한다. Worker 배포 시 기존 Access 네 보호 경로와 Secret·바인딩을 유지한다. 총괄관리자의 직접 비밀번호 설정 및 복구 경로 확인 전에는 Access 경로를 전환하지 않는다. 운영 `info`에는 적용하지 않는다.

## STEP 9 운영 적용 기록

2026-12-29 PR #29·#30을 순차 병합하고 main CI `52453351138`까지 통과했다. 사용자가 암호화된 운영 D1·R2 백업 ZIP을 PC에 저장한 뒤, 백업 이후 D1 전체 SQL과 참조된 R2 파일 13개의 동일성을 확인했다. 운영 dry-run·바인딩·Secret 5종을 대조하고 D1 0016을 적용했다. Worker `info` 버전은 `44122122-3d76-41df-bcb4-73d43f9c6c93`다. 기존 D1 52개 테이블 행과 무결성은 유지됐다. Access 경로 전환은 운영 공용 비밀번호 설정 및 복구 진입 확인 뒤 수행한다. 백업 경로와 실제 환경 미검증 항목은 [인수인계](HANDOVER.md#step-9-운영-배포-상태-2026-12-29)에 기록한다.

운영 비밀번호 설정과 Access 복구 진입 후 사용자가 운영 Access 앱의 보호 경로를 `/admin/access`로 전환했다. 모바일 새 비공개 탭의 공용 로그인·로그아웃과 미인증 관리자 세션 API 오류를 확인했고 D1의 공용 세션은 생성 후 제거됐다. 운영 호스트 직접 연결은 이 Cloud 환경에서 CONNECT 403으로 차단되어 화면 결과는 사용자 확인에 근거한다.

공개 첫 화면·기존 장비와 자료 열람을 사용자가 확인했다. 로프발사총은 배포 전 레이아웃 4 PDF가 그대로 제공되다가 관리자가 같은 내용으로 통합 PDF를 새로 생성한 뒤 레이아웃 5 공개 파일로 교체됐다. 첫 쪽 제원 6개와 R2 체크섬을 대조했다. 이전 생성 파일과 장비 주소는 유지한다.

## PR #31 코드 배포 기록

2026-12-30 PR #31 병합 커밋 `646da62`와 main CI `52697829659` 성공 후 검증·운영 각각 전체 D1·R2 백업·무결성·격리 복원 및 dry-run을 확인했다. 마이그레이션 없이 검증 Worker는 `cd514054-6482-433f-9f8d-118185778aea`, 운영 `info`는 `1ecaa0f3-4716-4de0-82dc-58d1db05602d`로 갱신했다. 운영 D1 핵심 자료 건수와 무결성은 배포 전과 같고 바인딩·Secret 5종은 유지했다. 운영 호스트 직접 HTTP 및 로그인된 관리자 저장은 이 작업 환경에서 미검증이다. 백업 위치와 제한은 [인수인계](HANDOVER.md#pr-31-장비-저장각주-오류-운영-반영-2026-12-30)를 따른다.
