---
name: rescue-cloudflare
description: 구조위키 Worker, Wrangler, D1·R2, Access 또는 검증환경 배포를 변경할 때만 사용한다.
---

# 구조위키 Cloudflare 변경 점검

관련 작업에서만 읽는다. `docs/DEPLOYMENT.md`, `docs/BACKUP.md`, `docs/REQUIREMENTS.md` 및 고정된 `package-lock.json`을 우선한다.

1. Workers Free와 D1·R2 사용량, CPU·메모리, Browser Run 호출을 구분한다. 추정치를 실측처럼 표시하지 않는다.
2. 현재 설치된 Wrangler 버전과 config schema를 먼저 확인한다. 패키지와 호환성 날짜를 임의 갱신하지 않고, 불확실한 API만 Cloudflare 공식 문서에서 조회한다.
3. Access 관리자 인증과 서버 JWT 검증을 유지한다. 공개 API에는 내부자료·개인정보·성적서를 반환하지 않는다. Secret과 인증 헤더를 출력·커밋하지 않는다.
4. staging과 production의 Worker·D1·R2·Access·Turnstile·주소를 분리한다. 운영 배포와 유료 전환은 별도 승인 후에만 한다.
5. DB 변경 전 전체 백업 무결성과 격리 복원을 확인한다. plan, dry-run, migration, staging deploy 순서로 적용하고 기존 자료 건수를 대조한다.
6. 변경 범위 테스트를 먼저 실행하고 최종 전체 회귀검증 및 PR CI를 확인한다. 실패 단계부터 조사하고 문서만 바뀐 경우 불필요한 재검증·배포를 반복하지 않는다.

출처: OpenAI 공식 플러그인 저장소의 `plugins/cloudflare/skills/workers-best-practices/SKILL.md` 및 Cloudflare Workers·Wrangler 공식 문서. 플러그인 매니페스트는 MIT 라이선스이며 본 스킬은 구조위키 절차로 별도 작성했다. 외부 MCP, 신규 토큰, 유료 서비스는 사용하지 않는다.
