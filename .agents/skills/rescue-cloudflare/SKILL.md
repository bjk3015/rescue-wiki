---
name: rescue-cloudflare
description: 구조위키 Worker, Wrangler, D1·R2, Access, 네트워크, 백업 또는 배포를 점검·변경할 때 사용한다.
---

# 구조위키 Cloudflare 변경 점검

관련 작업에서만 읽는다. `docs/DEPLOYMENT.md`, `docs/BACKUP.md`, `docs/REQUIREMENTS.md` 및 고정된 `package-lock.json`을 우선한다.

1. Workers Free와 D1·R2 사용량, CPU·메모리, Browser Run 호출을 구분한다. 추정치를 실측처럼 표시하지 않는다.
2. 작업 시작 시 선택된 Cloud 환경의 적용 상태와 대상 호스트 허용 여부를 확인한다. 게시된 환경 설정은 실행 중인 환경에 자동 적용되지 않는다. 설정 버전 차이는 단서로 기록하고 실제 적용 여부는 현재 환경의 상태와 Wrangler 호출 결과로 판단한다. 설치된 Wrangler 버전과 config schema를 확인하고 패키지·호환성 날짜는 임의 갱신하지 않는다.
3. Access 관리자 인증과 서버 JWT 검증을 유지한다. 공개 API에는 내부자료·개인정보·성적서를 반환하지 않는다. Secret과 인증 헤더를 출력·커밋하지 않는다.
4. staging과 production의 Worker·D1·R2·Access·Turnstile·주소를 분리한다. 운영 배포와 유료 전환은 별도 승인 후에만 한다.
5. 인증은 Secret 원문과 헤더를 노출하지 않고 `wrangler whoami`로 한 번 확인한다. 이는 D1 내보내기·R2 다운로드 권한을 보장하지 않는다. 백업이 필요한 작업은 `release plan`으로 대상을 고정한 뒤 `backup:full capture`의 D1 내보내기와 R2 파일 수신, `verify`, 격리 `restore` 성공을 각각 확인한다. 백업 폴더는 저장소 밖에 두며 로컬 사본을 영구·오프사이트 보관으로 표시하지 않는다.
6. 대상 검증·운영 호스트를 각각 `/api/health`로 한 번 확인한다. 프록시의 CONNECT 403과 Worker HTTP 오류를 구분하고, 허용 목록에 없는 호스트는 접속 불가로 기록한다. 인증·권한 오류(예: 9109, 10000)나 네트워크 차단이 발생하면 동일 호출을 반복하지 않는다. 필요한 설정·최소 권한을 확인하고 변경 후에만 재시도하며, 직접 확인하지 못한 화면은 미검증으로 남긴다.
7. DB 변경 전 전체 백업 무결성과 격리 복원을 확인한다. 필수 백업이 실패하면 데이터 변경을 중단하고 오래된 백업을 최신 자료의 복구 근거로 사용하지 않는다. 배포 시 plan, dry-run, 필요한 migration, 대상 Worker deploy 순서와 기존 자료 지문을 확인한다.
8. 변경 범위 테스트와 기존 CI 결과를 활용하고, 필요한 최종 회귀검증만 수행한다. 실패 단계부터 조사하며 문서만 바뀐 경우 별도 전체 로컬 테스트·배포를 반복하지 않는다. 저장소의 필수 CI 기준은 유지한다.

출처: OpenAI 공식 플러그인 저장소의 `plugins/cloudflare/skills/workers-best-practices/SKILL.md` 및 Cloudflare Workers·Wrangler 공식 문서. 플러그인 매니페스트는 MIT 라이선스이며 본 스킬은 구조위키 절차로 별도 작성했다. 외부 MCP, 신규 토큰, 유료 서비스는 사용하지 않는다.
