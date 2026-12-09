# 구조위키 (Rescue Wiki)

**구조정보 공유 플랫폼**

현장에 필요한 구조장비와 전문지식을 한곳에서

구조위키는 소방 구조장비의 제원, 사용방법, 점검 및 정비방법, 주의사항과 참고자료를 한곳에서 제공하는 외부망 공개 웹사이트를 목표로 합니다. 구조장비 운용역량을 높이고 PC와 모바일에서 상시학습을 지원합니다.

이용자는 로그인 없이 공개 장비와 구조 인사이트를 검색·열람하고 구조지식을 건의할 수 있습니다. 장비를 편집하거나 공개하는 관리자는 로그인해야 합니다.

## 개발환경

공개 장비 검색·분류·상세 화면과 관리자 대시보드, 장비와 문서 편집, 자료 관리 화면을 제공합니다. 공개 조회는 Workers의 D1·R2 바인딩을 사용합니다.

| 용도 | 기술 |
| --- | --- |
| 사용자·관리자 화면 | React, TypeScript, Vite, Tailwind CSS |
| 아이콘·글꼴 | Lucide, Pretendard |
| 문서 편집 | Tiptap |
| PDF 열람 | PDF.js 전용 뷰어 |
| 서버·권한 검증 | Cloudflare Workers, Cloudflare Vite Plugin, Wrangler |
| 장비·분류·게시 정보 | Cloudflare D1 |
| 사진·PDF 파일 | Cloudflare R2 |
| 작성 문서의 PDF 변환 | Cloudflare Browser Run |
| 변경 관리·검토 | GitHub |

무료 요금제와 오픈소스 기능을 우선 활용하고 사용량과 과금 가능성을 점검합니다. 개발환경과 운영환경은 분리합니다. NAS 연동은 범위에서 제외하며, PWA와 오프라인 열람은 추후 검토합니다.

## 로컬 실행

Node.js 22.13 이상인 22 LTS 또는 24 LTS와 npm을 준비한 뒤 저장소 루트에서 실행합니다.

```sh
npm ci
npx wrangler d1 migrations apply rescue-wiki-local --local
npm run dev
```

터미널에 표시된 주소를 엽니다. 기본 주소는 `http://localhost:5173`입니다. `/`에는 8개 중분류를 표시하고, `/admin`은 Worker가 관리자 인증을 확인하는 경로입니다. 기본 로컬 실행에서는 인증 설정 안내를 표시합니다. 로컬 마이그레이션은 확정 중분류 8개를 등록합니다. 공개 장비는 처음에 0건입니다. 상태 확인 API는 같은 주소에서 호출할 수 있습니다.

```sh
curl -i http://localhost:5173/api/health
```

정상 응답은 HTTP 200과 `{"status":"ok"}`입니다.

## 개발 및 검증

```sh
npm run typecheck
npm run lint
npm run build
npm run check:data
npm run check:public
npm run check:admin
npm run check:content
npm run check:pdf
npm run check:operations
npm run check:readiness
npm run preview
```

`typecheck`는 화면·Worker·Vite 설정의 타입을 검사합니다. `build`는 `dist/`에 정적 화면과 Worker를 빌드하고, `preview`는 빌드 결과를 로컬 Workers 런타임에서 실행합니다.

| 위치 | 역할 |
| --- | --- |
| `src/public/`, `src/admin/` | 사용자 화면과 관리자 화면 |
| `src/components/` | 공통 UI |
| `src/data/`, `src/styles/theme.css` | 중분류 데이터와 공통 색상·글꼴 테마 |
| `worker/` | 서버 API |
| `wrangler.jsonc` | Worker 진입점, 정적 파일 및 API 라우팅 설정 |

`check:public`은 빌드 결과의 Worker에 요청을 보내고, 격리된 로컬 D1·R2에서 검색·분류·상세·파일 권한을 검증합니다. 검증용 분류와 장비는 테스트 종료 시 폐기합니다.

`check:admin`과 `check:content`는 빌드 이후 격리된 로컬 Worker에서 임시 서명키와 D1·R2를 사용합니다. 관리자 인증과 장비 관리, 문서와 파일 검증, 수정본 충돌, 공개본 보호를 확인합니다.

`wrangler.jsonc`에 로컬·검증·운영 환경별 리소스 이름과 D1 자리표시자를 관리합니다. 원격 명령은 [배포 절차](docs/DEPLOYMENT.md)의 대상 검증을 거칩니다. GitHub Actions는 PR과 main 변경을 로컬 자료로 검증합니다. 공개 파일은 승인과 현재 연결을 검사하는 Worker 주소에서 제공합니다. 장비 게시와 장비별 통합 PDF 생성을 별도로 실행할 수 있습니다. 로컬 Chromium 검증과 승인 후 적용할 Browser Run 설정은 PDF 문서에서 확인할 수 있습니다. 바인딩을 추가하거나 수정한 뒤 `npm run cf:types`로 바인딩 타입을 생성할 수 있습니다. 관리자 API는 Worker에서 Cloudflare Access 서명과 계정 권한을 확인합니다. 로컬 비밀값은 Git에서 제외된 `.dev.vars` 파일을 사용하고 운영 설정 및 데이터는 별도로 관리합니다.

`check:pdf`와 `check:operations`에는 Chromium(또는 `CHROMIUM_PATH`로 지정한 Chrome)과 Poppler가 필요합니다. `check:readiness`는 Cloudflare 자원 없이 배포 후보와 대용량 백업의 재개·복원을 검증합니다.

Cloudflare 구성은 [공식 React + Vite 가이드](https://developers.cloudflare.com/workers/framework-guides/web-apps/react/)를 참고했습니다.

## 프로젝트 문서

- [AI 개발 공통 지침](AGENTS.md)
- [전체 기능 요구사항](docs/REQUIREMENTS.md)
- [UI·UX 설계 기준](docs/DESIGN.md)
- [개발계획 및 진행현황](docs/ROADMAP.md)
- [D1 데이터베이스와 R2 파일 저장소 설계](docs/DATABASE.md)
- [관리자 인증·장비 관리 설계와 운영 설정 절차](docs/ADMIN.md)
- [문서 편집 및 자료 관리](docs/CONTENT.md)
- [PDF 생성·공통 참고자료·게시 설정과 검증](docs/PDF.md)
- [운영 편의 기능과 운영 설정](docs/OPERATIONS.md)
- [백업과 격리 복원](docs/BACKUP.md)
- [배포와 Cloudflare 비용·사용량 기준](docs/DEPLOYMENT.md)
- [보안 검토](docs/SECURITY.md)
- [관리자 사용설명서](docs/ADMIN_GUIDE.md)
- [담당자 인수인계](docs/HANDOVER.md)
- [최종 기능별 검증과 승인 상태](docs/ACCEPTANCE.md)

STEP 4-1은 `npm run check`로 기존 자동검증과 구조 인사이트·사용량·반응형 화면 검증을 실행합니다. [검증 기록](docs/ACCEPTANCE.md) · [관리자 안내](docs/ADMIN_GUIDE.md)
