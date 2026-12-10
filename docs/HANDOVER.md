# 구조위키 개발·운영 인수인계

기준일은 2026-12-10(한국시간)이다. GitHub 저장소 `bjk3015/rescue-wiki`를 개발 기준으로 사용한다. 이 문서와 연결된 문서를 읽으면 새 Chat이나 Work에서도 이전 대화 없이 이어갈 수 있다. 기존 개발 대화는 보관하고 현재 지정된 WORK 대화방을 협업 창구로 사용한다.

## 새 작업 시작

1. 최신 `main`과 열린 PR을 확인한다. [AGENTS.md](../AGENTS.md), [README](../README.md), [요구사항](REQUIREMENTS.md), [단계별 로드맵](ROADMAP.md), [인수 검증표](ACCEPTANCE.md)를 읽는다.
2. STEP 5-2 준비 변경의 반영 여부를 확인한다. 기존 기능 기준은 `c548132`(PR #15)이며 CI를 통과했다. 운영 Worker 이름을 `info`로 정한 `7b7aec3`과 인수인계 변경은 [PR #16](https://github.com/bjk3015/rescue-wiki/pull/16)에서 확인한다.
3. Node.js 24에서 `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run check`로 로컬 검증한다. PR과 `main`의 GitHub Actions 결과도 확인한다. [기존 main CI](https://github.com/bjk3015/rescue-wiki/actions/runs/48239631459)

기능 판단은 [요구사항](REQUIREMENTS.md)과 [UI 설계](DESIGN.md)를, 관리자 작업은 [관리자 안내](ADMIN_GUIDE.md)를 따른다. 로드맵과 스크린샷에 남아 있는 과거 단계 화면은 당시 검증 기록이다.

## 환경과 배포 상태

| 항목 | 검증 | 운영 |
| --- | --- | --- |
| 공개 주소 | `https://rescue-wiki-staging.rescuewiki.workers.dev` | `https://info.rescuewiki.workers.dev` |
| Worker | `rescue-wiki-staging`, 활성 버전 `db4e3b07-3826-449c-9804-b372e1f1d324` | `info`, 설정 준비 및 최초 배포 대기 |
| D1 / R2 | 모두 `rescue-wiki-staging`. 시험 자료와 이력 유지 | 모두 `rescue-wiki-production`. D1 마이그레이션 0001~0009 적용, 장비·인사이트·파일 0건 확인. R2 공개 접근 비활성화 |
| Access / Turnstile | 새 호스트의 관리자 경로 4개, 기존 이메일 정책과 위젯 호스트 확인 | 전용 Access 앱·Turnstile 위젯 생성 대기. 승인받은 초기 이메일 목록은 검증환경과 동일 |
| 검수 | 새 origin 반영 확인. 새 주소에서 브라우저 공개 열람·Access 로그인·Turnstile 수정 요청 접수는 확인 대기 | 별도 STEP 5-3 승인 및 운영 검수 대기 |

검증 Worker의 새 주소 재배포 전에 D1 33개 테이블과 R2 24개 객체를 백업하고 격리 복원을 확인했다. 배포 후 R2 목록과 D1 참조 무결성을 확인했다. 백업은 작업 환경의 보호된 저장 경로에 있으며, 새 실행 환경에서 필요하면 관리자에게 보관 위치와 접근 권한을 확인하고 [백업 절차](BACKUP.md)의 무결성 검사를 수행한다. 작업 환경 경로는 영구 저장 위치로 간주하지 않는다.

환경별 `cloudflare.staging.local`과 `cloudflare.production.local`은 [배포 절차](DEPLOYMENT.md)에 따라 실제 리소스 값으로 준비한다. Access는 각 호스트의 `/admin`, `/admin/*`, `/api/admin`, `/api/admin/*`를 보호한다. `PUBLIC_SITE_ORIGIN`, `ADMIN_ORIGIN`, Access 팀·AUD와 Turnstile 공개 키는 해당 환경과 일치해야 한다. Worker의 `ADMIN_EMAILS`, `TURNSTILE_SECRET`, `CORRECTION_RATE_SECRET`, `VIEW_RATE_SECRET` 및 최소 권한 `CF_ANALYTICS_TOKEN`은 Cloudflare Secret으로 관리한다. 비밀값, 관리자 이메일, 실제 백업 파일은 Git에 기록하지 않는다.

## 다음 작업 순서

1. 이 PR을 검토하고 CI 통과 후 승인에 따라 병합한다.
2. 검증환경에서 공개 페이지, 관리자 로그인·로그아웃, 시험 장비 수정 요청을 확인하고 D1 접수 기록을 대조한다. 이전 호스트를 담은 QR과 PDF 링크의 도달 여부를 확인하고 재발급 대상과 기존 주소 유지 여부를 기록한다.
3. 운영 전용 Access와 Turnstile을 설정하고 운영 배포 설정의 D1·R2·호스트를 대조한다. 무료 요금제와 검증·운영 합산 사용량을 Cloudflare에서 확인한다. 공식 분류 원본과 실제 공개 승인 자료를 확보한다. 이전 인수 기록에서 확인한 원본 파일명은 `구조장비 내용연수.pdf`다. 파일 라이브러리 또는 담당자에게 원본을 확보하고 STEP 6 장비 등록 전에 하위 분류와 내용연수를 대조한다. 공식 로고의 원본 파일명은 `구조위키 구조 장비 배지.png`이며 서비스에는 공식 원형 로고가 반영돼 있다.
4. STEP 5-3 승인 후 운영용 Secret을 등록하고 운영 Worker를 배포한다. 운영 주소의 공개·관리자 접근, Turnstile, Analytics, 장비 QR·통합 PDF와 백업을 [검증표](ACCEPTANCE.md)에 따라 확인한다. 검증용 장비와 게시글은 운영 복사 대상에서 제외한다. 운영 구축 후 초기 검증 배포 토큰의 만료일과 회수 여부를 확인한다. 운영 업로드 한도와 백업 보존·오프사이트 정책도 확정한다.

## 반복 작업과 장애 대응

| 시기 | 확인할 작업 |
| --- | --- |
| 수시 | 공개 자료·개인정보 점검, 수정 요청 응대, PDF 실패 및 접근 오류 확인 |
| 변경 직후 또는 일간 | 전체 백업과 오프사이트 사본, 오류율과 무료 사용량 점검 |
| 배포 직전 | 승인, CI, 백업·복원 검증, 마이그레이션 순서와 이전 Worker 버전 확인 |
| 월간 | 격리 복원과 데이터 대조, 관리자 권한·요금제·보존 기간 점검 |

관리자가 바뀌면 Access 정책과 Worker의 `ADMIN_EMAILS`를 함께 갱신하고 필요하면 이전 세션을 취소한다. 장애 기록에는 발생 시각(한국시간), 영향, 오류 코드, URL, Git 커밋, Worker 버전과 D1 마이그레이션을 남긴다. Worker 롤백은 스키마 호환성을 확인하고, 데이터 손상은 격리 복원으로 무결성을 검증한 뒤 승인에 따라 복구 대상으로 전환한다. [운영 절차](OPERATIONS.md) · [관리자 안내](ADMIN_GUIDE.md)
