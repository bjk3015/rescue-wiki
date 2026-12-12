# 구조위키 개발·운영 인수인계

기준일은 2026-12-12(한국시간)이다. GitHub 저장소 `bjk3015/rescue-wiki`를 개발 기준으로 사용한다. 이 문서와 연결된 문서를 읽으면 새 Chat이나 Work에서도 이전 대화 없이 이어갈 수 있다. 기존 개발 대화는 보관하고 현재 지정된 WORK 대화방을 협업 창구로 사용한다.

## 새 작업 시작

1. 최신 `main`과 열린 PR을 확인한다. [AGENTS.md](../AGENTS.md), [README](../README.md), [요구사항](REQUIREMENTS.md), [단계별 로드맵](ROADMAP.md), [인수 검증표](ACCEPTANCE.md)를 읽는다.
2. 운영 Worker 이름은 `info`다. STEP 6-1 사용자 화면은 [PR #18](https://github.com/bjk3015/rescue-wiki/pull/18) 병합 커밋 `b821b95`에서 운영에 반영됐다. [PR #17](https://github.com/bjk3015/rescue-wiki/pull/17)의 운영 인수인계도 main에 병합됐다.
3. Node.js 24에서 `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run check`로 로컬 검증한다. PR과 `main`의 GitHub Actions 결과도 확인한다. [기존 main CI](https://github.com/bjk3015/rescue-wiki/actions/runs/48239631459)

기능 판단은 [요구사항](REQUIREMENTS.md)과 [UI 설계](DESIGN.md)를, 관리자 작업은 [관리자 안내](ADMIN_GUIDE.md)를 따른다. 로드맵과 스크린샷에 남아 있는 과거 단계 화면은 당시 검증 기록이다.

## 환경과 배포 상태

| 항목 | 검증 | 운영 |
| --- | --- | --- |
| 공개 주소 | `https://rescue-wiki-staging.rescuewiki.workers.dev` | `https://info.rescuewiki.workers.dev` |
| Worker | `rescue-wiki-staging`, 활성 버전 `fb151f8e-64a6-4745-94d6-c43c58c3e5fb` | `info`, 활성 버전 `ede67a19-c7e8-4257-b2ca-48325db39fc5` |
| D1 / R2 | 모두 `rescue-wiki-staging`. 시험 자료와 이력 유지 | 모두 `rescue-wiki-production`. D1 마이그레이션 0001~0009 적용. STEP 6-1 배포 후 장비 2건·게시 연결 1건·생성 PDF 1건 유지, R2 공개 접근 비활성화 |
| Access / Turnstile | 새 호스트의 관리자 경로 4개, 기존 이메일 정책과 위젯 호스트 확인 | 전용 Access 앱과 Turnstile 위젯 구성 확인. 초기 이메일 목록은 검증환경과 동일 |
| 검수 | 새 주소에서 공개 열람과 Access 로그인 확인. 수정 요청이 D1에 접수됨 | STEP 5-3 배포·실사용 검수 완료. 시험 장비 휴지통 이동, 시험 접수 2건 종결 |

검증 Worker의 새 주소 재배포 전에 D1 33개 테이블과 R2 24개 객체를 백업하고 격리 복원을 확인했다. 배포 후 R2 목록과 D1 참조 무결성을 확인했다. 백업은 작업 환경의 보호된 저장 경로에 있으며, 새 실행 환경에서 필요하면 관리자에게 보관 위치와 접근 권한을 확인하고 [백업 절차](BACKUP.md)의 무결성 검사를 수행한다. 작업 환경 경로는 영구 저장 위치로 간주하지 않는다.

환경별 `cloudflare.staging.local`과 `cloudflare.production.local`은 [배포 절차](DEPLOYMENT.md)에 따라 실제 리소스 값으로 준비한다. Access는 각 호스트의 `/admin`, `/admin/*`, `/api/admin`, `/api/admin/*`를 보호한다. `PUBLIC_SITE_ORIGIN`, `ADMIN_ORIGIN`, Access 팀·AUD와 Turnstile 공개 키는 해당 환경과 일치해야 한다. Worker의 `ADMIN_EMAILS`, `TURNSTILE_SECRET`, `CORRECTION_RATE_SECRET`, `VIEW_RATE_SECRET` 및 최소 권한 `CF_ANALYTICS_TOKEN`은 Cloudflare Secret으로 관리한다. 비밀값, 관리자 이메일, 실제 백업 파일은 Git에 기록하지 않는다.

## STEP 6-1 운영 반영과 다음 순서

2026-12-12 PR #17과 #18을 main에 병합했다. 병합 커밋 `b821b95`의 main CI가 통과했다. 운영 D1·R2 전체 백업을 무결성 검사하고 격리 복원했으며, 기존 R2 PDF 1개를 원격에서 다시 내려받아 크기와 SHA-256이 백업과 일치함을 확인했다. 배포 dry-run 후 `info`를 `ede67a19`로 갱신했다. 배포 전후 장비 2건, 게시 연결 1건, 수정이력 2건, 수정 요청 1건, 건의 1건, 생성 PDF 1건, D1 마이그레이션 9개가 일치했다. 운영 Secret 5종과 Access 관리자 경로 4개·Allow 정책, Turnstile 호스트를 유지했다. 검증 Worker는 `fb151f8e`로 유지했다. 사용자는 운영 주소에서 RESCUE WIKI 브랜드, 구조장비 제목, 구조 인사이트 건의 버튼, 관리자 로그인과 기존 장비 상세·사진·PDF 열람이 정상이라고 확인했다. STEP 6-2는 별도 설계 확정 후 진행한다.

## STEP 5-3 완료 기록

1. 운영 D1 33개 테이블과 마이그레이션 9개를 초기 백업하고 격리 복원했다. 운영 R2는 비공개이며 초기 객체는 0개였다. 검증용 자료는 운영에 복사하지 않았다.
2. `main`의 `beda7ee`를 2026-12-11에 `info` 운영 호스트로 배포했다. 활성 버전의 운영 D1·R2·Browser Run 바인딩, 운영 주소와 Secret 5종의 이름을 확인했다.
3. 익명 공개 열람, 관리자 로그인·로그아웃과 사용량 새로고침을 확인했다. 운영 D1 캐시에서 Workers·D1·R2 조회 성공을 확인했고 Browser Run은 당시 데이터가 없었다. 사용자 시크릿 창 시험에서 미승인 이메일의 관리자 화면과 세션 API 접근이 모두 차단됐다.
4. 시험 장비 게시·공개 열람, 수정 요청·구조지식 건의 접수, 1쪽 통합 PDF 생성·열람과 장비·PDF QR의 운영 상세 주소 연결을 확인했다. 2026-12-11 운영 D1 재조회에서 시험 장비의 휴지통 시각 `05:50:46 UTC`, 공개 게시 연결 0건, 수정 요청 `resolved`, 구조지식 건의 `closed`를 확인했다. 휴지통의 이력과 백업은 보존한다.
5. STEP 6에서 `구조장비 내용연수.pdf` 원본으로 하위 분류와 내용연수를 대조하고 실제 공개 승인 장비를 등록한다. 공식 로고의 원본 파일명은 `구조위키 구조 장비 배지.png`다. 초기 검증 배포 토큰의 만료일과 회수 여부, 운영 업로드 한도, 백업 보존·오프사이트 정책을 점검한다.

## 관리자 추가·삭제 절차

1. 권한 변경 승인을 확인하고 대상 환경의 Access 앱과 Worker를 대조한다.
2. 추가 시 Access의 이메일 Allow 정책에 계정을 추가하고 같은 이메일을 Worker의 `ADMIN_EMAILS` Secret 목록에 반영한다. 검증환경에서 로그인과 권한을 확인한 뒤 운영에 적용한다.
3. 삭제 시 Access와 `ADMIN_EMAILS` 양쪽에서 이메일을 제거한다. 기존 Access 세션을 취소하고 해당 계정의 재접근을 확인한다.
4. 변경 시각, 대상 환경, 승인, 확인 결과를 보호된 운영 기록에 남긴다. 이메일 목록과 Secret 값은 GitHub에 기록하지 않는다.

## 반복 작업과 장애 대응

| 시기 | 확인할 작업 |
| --- | --- |
| 수시 | 공개 자료·개인정보 점검, 수정 요청 응대, PDF 실패 및 접근 오류 확인 |
| 변경 직후 또는 일간 | 전체 백업과 오프사이트 사본, 오류율과 무료 사용량 점검 |
| 배포 직전 | 승인, CI, 백업·복원 검증, 마이그레이션 순서와 이전 Worker 버전 확인 |
| 월간 | 격리 복원과 데이터 대조, 관리자 권한·요금제·보존 기간 점검 |

관리자가 바뀌면 Access 정책과 Worker의 `ADMIN_EMAILS`를 함께 갱신하고 필요하면 이전 세션을 취소한다. 장애 기록에는 발생 시각(한국시간), 영향, 오류 코드, URL, Git 커밋, Worker 버전과 D1 마이그레이션을 남긴다. Worker 롤백은 스키마 호환성을 확인하고, 데이터 손상은 격리 복원으로 무결성을 검증한 뒤 승인에 따라 복구 대상으로 전환한다. [운영 절차](OPERATIONS.md) · [관리자 안내](ADMIN_GUIDE.md)

## STEP 6-2 측정장비 설계 인수

측정장비 시스템의 확정 범위와 기존 12열 엑셀 호환 설계는 [요구사항](REQUIREMENTS.md#step-6-2--측정장비-관리-확정-요구사항), [화면](DESIGN.md#step-6-2--측정장비-화면-설계), [데이터·보안·용량](DATABASE.md#step-6-2--측정장비-데이터-설계), [구현 순서](ROADMAP.md#step-6-2--측정장비-관리-세부-설계)에 기록한다. 현재 단계는 문서 설계만 진행했으며 새 테이블·API·메뉴·배포는 없다. STEP 6-3 시작 전에 사용자 설계 승인을 받고 실제 엑셀 원본으로 분류·상태·구분 값, 헤더·셀 형식, 부서 표기와 예상 자료량을 확정한다. 원본에 없는 장비관리번호와 과거 교정이력은 자동 생성하지 않는다. 기존 구조장비와의 모델 연결은 관리자 명시 승인 방식이다.

### STEP 6-3B 진행 메모

PR #20은 CI 통과 후 main `6a0fae1`에 병합됐다. 작업 브랜치 `feat/measurement-information`은 측정 **모델정보** 전용 공개/관리 기능과 마이그레이션 `0010`을 개발 중이다. 실물·검교정·성적서·사업·엑셀 기능과 실제 내부 대장 데이터는 이 단계의 대상이 아니다. 검증환경 기존 D1·R2 전체 백업은 저장소 밖 `/workspace/work/step63b-staging-backup`에 있으며 무결성 검사와 격리 복원까지 마쳤다. 운영 Worker·D1·R2는 변경하지 않는다. 실제 관리대장 원본은 GitHub에 포함하지 않는다.

STEP 6-3B 개발 검증: 기존 자동검증과 새 측정모델 테스트, 모바일/PC 화면 폭 검증, 검증 배포 dry-run 통과. 검증환경 전체 백업의 24개 R2 파일 및 D1 무결성 검사·격리 복원 완료. 검증환경 배포 후 실제 화면/파일 기능을 확인하고 이 기록을 갱신해야 한다. 운영환경 마이그레이션 `0010`과 Worker 갱신은 승인되지 않았다.
