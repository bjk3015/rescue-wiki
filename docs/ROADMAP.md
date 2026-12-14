# 구조위키 개발계획 및 진행현황

2026-12-12(한국시간) 기준으로 STEP 6-1 사용자 화면 개선을 main에 병합하고 검증·운영 Worker에 배포했다. [인수인계](HANDOVER.md)는 환경과 다음 작업의 기준이며, [요구사항](REQUIREMENTS.md)과 [인수 검증표](ACCEPTANCE.md)는 각각 현재 동작과 검증 결과를 설명한다.

| 단계 | 완료한 작업 | 남은 작업 |
| --- | --- | --- |
| 3-1 (PR #1) | 개발 지침·요구사항·화면 설계·개발계획 | 최신 구현을 반영해 문서 유지 |
| 3-2 (PR #2) | 기본 앱, Worker, 빌드와 상태 확인 API | — |
| 3-3 (PR #3) | D1·R2 기반, 고유 주소와 공개본 모델 | 공식 분류 자료 등록은 운영 준비에서 진행 |
| 3-4 (PR #4) | 공통 UI, 중분류 8개, 반응형 화면과 테마 | 실제 기기 항목은 인수 검증표 참조 |
| 3-5 (PR #5) | 통합검색, 분류 탐색, 카드·목록, 공개 상세와 파일 제공 | 공개 승인된 운영 장비 데이터 준비 |
| 3-6 (PR #6) | Access 검증, 장비 등록·복제·편집, 수정본과 공개본 분리 | 새 검증 주소의 로그인·로그아웃 재검수 |
| 3-7 (PR #7) | 제원·문서 편집, 사진·원본 PDF·영상 연결 | 모바일 실기기의 사진 입력과 화질 검수 |
| 3-8 (PR #8) | PDF 생성·뷰어, 공통 참고자료·각주와 게시 | 운영 QR·PDF 확인. 최신 생성 범위는 STEP 4-6 참조 |
| 3-9 (PR #9) | 즐겨찾기, QR, 통계, 수정 요청, 이력·휴지통, 백업·복원 | 물리 QR 스캔 및 운영 복구 검수 |
| 3-10 (PR #10, 검증 배포) | CI, 환경 분리, 전체 백업·격리 복원과 배포 절차. 검증환경 실제 업로드·게시·PDF 생성 확인 | 운영 배포는 STEP 5-3 |
| 4-1~4-3 (PR #11) | 공식 로고·UI, 구조 인사이트, 사용량, 이미지 업로드, 게시 이력·복원, 안전한 자료 정리 | 실기기 HEIC·HEIF와 운영 사용량 검수 |
| 4-4-1~4-4-2 (PR #12·#13) | Analytics 진단·수동 갱신, UTC 캐시 전환, 런타임 요청 처리 수정 | 운영 Secret과 실제 계정 지표 확인 |
| 4-5~4-7 (PR #14, 마이그레이션 0008) | 실측, 사진·PDF 업로드 최적화, 수동 저장, 동일 파일·통합 PDF 재사용, PDF 없이 게시 | 다양한 입력 크기와 동시 요청에서의 성공률 확인 |
| 4-8 (PR #15, 마이그레이션 0009) | 검증 자료 자동 승인, 게시 전 차단, PDF 미리보기, 7쪽 실환경 생성·중복 방지 확인 | 휴대전화 실기기 검수 |
| 5-1 | 계정 하위 도메인 `rescuewiki`, 운영 Worker `info`, 정식 주소 확정 | 기존 검증 주소가 들어간 QR·PDF 링크의 도달 여부 검수 |
| 5-2 | 새 검증 호스트로 재배포, 검증 백업·복원, 운영 전용 D1·R2 생성과 마이그레이션 0001~0009 | 새 검증 호스트 실검수, 운영 Access·Turnstile, 운영 설정 검토와 STEP 5-3 승인 |
| 5-3 | 운영 `info` 배포, Secret 5종 바인딩, 공개·관리자·미승인 차단, 접수·Analytics·QR·통합 PDF 검수. 시험 장비 휴지통 이동과 시험 접수 종결 확인 | 실기기·물리 QR, 장기 사용량·오프사이트 백업 정기 검증 |
| 6-1 (PR #18) | 영문 브랜드, 뒤로가기, 구조장비 제목, 대표사진 확대, 인사이트 건의창 분리. 검증환경 확인 후 운영 Worker `ede67a19` 배포 | 운영 브라우저의 브랜드·장비·사진·PDF·관리자 정상 확인 완료 |

## 다음 순서

1. [인수 검증표](ACCEPTANCE.md)에 따라 남은 실기기·물리 QR, 장기 사용량·오프사이트 복원 검증을 진행한다.
2. STEP 6-2는 별도 설계 확정 후 진행한다. 공식 하위 분류·내용연수와 실제 장비 등록은 승인된 원본 자료로 검토한다.
3. 후속 설계 과제는 본부 단위 확장, 관서별 관리자 권한 분리, 관서별 장비 보유현황 관리다. 구현 범위와 권한·데이터 모델은 후속 단계에서 확정한다.

## 변경·종료된 방향

초기 명칭인 구조백과와 소방 구조장비 정보 관리 시스템은 각각 구조위키와 구조정보 공유 플랫폼으로 확정됐다. 초기 HTML 중심 구상과 TOOL 임시 로고는 React·TypeScript·Cloudflare 구성과 공식 원형 로고로 이어졌다. 메인 최근 등록 장비 영역, 센터·제조사별 독립 메뉴와 NAS 직접 연동은 현재 범위에서 제외한다. 제조사 검색은 통합검색에서 제공한다.

STEP 4에서 자동 임시저장은 수동 저장으로, 파일별 승인 조작은 업로드 검증 후 자동 승인으로 바뀌었다. 자동생성은 통합 PDF만 제공하며 게시와 별도로 실행한다. 기존 개별 PDF와 수정이력은 보존한다. 일반 요청은 CPU 10ms를 목표로 하고 무거운 작업은 반복 성공과 오류로 평가한다. STEP 5 검증 호스트 변경 이전의 QR 및 PDF 링크는 전환 검수 대상으로 남아 있다.

## 과거 검증 기록 안내

아래 기록은 각 단계 당시의 결과다. 당시의 대기 항목과 개별 PDF 등 이전 방식은 위 표와 [현재 요구사항](REQUIREMENTS.md)의 최신 상태를 따른다.

## 진행 기록

| 날짜 | 단계 | 작업 및 검증 결과 |
| --- | --- | --- |
| 2026-12-06 | 0단계 | 한국어 문서 5개 작성. Markdown 렌더링, 문서 간 링크와 Git 공백 검사 통과. 기능 테스트와 운영 배포는 후속 단계에서 진행. |
| 2026-12-06 | 1단계 · STEP 3-2 | npm 잠금 파일 기반 설치, TypeScript, ESLint, 프로덕션 빌드 통과. Chromium에서 PC 4열·모바일 2열, 중분류 8개와 번호, 테마·글꼴, 키보드 포커스 및 관리자 임시 화면 확인. 개발 서버와 빌드 미리보기의 로컬 Worker에서 상태 확인 API 200, 미등록 경로 404, 미지원 메서드 405 확인. D1·R2·Browser Run 연동, 관리자 인증 및 운영 배포 검증은 미실행. |
| 2026-12-06 | 데이터 기반 | D1 마이그레이션 2개와 R2 연동 설계를 작성했다. Wrangler 로컬 D1에서 마이그레이션 적용, 중분류 8개, 초기 공개 장비 0개 및 외래 키 무결성을 확인했다. SQLite에서 분류 계층, 고유 주소, PDF 제작 방식, 게시 실패 시 기존 공개본 유지, 충돌 시 게시 거부, 파일 비노출 및 각주 교체를 검증했다. 타입 검사·린트·빌드 통과. Worker 파일 제공·PDF 생성과 원격 리소스 검증은 미실행. |
| 2026-12-06 | 1단계 · STEP 3-3 보완 검증 | `npm run check:data`로 로컬 R2 5종 등록·조회·삭제, D1 메타데이터와 바이트 일치, D1 외래 키 위반 거부 및 `foreign_key_check` 통과, 게시 실패 복구와 공개 제한을 확인했다. D1 바인딩에서 `PRAGMA integrity_check`는 허용되지 않아 별도 SQLite에서 같은 마이그레이션과 시나리오를 실행해 `ok`를 확인했다. |
| 2026-12-06 | 2단계 · STEP 3-4 | 공통 헤더·하단·버튼·카드·입력창·배지, 기존 중분류 8개, 공개 장비 빈 상태, 검색·분류 안내 경로, 시스템·라이트·다크 테마를 구현했다. Chromium에서 360·390px 2열, 768·1440px 4열, 두 테마의 가로 넘침·글자 잘림 여부, 테마 저장·시스템 변경 반영, 터치 영역 및 키보드 포커스를 확인했다. 검색어 전달, 분류·메뉴·홈 경로, 상태 API도 확인했다. 타입 검사·린트·빌드·로컬 D1/R2 데이터 테스트 통과. 검색·장비 목록·상세의 데이터 연결, 즐겨찾기 저장, 오류 접수, 관리자 인증·관리 및 운영 배포는 미구현 또는 미실행이다. |

| 2026-12-06 | 2단계 · STEP 3-5 | 현재 공개본을 기준으로 통합검색, 하위 분류 탐색, 카드형·목록형 보기, 고유 주소의 장비 상세 및 승인 파일 제공을 연결했다. 기존 마이그레이션과 공개 조회용 뷰를 사용했다. |

### STEP 3-5 검증

- **통과** — `npm run typecheck`, `npm run lint`, `npm run build`, `npm run check:data`, `npm run check:public`. 로컬 D1·R2에서 공식 장비명, 별칭, 제조사, 모델명, 분류번호 검색과 선행 0 보존을 확인했다. 현재 공개본만 조회되는지, 비공개·휴지통·미등록 장비와 임시저장·이전 공개본의 데이터가 노출되지 않는지 검사했다. 승인된 사진·PDF의 바이트와 파일 응답 헤더를 확인하고 비공개·미연결·승인 취소 파일이 차단되는지 검사했다.
- **통과** — Chromium에서 PC 1,440px와 모바일 390px의 라이트·다크·시스템 테마, 가로 넘침, 결과 없음·빈 목록·조회 중·조회 실패, 카드형·목록형 전환과 새로고침 시 저장값 복원, 하위 분류와 상위 이동, 직접 URL·뒤로가기, 키보드 목차 이동과 접기·펼치기, 문서 링크·노드·이미지 제한, PDF 다운로드를 확인했다.
- **실패 후 재검증 통과** — 초기 Cloud 환경의 기본 npm·Wrangler 캐시 경로에 쓰기가 실패해 임시 경로를 지정했다. 초기 브라우저 검증에서 목차 이동 후 키보드 포커스가 구역에 유지되지 않는 문제를 발견해 수정했다. 공개 API 테스트의 Node.js 모듈 가져오기를 명시한 뒤 린트와 API 테스트를 다시 통과했다.
- **미실행** — 운영 D1·R2 및 운영 배포 검증. 하위 분류와 실제 장비의 등록·검증은 내용연수 원본 PDF와 공개 장비 자료가 제공된 후 진행한다. 아래 화면은 격리된 검증용 분류·장비를 사용했다.

| 화면 | PC · 라이트 | 모바일 · 다크 |
| --- | --- | --- |
| 검색 결과 | [카드형](screenshots/public-search-desktop.png) | [목록형](screenshots/public-search-mobile.png) |
| 분류별 목록 | [카드형](screenshots/public-category-desktop.png) | [목록형](screenshots/public-category-mobile.png) |
| 장비 상세 | [PC](screenshots/public-equipment-desktop.png) | [모바일](screenshots/public-equipment-mobile.png) |

- STEP 3-4 PC 1440px [라이트](screenshots/main-desktop-light.png) · [다크](screenshots/main-desktop-dark.png)
- STEP 3-4 모바일 390px [라이트](screenshots/main-mobile-light.png) · [다크](screenshots/main-mobile-dark.png)

[PC 화면](screenshots/bootstrap-desktop.png) · [모바일 화면](screenshots/bootstrap-mobile.png)

단계별 기록에는 실제 검증 방법과 결과를 남긴다. 실패하거나 실행하지 않은 검사는 구분해 적고, 구현 및 검증이 확인된 범위만 완료로 표시한다.

### STEP 3-6 · 관리자 인증 및 장비 관리

2026-12-07 기준. Cloudflare Access 검증과 관리자 권한, D1 대시보드·목록·등록·자동 임시저장·복제, 인증된 미리보기, 비공개 전환과 휴지통 이동을 구현했다. [관리자 설계 및 운영 설정](ADMIN.md)에 인증 설정, 복제 범위와 기존 게시 조건을 기록했다.

- **통과** — `npm run typecheck`, `npm run lint`, `npm run build`, `npm run check:data`, `npm run check:public`, `npm run check:admin`. 로컬 서명 JWT로 미인증·권한 부족·만료·서명 오류·잘못된 출처의 요청 거부를 검증했다. D1에서 등록, 수정본 분리, 동시 저장 충돌, 복제와 주소 유지, 미리보기, 비공개 및 파일 접근 제한, 휴지통 및 게시 거부를 확인했다.
- **통과** — Chromium에서 PC 1,440px 라이트, 모바일 390px 다크 및 시스템 테마, 키보드 포커스와 가로 넘침 여부를 확인했다. 신규 등록, 자동저장과 새로고침 후 값 유지, 공개본·수정본 미리보기 및 테스트 로그아웃을 확인했다.
- **실패 후 재검증 통과** — 초기에 Worker 배치 결과 타입 검사와 운영 빌드 검증의 테스트 시작 순서에서 실패했다. 브라우저 검증에서는 로컬 로그아웃 경로가 정적 파일로 전달되는 문제를 발견했다. 테스트 Worker 우선 라우팅을 수정한 뒤 다시 확인했다.
- **미실행** — 실제 Access 정책·계정·도메인 설정, 운영 인증·세션·키 교체 검증, 운영 D1·R2 검증 및 배포. PDF 생성·검토 및 최종 게시 전환은 후속 단계다.

| 화면 | PC · 라이트 | 모바일 · 다크 |
| --- | --- | --- |
| 관리자 인증 안내 | [인증 안내](screenshots/admin-auth.png) | |
| 대시보드 | [PC](screenshots/admin-dashboard-desktop-light.png) | [모바일](screenshots/admin-dashboard-mobile-dark.png) |
| 장비 목록 | [PC](screenshots/admin-list-desktop-light.png) | [모바일](screenshots/admin-list-mobile-dark.png) |
| 신규 등록 | [PC](screenshots/admin-new-desktop-light.png) | [모바일](screenshots/admin-new-mobile-dark.png) |
| 장비 수정 | [PC](screenshots/admin-edit-desktop-light.png) | [모바일](screenshots/admin-edit-mobile-dark.png) |


### STEP 3-7 · 문서 편집기 및 자료 관리

2026-12-08 기준. 장비 편집 7개 구역, 제원 복사·순서 변경, 웹 문서와 PDF 등록, 대표사진·본문 사진, 유튜브 링크, 파일 관리와 공개 승인, 자동 임시저장 및 관리자 미리보기를 연결했다. 설계와 저장·검증 조건은 [문서 편집 및 자료 관리](CONTENT.md)에 기록했다.

- **통과** — `npm run typecheck`, `npm run lint`, `npm run build`, `npm run check:data`, `npm run check:public`, `npm run check:admin`, `npm run check:content`. 격리된 D1·R2에서 다른 장비 파일 연결 차단, PNG·JPG 및 PDF 검증, 형식·용량·픽셀 제한, 파일 승인과 공개 연결 조건, 문서 노드·링크·각주 검사, PDF 교체, 동시 편집 충돌, 공개본 유지와 복제를 확인했다.
- **통과** — Chromium PC 1,440px 및 모바일 390px에서 라이트·다크·시스템 테마와 가로 넘침 여부를 확인했다. 제원표 복사·추가·삭제·키보드 순서 변경, 구역 이동 시 입력 유지, Tiptap 서식과 표 및 사진의 저장 후 재열람, PDF 방식과 관련 자료 등록, 영상 순서 변경, 공개본과 작업용 미리보기를 확인했다. 저장 실패와 인증 만료를 재현하고 입력 보존·재시도·인증 갱신 후 저장을 확인했다.
- **실패 후 재검증 통과** — 초기 검사에서 Wrangler 로그·설정 경로 쓰기 오류가 발생해 검증용 임시 경로를 사용했다. 업로드 한도 검증은 로컬 Worker에 직접 HTTP 요청하도록 수정했다. 기존 영상 URL과 호환되는 저장 경로를 보완했다. 브라우저 검증 중 표 안에서 사진을 삽입하면 표가 분리되는 문제를 수정했다.
- **미실행** — 운영 Access 갱신과 운영 D1·R2 적용, 실제 현장 장비 데이터와 브라우저별 기본 PDF 뷰어 검증, 운영 배포. 생성 PDF·통합 PDF·공통 참고자료·각주 미리보기와 최종 공개 전환은 후속 단계 범위다.

| 화면 | PC · 라이트 | 모바일 · 다크 |
| --- | --- | --- |
| 기본정보 및 저장 상태 | [PC](screenshots/content-basic-desktop-light.png) | [모바일](screenshots/content-basic-mobile-dark.png) |
| 대표사진 관리 | [PC](screenshots/content-cover-desktop-light.png) | [모바일](screenshots/content-cover-mobile-dark.png) |
| 제원표 | [PC](screenshots/content-specs-desktop-light.png) | [모바일](screenshots/content-specs-mobile-dark.png) |
| 문서 편집과 본문 사진 | [PC](screenshots/content-editor-desktop-light.png) | [모바일](screenshots/content-editor-mobile-dark.png) |
| PDF 직접 업로드 | [PC](screenshots/content-pdf-track-desktop-light.png) | [모바일](screenshots/content-pdf-track-mobile-dark.png) |
| 시연영상 | [PC](screenshots/content-videos-desktop-light.png) | [모바일](screenshots/content-videos-mobile-dark.png) |
| 관련 PDF | [PC](screenshots/content-related-desktop-light.png) | [모바일](screenshots/content-related-mobile-dark.png) |
| 자료 관리 | [PC](screenshots/content-materials-desktop-light.png) | [모바일](screenshots/content-materials-mobile-dark.png) |
| 장비 미리보기 | [PC](screenshots/content-preview-desktop-light.png) | [모바일](screenshots/content-preview-mobile-dark.png) |

### STEP 3-8 · PDF 자동생성·뷰어·공통 참고자료 및 게시

2026-12-08. 웹 작성 PDF와 통합 PDF 생성, 업로드 원본 제공, PDF.js 뷰어, 참고자료 버전 관리, Tiptap 각주 및 검토 후 게시를 연결했다. 운영 설정과 재현 방법은 [PDF 문서](PDF.md)에 기록했다.

- **통과** · `npm run typecheck`, `npm run lint`, `npm run build`, `npm run check:data`, `npm run check:public`, `npm run check:admin`, `npm run check:content`, `npm run check:pdf`.
- **통과** · 격리된 Chromium에서 생성한 개별 3쪽·통합 8쪽 PDF를 Poppler로 읽었다. 한글 서식, A4 여백, 사진과 여러 쪽에 걸친 표, QR 장비 주소, 쪽번호, 출처와 고정 참고자료 링크를 확인했다. 업로드 바이트 보존, 능동 콘텐츠·쪽수 한도 차단, 생성 실패 후 재시도를 검사했다.
- **통과** · Chromium PC 1,440px와 모바일 390px에서 페이지 이동·입력, 확대·축소, 너비 맞춤, 전체화면, 텍스트 검색, 다운로드와 각주를 확인했다. 인쇄용 페이지를 렌더링하고 브라우저 인쇄 호출을 확인했다. 인증·공개 상태에 따른 Range 응답과 미리보기 종료 후 각주 포커스도 검사했다.
- **통과** · 격리된 D1·R2에서 공통 참고자료 등록·승인, 복수 장비 참조, 새 파일 교체 후 고정 URL 유지 및 이전 버전 보존을 확인했다. 최초 게시, 동시 게시 충돌, 생성 중과 검토 이후의 편집 충돌, 미인증 게시 차단, 생성 실패 시 공개본 유지, 게시 교체 후 슬러그 유지와 비공개 전환 후 파일 차단을 검사했다.
- **실패 후 재검증 통과** · Wrangler 기본 설정 경로에 쓰기 권한이 없어 검증용 임시 경로를 사용했다. 로컬 Worker의 리디렉션 옵션, 전체화면 전환, 각주 버튼 클릭 영역과 통합본 쪽번호 표시를 수정하고 다시 확인했다.
- **미실행** · 실제 Cloudflare Browser Run과 운영 Access·D1·R2 검증, 실제 운영 QR 주소 확정, 물리 프린터 출력, 유료 플랜 활성화 및 운영 배포.

| 화면 | 검증 기록 |
| --- | --- |
| PDF 생성 진행 | [화면](screenshots/pdf-step38-generation.png) |
| 개별 PDF | [첫 페이지](screenshots/pdf-step38-individual.png) · [예시 PDF](screenshots/pdf-step38-individual.pdf) |
| 통합 PDF | [첫 페이지](screenshots/pdf-step38-combined.png) · [예시 PDF](screenshots/pdf-step38-combined.pdf) |
| 게시 검토 | [화면](screenshots/pdf-step38-publishing-review.png) |
| 공통 참고자료 | [화면](screenshots/pdf-step38-reference-management.png) |
| Tiptap 각주 삽입 | [화면](screenshots/pdf-step38-footnote-editor.png) |
| PDF 뷰어 | [PC](screenshots/pdf-step38-viewer-desktop.png) · [모바일](screenshots/pdf-step38-viewer-mobile.png) |
| 각주 미리보기 | [PC](screenshots/pdf-step38-footnote-desktop.png) · [모바일](screenshots/pdf-step38-footnote-mobile.png) |
| 게시 후 장비 상세 | [화면](screenshots/pdf-step38-published-detail.png) |

### STEP 3-9 · 운영 편의 기능 및 유지관리 체계 구축

2026-12-08. 즐겨찾기, 오류 접수와 처리, QR 발급, 통계, 수정이력·휴지통, 백업과 환경설정을 연결했다. [운영 절차](OPERATIONS.md) · [백업과 복구 절차](BACKUP.md)

- **통과** · `typecheck`, `lint`, `build`, `check:data`, `check:public`, `check:admin`, `check:content`, `check:pdf`, `check:operations`.
- **통과** · 로컬 Chromium에서 PC 1,440px와 모바일 390px 화면, 즐겨찾기 유지 및 비공개 접근, QR 이미지 디코딩과 A4 라벨 생성을 확인했다. 로컬 Workers에서 인증, 접수 반복 제한, 한국 날짜 경계, CSV, 고유 주소를 유지하는 이력·휴지통 복원, 운영 주소가 없는 게시 차단과 참고자료 PDF의 버전별 Range를 검사했다.
- **통과** · 운영과 분리된 테스트 D1·R2로 백업과 복원, 공개 포인터·슬러그·수정이력 비교, R2 체크섬 비교, 손상·누락 및 다른 스키마를 검증했다.
- **실패 후 재검증 통과** · 초기 검사에서 브라우저 테스트가 PC와 모바일에 동일한 저장소를 사용했고, 과거 데이터에서 휴지통에 잔류한 공개 포인터로 복원이 차단됐다. 테스트 저장소를 분리하고 복원 배치에서 해당 포인터를 제거하도록 수정했다.
- **미실행** · 운영 Access·D1·R2, 실제 Turnstile, Browser Run 운영 한도, 운영 데이터의 백업·복구와 부착 환경에서의 인쇄물 스캔. 운영 배포와 유료 기능도 미실행이다.

| 화면 | PC | 모바일 |
| --- | --- | --- |
| 즐겨찾기 | [PC](screenshots/ops-favorites-desktop.png) | [모바일](screenshots/ops-favorites-mobile.png) |
| 오류 및 수정 요청 접수 | [PC](screenshots/ops-correction-desktop.png) | [모바일](screenshots/ops-correction-mobile.png) |
| 관리자 수정 요청 관리 | [PC](screenshots/ops-requests-desktop.png) | [모바일](screenshots/ops-requests-mobile.png) |
| QR코드 발급 | [PC](screenshots/ops-qr-desktop.png) | [모바일](screenshots/ops-qr-mobile.png) |
| A4 QR 라벨 | [PC](screenshots/ops-qr-print-desktop.png) | [모바일](screenshots/ops-qr-print-mobile.png) |
| 조회수 통계 | [PC](screenshots/ops-statistics-desktop.png) | [모바일](screenshots/ops-statistics-mobile.png) |
| 대시보드 | [PC](screenshots/ops-dashboard-desktop.png) | [모바일](screenshots/ops-dashboard-mobile.png) |
| 수정이력 및 복원 | [PC](screenshots/ops-history-desktop.png) | [모바일](screenshots/ops-history-mobile.png) |
| 휴지통 | [PC](screenshots/ops-trash-desktop.png) | [모바일](screenshots/ops-trash-mobile.png) |
| 백업 관리 | [PC](screenshots/ops-backup-desktop.png) | [모바일](screenshots/ops-backup-mobile.png) |
| 환경설정 | [PC](screenshots/ops-settings-desktop.png) | [모바일](screenshots/ops-settings-mobile.png) |

### STEP 3-10 · 종합 테스트 및 운영 배포 준비

- **운영 배포 준비** · GitHub Actions, 분리한 Wrangler 설정과 배포 전 대상 검증, 조회수 중복 및 지역별 제한, 전체 백업과 격리 복원, 한국어 관리자·운영 문서를 추가했다.
- **로컬 통과** · 기본 9개 검증과 `check:readiness`, `npm audit`. Chromium 360·390·768·1,440px, 대용량 백업 중단·재개와 2,001행 및 9 MiB 객체의 복원을 확인했다.
- **검증환경 승인 대기** · Access, D1, R2, Browser Run, Turnstile, 무료 한도, 실제 기기, 인쇄된 QR 및 원격 백업·복구.
- **운영환경 승인 및 자료 대기** · 검증 결과 보고, 정식 주소와 실제 관리자, 구조장비 내용연수 원본·공개 승인 자료·최종 TOOL 로고. [인수 검증표](ACCEPTANCE.md) · [배포 절차](DEPLOYMENT.md)

## STEP 4-1 사용자 요구사항 반영

PC 작업 공간, 공식 로고, 플랫폼 명칭, 사진 변환·연결 표시, 사용량, 자료 목록, 통합 PDF, 반응형 화면과 구조 인사이트를 구현한다. 체크 결과는 [인수 검증](ACCEPTANCE.md#확인한-범위)에 기록한다. 원격 청구·CPU 로그 및 검증환경 배포 검증은 별도 승인 범위다.

로컬 설치, 타입 검사, 린트, 빌드, 기존 검증 7종, STEP 4-1 신규 검증 및 의존성 감사를 통과했다. 실제 계정 청구량과 PDF 요청별 CPU, 실기기의 HEIC 입력, 백업을 이용한 삭제는 STEP 4-2의 후속 범위로 기록했다.

## STEP 4-2 PR #11 검토 및 보완

미사용 파일 백업·삭제와 연계 검증, 인사이트 게시본·수정본 보존, 동시 업로드 한도, Cloudflare 사용량 구분, 사진 변환과 PDF 준비 비용을 보완했다. 테스트 결과와 실제 기기·Cloudflare 재배포 후 점검 항목은 [인수 검증표](ACCEPTANCE.md#남은-검증과-종료-기준)에 기록한다.

## STEP 4-4-1 Cloudflare 사용량 연동 오류 개선

사용량 조회 결과를 지표별로 분류하고, 마지막 정상 조회 시각과 수동 새로고침을 표시한다. 격리 D1에서 동시 조회 제한, 성공·실패 캐시, 부분 응답 및 관리자 인증을 검증한다. 기존 검증 Worker에는 등록된 Analytics Secret이 연결되어 있다. 해당 Secret을 사용한 실패 응답 확인은 이 변경의 검증 배포 승인 뒤 진행한다. [운영 절차](OPERATIONS.md#사용량과-업로드-한도)

## STEP 4-4-2 Analytics API 연결과 UTC 집계 캐시

배포된 호환성 설정과 동일한 격리 Workers 런타임에서 기존 Analytics 요청이 전송 전에 거절되는 현상을 재현했다. GraphQL 리다이렉트를 따르지 않고, UTC 일일·월간 집계의 캐시를 각각 만료하도록 수정했다. 격리 Workers 회귀검증은 정상 요청, 3xx 차단, 기간 전환과 30초 요청 제한을 확인한다. 기존 Secret을 사용한 원격 재확인은 병합·검증 배포 승인 후 진행한다.

격리 환경에서 참조 보호, 삭제 백업과 실패 재시도, 동시 업로드 한도, 인사이트 공개본·이력·조회수, Chromium의 사진 변환을 검증했다. 현재 검증 계정에 읽기 요청만 보낸 GraphQL 쿼리 4개에서 스키마 오류가 없었다. 실제 삭제와 Cloudflare의 요청별 성능 측정은 별도 승인 대상으로 남겼다.

## STEP 4-6 무료 운영 최적화 및 관리자 기능 간소화

장비·구조 인사이트 수동 저장과 미저장 입력 보호, 파일 ID 기준 자료 목록, 사용량과 요청 성능의 분리, 장비정보 게시와 통합 PDF 생성 분리를 적용했다. 장비 주소와 이전 공개본, 원본 파일, 수정이력은 그대로 보존한다. D1 마이그레이션 0008은 새 생성 작업과 업로드 검사에 필요한 열과 조회 규칙을 추가한다. 앱 백업 복원은 기존 스키마 5·6·7도 읽을 수 있다.

### 성능 비교

STEP 4-5의 14,380,036바이트 합성 대표사진과 본문 사진, 18쪽 PDF를 사용했다. 격리된 로컬 D1·R2와 Workerd·Chromium에서 전후 세 번씩 등록하고, 각 장비에 본문 사진 3장을 연결했다. 표는 요청 구간의 Workerd 프로세스 CPU와 RSS 증가량 중앙값이다. CPU에는 로컬 D1·R2 처리도 포함된다. RSS 증가량은 프로세스 메모리 샘플로, Cloudflare가 집계하는 요청 또는 인스턴스 메모리와 단위가 같아도 비교 범위가 다르다.

| 작업 | 로컬 CPU 전 → 후 | 로컬 RSS 증가 전 → 후 |
| --- | --- | --- |
| 대표사진 | 338.79 → 44.03 ms | 48.04 → 2.73 MiB |
| 본문 사진 | 184.62 → 35.38 ms | 1.98 → 2.49 MiB |
| 원본 PDF | 45.35 → 36.37 ms | 1.33 → 7.05 MiB |
| 동일 장비의 동일 원본 재첨부 | 신규 업로드 경로 → 19.54 ms | 신규 업로드 경로 → 2.15 MiB |
| 통합 PDF 작업 | 775.49 → 281.76 ms | 134.84 → 41.50 MiB |

대표사진은 Chromium에서 2,400×1,800과 1,131,836바이트에서 1,600×1,200과 191,857바이트로 줄었다. 별도 Node 검증 함수의 대표사진 CPU 중앙값은 319.58ms에서 6.30ms로 줄었다. 최적화 후 해당 함수의 최대 관측값은 12.80ms였다. PDF 작업은 총 22쪽을 유지했다. 인쇄 호출은 4회에서 1회, 로컬 인쇄 시간 중앙값은 3.50초에서 1.24초로 줄었다. 실제 Browser Run 청구 시간, 요청별 CPU·메모리와 오류율은 승인된 검증 배포 후 다시 측정한다.

무료 한도에서 장비정보는 먼저 게시하고, 통합 PDF는 승인 자료와 검증 정책을 유지하며 별도로 생성할 수 있다. 로컬 시험에서는 업로드와 PDF 작업의 CPU가 10ms보다 높은 경우가 남았다. 대안으로 관리자 기기에서 인쇄·병합한 PDF를 기존 원본 업로드로 전달할 수 있다. 이 경우 서버가 원본의 구조·능동 콘텐츠·파일 해시를 확인하고, 관리자가 장비정보와 결과를 대조한 뒤 승인한다. 자동생성이 필요한 경우 인쇄와 병합을 별도 작업으로 나누고 각 단계의 CPU·메모리·브라우저 사용량을 측정한다. 비동기 실행만으로 개별 호출의 CPU가 줄어들지는 않는다.

## STEP 6-1 · 사용자 화면 및 이용 편의성

2026-12-12 `feat/step6-1-usability`에서 상단 영문 브랜드, 하위 화면 뒤로가기, 메인 구조장비 제목, 대표사진 비율·확대, 구조 인사이트 목록 중심 구성과 건의창 분리를 구현했다. 기존 분류코드·장비 주소·파일·PDF·QR 데이터와 서버 API는 변경하지 않는다. 운영 환경에는 별도 승인 전 반영하지 않는다.

검증환경 적용 기록: `main` 기준 마이그레이션 0001~0009가 검증·운영 양쪽에서 일치했다. 검증 Worker 기존 버전 `db4e3b07`에서 `fb151f8e`로 갱신했다. 운영 Worker `7fed45b1`은 유지했다. 검증 D1·R2 전체 백업(객체 24개)을 무결성 검사하고 격리 복원한 뒤 dry-run과 배포를 완료했다. 실제 호스트의 공개 UI 확인은 이 실행 환경의 연결 제한으로 별도 브라우저 검수가 필요하다.

STEP 6-1 운영 반영: PR #17·#18 병합, main `b821b95` CI 통과. 운영 D1·R2 전체 백업·무결성 검사·격리 복원 및 운영 dry-run 후 `info`를 `ede67a19`로 배포했다. 배포 전후 주요 D1 건수와 마이그레이션 9개, Secret 5종 바인딩이 일치했다. 운영 주소의 브라우저 UI는 사용자 확인을 받았다. 이 실행 환경의 직접 연결 제한은 남아 있다.

## STEP 6-2 · 측정장비 관리 세부 설계

2026-12-12 최신 main `38dddd5`의 기존 장비 공개본·수정본, 비공개 R2 파일, Access 관리자 인증 구조를 분석했다. [확정 요구사항](REQUIREMENTS.md#step-6-2--측정장비-관리-확정-요구사항), [화면 설계](DESIGN.md#step-6-2--측정장비-화면-설계), [데이터 설계](DATABASE.md#step-6-2--측정장비-데이터-설계)에 측정 모델·실물·검교정·성적서·사업·엑셀 설계를 기록했다. 이 단계는 **문서 설계만** 수행한다. 마이그레이션, API, UI, 운영환경과 요금제는 변경하지 않는다.

기존 엑셀 관리대장의 **12개 열과 순서**를 입력·출력 기준으로 유지한다. 원본 파일 형식은 실제 관리대장으로 확인한다. `중부소방서`를 최초 관서 기본값으로 두고 조직 확장 구조를 설계한다. 제조사·모델명에 따른 구조장비 연결은 후보를 제시하되 관리자가 확정한다. 최근·차기 교정일자를 일정으로 보존하고 미확인 과거 이력은 만들지 않는다. 실제 분류·상태·구분 선택값과 특수 Excel 셀 형식은 원본을 받아 확정한다.

| 제안 순서 | 설계 검토·구현 범위 | 선행 검증과 승인 경계 |
| --- | --- | --- |
| 6-3A | 기존 엑셀 원본의 12열·선택값·날짜·시리얼 셀과 예상 장비/성적서 수 확인. D1 추가 스키마·조직 범위·Access 경계·백업 호환성 확정 | 이번 설계 승인 후 시작. 기존 데이터·주소·QR 무변경 시험 |
| 6-3B | 측정 모델과 구조장비 공개본 연계, 독립 모델의 수동 저장·검토·게시, 공개 목록·상세 | 원본 구조장비 비공개 시 차단, 파일 접근과 PC·모바일 검증 |
| 6-3C | 실물장비·관서/부서·관리번호·이동/수리/불용 이력과 내부 조회 | 현재 전체 관리자만 허용. 조직 FK·감사 기록 검증 |
| 6-3D | 검·교정 일정·이력, 성적서 공유, 사업·공문·결과보고서 | 내부 PDF 비공개, 다대다 연결·정정·백업 복원 검증 |
| 6-3E | 원본 12열 `.xlsx` 가져오기·내보내기, 중복 미리보기·일괄 확정·재시도 | 100·500·1,000행 격리 시험과 무료 사용량 측정 후 검증환경 적용 검토 |

각 구현 범위는 새 PR과 전체 자동검증으로 검토한다. 검증환경 자료와 운영환경 자료를 분리하고, 운영 배포는 별도 승인 후 수행한다. STEP 6-2에서 STEP 6-3 구현을 승인받기 전에는 코드·DB·Worker를 변경하지 않는다. 검·교정 자동 알림, D-DAY·기한 경고, 월별 그래프는 구현 계획에 포함하지 않는다.

STEP 6-3A 설계 보완 요청: 관리자 선택항목 관리와 원본 Excel 매핑, 신규 등록/기존 갱신 판정, 이전 사업 대상 **목록만** 재사용, 측정 자료의 정리·백업 참조 보호를 [DB 설계](DATABASE.md#step-6-2--측정장비-데이터-설계)에 반영한다. 실제 Excel의 표시 시트 28행, D:O 12열, 혼합 날짜 형식과 수식·중복 패턴을 확인했다. 원본의 관찰값만 초기 선택항목 후보로 사용하고 숨김 시트와 보조열은 기본 가져오기에서 제외한다. 분석 결과와 최종 DB 설계를 보고한 뒤에만 기능 구현으로 넘어간다. 운영환경은 변경하지 않는다.

### STEP 6-3B · 측정장비 정보관리 구현 진행

PR #20의 최신 설계 커밋 `4c5546e` CI 통과 후 main 병합 커밋 `6a0fae1`을 기준으로 개발했다. 이번 범위는 **모델 공개정보**이며 실물장비·검·교정·성적서·사업·엑셀 관리는 후속 단계다. 추가 마이그레이션 `0010_measurement_models.sql`은 기존 구조장비 테이블/QR을 수정하지 않고 측정모델, 수정본, 게시본, 모델 파일을 별도 테이블로 만든다. 공개 목록·검색·상세와 관리자 임시저장·게시·비공개·휴지통, 명시적 구조장비 연계, 대표사진·원본 PDF·영상과 자료 목록을 구현했다. 연계 모델은 구조장비 최신 공개본을 읽으며 원본이 공개되지 않으면 목록과 상세를 숨긴다. 파일 검증 및 백업 형식은 새 테이블을 포함하도록 확장했다.

검증환경 기존 D1·R2 전체 백업을 만들고 24개 R2 객체의 크기·SHA-256을 검증했으며 격리 D1·R2 복원을 완료했다. 자동검증·CI·화면 검수·검증환경 배포 결과는 완료 후 추가 기록한다. 운영환경은 변경하지 않는다.

STEP 6-3B 개발 검증: 타입 검사·린트·빌드, 기존 전체 `npm run check`, 신규 측정모델 API 테스트 통과. 손상 PDF, 게시 전 파일 차단, 수정 중 공개본 유지, 기존 원본 비공개 시 연계 차단, 인증·CSRF 및 파일 참조를 확인했다. 화면 폭 자동검증은 모바일 360/390/430px, 태블릿 768px, PC 1280/1440/1920px와 라이트·다크 모드에서 측정 목록·준비 화면·관리자 메뉴를 포함해 통과했다. 검증 배포 dry-run 통과. 검증환경 D1·R2 백업 24개 객체의 무결성과 격리 복원 완료. 실제 검증환경 적용 및 실기기 사진 변환 검수는 배포 후 결과를 별도로 기록한다.

STEP 6-3B 검증 배포 결과: PR #21 최종 구현 커밋 `c4001e3`의 GitHub Verify CI 통과. 검증 D1 `0010_measurement_models.sql` 적용 확인(신규 모델 0건, 기존 구조장비 4건 유지). 기존 검증 Worker를 버전 `591a695a-98a1-4e0e-b479-7a1e29474476`로 배포했다. 검증 주소는 `https://rescue-wiki-staging.rescuewiki.workers.dev`이며 운영 Worker `info`는 변경하지 않았다. 이 실행 환경은 새 검증 호스트가 인터넷 허용 목록에 없어 실제 공개/관리자 브라우저 응답 검증이 보류됐다. 사용자 측에서 호스트를 허용한 후 확인한다.

STEP 6-3B 최종 보완: 독립 모델 본문 사진과 Access 보호 수정본 전용 미리보기를 추가했다. 최종 구현 커밋 `c4001e3`에서 기존 전체 검증 및 신규 측정모델 테스트와 GitHub CI가 통과했고 검증 Worker 최종 버전 `591a695a-98a1-4e0e-b479-7a1e29474476`으로 갱신했다. 실제 검증 호스트의 UI/관리자 수동 검수는 Cloud 환경 허용 호스트 변경을 기다린다.

### STEP 6-3C · 실물장비 관리

PR #21의 CI 통과 후 main 병합 커밋 `f984ba8`에서 `feat/measurement-device-management` 개발. 마이그레이션 0011로 관리자 전용 관서·부서·선택항목·실물·일정·변경이력과 감사 기록을 분리했다. 중부소방서/부서 7곳과 원본 관찰 선택값을 초기화하며 실제 실물 자료는 Git에 포함하지 않는다. 실물 현황 12개 열·검색·필터·정렬, 등록·수정·상세·이력 및 선택항목 관리를 구현한다. STEP 6-3B의 공개 측정모델과 QR·파일은 유지한다. 검교정 상세·성적서·사업·엑셀 입출력은 후속 단계로 둔다. 검증 결과와 PR/검증 배포 버전은 완료 후 기록한다.

STEP 6-3C 검증환경 적용: 배포 전 D1 전체와 R2 24개 객체를 별도 백업해 무결성 및 격리 복원을 통과했다. dry-run 뒤 검증 D1에 0011을 적용하고 Worker 버전 `fc2ed94a-7d10-4983-bfb6-5a2bf6017ad7`을 배포했다. 원격 D1에서 기존 구조장비 4건, 측정모델 1건, 신규 실물 0건, 부서 7곳, 0011 적용을 확인했다. 가상 자료 기반 API·브라우저 테스트는 통과했다. Cloud 실행 환경의 검증 호스트 403 차단으로 실제 공개/관리자 페이지 검수는 보류이며 운영환경은 변경하지 않았다.

### STEP 6-3D · 검·교정 이력·성적서 및 사업관리

PR #22 최신 CI 통과 후 main 병합 커밋 `c823402`에서 `feat/measurement-calibration-management`로 개발한다. 마이그레이션 0012의 내부 이력·공유 성적서·사업·대상·사업 파일 테이블, 관리자 전용 API와 UI를 추가한다. 검·교정 이력은 정정 전을 보존하고 최근 날짜는 기존 관리대장/유효 교정 이력을 비교한다. 사업 복제에는 대상 후보만 포함하며 불용·소속 변경을 다시 확인한다. PDF는 기존 보안 검증과 비공개 R2를 사용하고 파일 정리·백업 참조를 확장한다. 실제 내부자료는 GitHub나 검증환경 시험에 사용하지 않는다. 검증 및 배포 결과는 완료 후 별도로 기록한다.

STEP 6-3D 검증환경 적용: 새 기능 포함 전체 자동검증, 타입 검사·린트·빌드 및 360~1920px 라이트·다크 화면 검사를 통과했다. 배포 전 검증 D1(마이그레이션 11개)과 R2 객체 24개를 별도 백업하고 무결성 및 격리 복원을 확인했다. dry-run 뒤 검증 D1에 0012를 적용하고 Worker 버전 `f00b0fc1-a19b-4c7f-962e-1c67b397c771`을 배포했다. 원격 D1 대조에서 기존 구조장비 4건·측정모델 1건·실물 1건·파일 24건이 유지됐고 신규 사업·성적서·교정이력은 0건이다. Cloud 실행 환경의 검증 호스트는 인터넷 정책 403으로 직접 브라우저 응답 검수가 보류됐다. 운영환경은 변경하지 않았다.
