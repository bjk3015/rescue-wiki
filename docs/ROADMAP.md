# 구조위키 개발계획 및 진행현황

현재 단계는 **3단계 · 관리자 편집과 게시**다. STEP 3-7에서 관리자 장비 문서 편집과 자료 관리를 구현했다. PDF 생성·검토 및 게시 완성과 실제 운영 인증 검증이 남아 있다.

| 단계 | 상태 | 작업 범위 | 완료 기준 |
| --- | --- | --- | --- |
| 0. 프로젝트 문서 | 완료 | 프로젝트 소개, AI 협업 규칙, 요구사항, UI·UX 기준, 개발계획 작성 | 요청한 문서 5개가 존재하고 Markdown 렌더링과 문서 간 링크를 확인한다. |
| 1. 개발 기반 | 진행 중 | React·TypeScript·Vite·Tailwind CSS 초기 구성, Cloudflare Workers·D1·R2 개발환경, 개발·운영 설정 분리, 관리자 인증 기반 마련 | 개발환경에서 앱 실행과 빌드를 확인한다. 관리자 인증 및 서버 측 접근 통제의 허용·거부 사례를 검증한다. |
| 2. 분류와 공개 열람 | 진행 중 | 원본 PDF에 따른 분류 데이터 구성, 승인된 장비 데이터로 검색·분류·목록·카드·상세 열람 구현, 목차·테마·즐겨찾기·QR 연결 | 원본 번호와 선행 0, 통합검색 대상, 고유 주소 유지, 비공개 장비 제외, PC와 모바일 동작을 검증한다. |
| 3. 관리자 편집과 게시 | 진행 중 | 대시보드 기반, 장비 관리, 제원표 편집·복사, Tiptap 문서, 영상·사진·PDF 관리, 임시저장·미리보기·공개 전환 | 수정본 편집 중 기존 공개본이 유지되는지와 검토 후 교체, 미리보기, 업로드 검증을 확인한다. PDF 자동생성 검증은 4단계에서 수행한다. |
| 4. PDF와 공통 참고자료 | 예정 | 공통 자료·각주, PDF 뷰어, 업로드와 웹 작성 두 가지 방식, Browser Run 기반 생성, 개별·통합 PDF 제공 | PC와 모바일 각주 미리보기, 파일 교체 반영, 닫은 뒤 위치 복귀, 뷰어 기능, 공개 시 생성·저장 및 A4 서식을 검증한다. |
| 5. 운영 기능과 안정화 | 예정 | 오류·수정 요청과 스팸 방지, 조회수 통계, 수정이력·이전 버전 복원, 휴지통, 백업·복원, 환경설정 | 기능 오류와 권한 우회 여부, 개인정보 수집 범위, 복구 절차, 공개 가능 자료와 예상 사용량·과금 위험을 확인한다. |
| 6. 운영 준비 및 공개 | 예정 | 실제 데이터 및 로고 반영, 운영 설정, 공개 전 최종 검증과 GitHub 검토 | 사용자 승인 후 운영환경에 배포하고, 공개 페이지·자료·관리자 권한과 기존 고유 주소를 확인한다. |

## 후속 작업에 필요한 자료

- **구조장비 내용연수 PDF**가 제공되면 하위 분류명과 분류번호를 원본과 대조해 등록한다.
- **최종 TOOL 로고 이미지**가 제공되면 헤더와 자동생성 PDF에 적용한다.
- **공개 대상 장비 및 근거 자료**는 관리자가 선정하고, 제조사 공식 설명서 등 검증 자료의 외부 공개 가능 여부를 확인한다.
- PWA와 오프라인 열람은 추후 별도 검토한다. NAS 연동은 범위에서 제외한다.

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
