# 구조위키 데이터베이스와 파일 저장소

장비·문서·게시 상태는 Cloudflare D1에 저장하고, 사진과 PDF의 바이트는 비공개 Cloudflare R2 버킷에 저장한다. Worker에서 D1의 게시 상태와 파일 공개 승인을 확인한 뒤 파일을 제공한다. 관리자 편집 및 파일 검증 구현은 [문서 편집 및 자료 관리](CONTENT.md)를 참고한다.

## 마이그레이션과 분류

- [0001_data_foundation.sql](../migrations/0001_data_foundation.sql)은 스키마와 공개 조회용 뷰를 만든다. [0002_seed_middle_categories.sql](../migrations/0002_seed_middle_categories.sql)은 명세서에 확정된 8개 중분류를 등록한다.
- [0003_content_editor.sql](../migrations/0003_content_editor.sql)은 문서 편집 키와 장비 파일의 소유권·검증·정리 후보 상태를 추가한다.
- 대분류는 이 서비스의 고정 범위인 구조장비(`03`)다. `categories.level` 1~4는 중분류, 소분류, 세분류, 세세분류다. 부모는 반드시 바로 위 단계이며 코드는 같은 부모 아래에서 유일하다.
- `code`는 원본 문자열, `name`은 괄호와 번호를 제외한 분류명이다. 화면은 `이름(번호)`로 렌더링하고 내부 경로는 재귀 쿼리로 부모를 따라가며 수집한 코드에 `03`을 앞에 붙인다. 하위 분류는 내용연수 원본 PDF와 대조한 뒤 별도 마이그레이션으로 등록한다.
- 분류와 장비는 독립적으로 등록한다. 공개 상세·검색·분류별 목록은 모두 `public_equipment`를 출발점으로 사용한다. 검색 대상은 현재 공개본의 장비명·별칭·제조사·모델명 및 분류 경로의 번호다. 하위 분류의 장비까지 조회할 때는 재귀 쿼리로 해당 분류의 자손을 구한다.

## 테이블과 관계

| 테이블 | 데이터와 연결 |
| --- | --- |
| `categories` | 부모 분류 1개에 자식 분류 여러 개 |
| `equipment` | 내부 고유 ID와 공개 주소에 쓰는 고유 토큰, 휴지통 이동 시각 |
| `equipment_revisions` | 장비 1개에 여러 수정본. 분류, 명칭, 제조사, 모델, 내용연수, 대표사진, 편집자, 수정 메모, 기반 버전을 기록 |
| `equipment_publications` | 장비 1개에 현재 공개본 최대 1개. 장비와 수정본이 같은 소속인지 복합 외래 키로 검사 |
| `equipment_aliases`, `specification_rows` | 수정본에 별칭과 제원 행을 각각 여러 개 등록. 제원 행은 항목명·값·순번을 저장 |
| `content_items` | 수정본에 사용방법, 점검·정비방법, 주의사항, 관련 자료, 통합 PDF를 구역·순번별로 저장 |
| `content_images`, `footnotes` | 콘텐츠마다 삽입 이미지와 각주를 연결. 각주는 본문 내 앵커와 공통 참고자료 ID를 연결 |
| `video_links` | 수정본에 제목·출처·설명·URL·순번을 가진 영상 링크를 여러 개 등록. Worker는 HTTPS 유튜브 원본 호스트를 허용 목록으로 검증 |
| `reference_documents`, `reference_versions`, `reference_publications` | 공통 참고자료의 고정 ID, 파일 교체 이력, 현재 공개 버전을 각각 보관 |
| `assets` | R2 객체 키와 파일 종류·원본 이름·MIME 유형·크기·SHA-256·공개 승인 상태 |
| `correction_requests` | 이용자가 열람한 장비와 공개 수정본, 요청 유형·내용·처리 상태 및 결과 |
| `equipment_daily_views` | 장비와 날짜 조합당 집계 행 1개 |
| `site_settings` | 환경설정 키별 JSON 값과 변경자·시각. Worker에서 허용 키와 값의 스키마를 검사 |

장비 생성 시 Worker가 내부 UUID와 이름에 의존하지 않는 소문자 공개 토큰을 한 번 발급한다. 공개 주소 설계는 `/equipment/{public_slug}`이며 QR코드도 같은 주소를 사용한다. DB 트리거가 ID와 공개 토큰 변경을 막는다. 제조사나 모델의 중복은 허용한다. 이미 발급된 주소를 보존하려면 삭제 시 `deleted_at`을 기록하고 장비 행을 유지한다.

## 편집과 게시

1. 장비당 임시저장본은 `sealed_at IS NULL`인 수정본 하나다. 기존 공개본에 대한 첫 편집 요청은 수정본과 모든 하위 행을 복제한다. Worker는 임시저장본만 변경하며, 하위 행 변경도 부모의 `edit_version` 증가 및 `updated_at` 갱신과 같은 D1 배치에서 처리한다. 배치에서는 하위 행 쓰기에 `sealed_at IS NULL`과 기대한 `edit_version` 조건을 적용하고 마지막 문장에서 부모의 편집 버전을 증가시킨다. 마지막 갱신이 0행이면 충돌로 처리한다. 본문이나 통합 PDF 입력이 바뀌면 영향을 받는 자동생성 PDF 연결을 같은 배치에서 비운다. 공개본이 참조하는 하위 행, 버전 이력과 등록된 객체 키는 변경하지 않는다.
2. 관리자는 저장한 수정본과 현재 공개본 ID를 기준으로 미리보기를 검토한다. 사진과 원본 PDF는 업로드 검증·저장을 마친 뒤 게시에 사용할 수 있다. 통합 PDF를 요청하면 Worker는 결과를 R2에 저장하고 D1의 생성 작업에 연결한다. 생성 중 편집 버전이 바뀌면 새 수정본에 연결하지 않는다.
3. 게시에는 아래처럼 단일 D1 문장을 사용한다. 게시 요청은 저장본과 연결 자료의 공개 조건을 확인하며 같은 문장에서 수정본을 봉인한다. 생성 PDF 없이 게시할 수 있다. 트리거 실패 시 공개 포인터 갱신도 되돌아간다. 변경 행이 0개면 편집 버전 또는 공개 포인터가 바뀌었거나 게시 대상이 사라진 상태다.

```sql
INSERT INTO equipment_publications (equipment_id, revision_id, published_at)
SELECT r.equipment_id, r.id, CURRENT_TIMESTAMP
FROM equipment_revisions AS r
WHERE r.id = ?1 AND r.equipment_id = ?2
  AND r.sealed_at IS NULL AND r.edit_version = ?3
  AND (SELECT revision_id FROM equipment_publications WHERE equipment_id = ?2) IS ?4
ON CONFLICT (equipment_id) DO UPDATE SET
  revision_id = excluded.revision_id,
  published_at = excluded.published_at;
```

`?4`는 검토 시점 공개본 ID이며 최초 게시에는 `NULL`이다. R2와 D1은 별도 저장소이므로 연결 자료의 검증과 저장 상태를 포인터 갱신 전에 확인한다. 비공개 전환은 공개 포인터를 제거한다. 이전 버전으로 복구할 때는 보존된 수정본을 새 임시저장본으로 복제하고 다시 검토·게시한다. 이전 버전과 파일은 접근이 검증된 관리자 화면에서 열람한다.

## PDF 버전과 공통 각주

- `upload`는 `uploaded_asset_id`에 외부 PDF 원본을 연결한다. 그대로 제공하며 관련 자료마다 제목·출처·설명을 저장할 수 있다.
- `web`은 Tiptap의 루트가 `doc`인 JSON을 저장한다. 서버에서 `document_schema_version`과 허용 노드·속성, 링크, 중첩 깊이를 검증한다. 본문 이미지 노드에는 파일 ID를, 각주 노드에는 `anchor_id`를 넣고 대응하는 연결 행을 같은 배치에서 저장한다. 각주 번호는 표시 순서대로 계산한다.
- 현재 자동생성은 장비별 통합 PDF에 적용한다. 작업의 `combined_asset_id`를 통해 결과를 연결하고 `current_equipment_pdfs`로 현재 버전의 생성본을 조회한다. 편집 원본은 같은 수정본의 장비 정보와 콘텐츠다. 이전 산출물은 공개본 및 수정이력과 함께 보존한다.
- 공통 참고자료의 PDF를 교체할 때는 `reference_versions`에 새 행을 만들고, 검증한 새 버전을 게시할 때 `reference_publications`를 갱신한다. 이 갱신도 기대한 기존 버전 및 승인된 새 파일 조건을 단일 문장에 넣는다. 각주는 항상 고정된 `reference_id`를 통해 현재 공개 버전을 조회하므로 연결을 다시 작성할 필요가 없다. 인쇄본에 각주 URL을 포함할 때도 공통 자료의 고정 ID를 사용한다.

## R2 객체와 Worker 접근

| 파일 종류 | 객체 키 |
| --- | --- |
| 장비 대표사진 | `equipment/{equipmentId}/cover/{assetId}.{ext}` |
| 본문 삽입사진 | `equipment/{equipmentId}/inline/{assetId}.{ext}` |
| 외부 업로드 PDF | `equipment/{equipmentId}/pdf/uploaded/{assetId}.pdf` |
| 자동생성 PDF | `equipment/{equipmentId}/pdf/generated/{assetId}.pdf` |
| 공통 참고자료 PDF | `references/{referenceId}/{assetId}.pdf` |

- Worker가 파일별 UUID를 발급하고 검사한 MIME 유형에 따라 확장자를 정한다. 업로드 이름은 원본 표시용으로만 저장한다. 객체는 고유 키로 저장하며 재시도는 같은 작업의 파일 ID와 체크섬을 확인한다. 교체는 새 키를 발급한다.
- 공개 버킷 주소는 비활성화한다. 공개 파일 API는 `/api/files/{assetId}`로 설계한다. 파일을 제공하려면 `public_asset_ids` 뷰에서 승인 상태와 현재 공개 콘텐츠·공통 자료 연결을 모두 확인한다. 비공개 미리보기에는 별도 관리자 API와 서버 측 권한 검사를 사용한다. 승인 취소나 비공개 전환이 바로 반영되도록 공개 권한 조회에는 최신 쓰기를 읽는 D1 연결을 사용하고 파일 응답은 우선 `Cache-Control: no-store`로 제공한다.
- 파일을 승인하기 전에 MIME 유형과 확장자, 실제 시그니처, 이미지 디코딩 및 픽셀 수, PDF 파싱 가능 여부, 바이트 상한을 검사한다. 초기 상한 제안은 이미지 10 MiB, PDF 25 MiB이며 운영 적용 전에 확인한다. 길이 헤더와 별개로 실제 수신량을 제한한다. Worker 응답에는 검증된 Content-Type과 `X-Content-Type-Options: nosniff`를 넣고 다운로드 이름을 안전하게 인코딩한다. PDF.js에 필요한 범위 요청도 동일한 공개 검사 후 처리한다.
- 업로드 작업은 D1의 대기 상태로 추적하고 파일 검증 뒤 비공개 또는 승인 상태로 전환한다. 저장 또는 게시에 실패한 객체는 유예 기간 이후 정리 후보로 삼는다. 정리 직전에 초안·공개본·보존 이력의 참조를 모두 검사하고, 재검증과 관계 행·자산 메타데이터 제거를 한 D1 배치에서 처리한 다음 R2 원본을 제거한다. 원본이 있는 경우 체크섬을 확인한 백업과 재시도 기록을 먼저 보존한다.

## 운영·보안·비용

- 개발과 운영의 D1·R2 데이터 및 권한을 분리한다. 관리자 인증, 바인딩, 비밀값은 환경별로 관리한다. SQL에는 비밀값을 포함하지 않는다.
- 오류·수정 요청은 공개본을 대상으로만 접수하고 Worker에서 입력 길이 제한, 요청 빈도 제한, 스팸 검사를 적용한다. 요청 테이블은 비공개이며 제출자 연락처를 기본 수집 항목으로 두지 않는다.
- 조회수는 공개 상세 조회만 집계하고 `Asia/Seoul`을 기준으로 날짜를 결정한다. `INSERT ... ON CONFLICT DO UPDATE`로 증가량을 원자적으로 합산한다. 트래픽이 커지면 집계 쓰기량을 측정하고 묶음 처리의 유실·중복 방지 방식을 정한 뒤 도입한다.
- PDF는 검토·게시 과정에서 생성하고 이용자 요청에는 저장본을 사용한다. D1 읽기·쓰기, R2 용량·요청수, Browser Run 실행량을 운영 전 예상하고 실제 사용량 알림 기준을 정한다. 이력 보존과 백업은 D1의 파일 포인터와 R2 객체를 함께 복구할 수 있게 설계한다. 운영 배포와 유료 기능 활성화는 사용자 승인 후 진행한다.

## 로컬 검증

의존성을 설치한 뒤 저장소 루트에서 `npm run check:data`를 실행한다. Wrangler가 검증 전용 로컬 D1과 R2를 열고 종료 시 폐기한다. 마이그레이션을 순서대로 적용하고 분류 시드, 외래 키, 게시 실패 시 이전 공개본 유지, 승인 취소 후 공개 조회 제한을 확인한다. R2는 다섯 파일 경로에서 등록·조회·삭제를 실행하고 조회한 바이트의 크기·MIME 유형·SHA-256이 D1 메타데이터와 일치하는지 검사한다.

테스트는 로컬 D1·R2 바인딩과 SQL을 검증한다. Worker의 HTTP 파일 제공, 실제 이미지·PDF 파싱과 관리자 인증은 `check:content`와 `check:admin`에서 확인한다. Browser Run PDF 생성과 운영 배포는 후속 검증 범위다.

## STEP 3-8 검토 기록과 작업 제한

[0004_pdf_publishing.sql](../migrations/0004_pdf_publishing.sql)은 생성 작업, 산출 파일의 쪽수와 공통 참고자료 파일 검사 기록을 추가한다. `pdf_generation_jobs`는 수정본 ID, 편집 버전, 예상 공개본 ID, 참고자료 공개 버전 목록, 상태와 브라우저 시간을 저장한다. `pdf_generated_files`는 산출물을 작업 및 콘텐츠에 연결한다. 연결할 수 없거나 업로드가 끝나지 않은 파일에는 `equipment_assets` 또는 `reference_asset_checks`에 정리 후보 표시를 남긴다.

게시 전에 자료 승인 상태와 스토리지 존재 여부를 다시 확인한다. 단일 게시 SQL은 `publishable_equipment_revisions`, 편집 버전, 현재 포인터와 연결 자료의 상태를 조건으로 사용한다. 기존 게시 트리거가 같은 문장에서 수정본을 봉인한다. [PDF 생성·게시 절차](PDF.md)

## STEP 3-9 운영 데이터

`0005_operations.sql`은 요청 구역과 처리 메모, 단기 접수 및 조회 중복 제어, 백업 기록과 PDF 생성 당시의 서비스 출처를 추가한다. 조회수는 `Asia/Seoul` 일별 집계를 사용한다. 백업은 D1 스냅샷과 불변 R2 파일의 크기·SHA-256을 검사한다. [백업과 검증 복원](BACKUP.md)

## STEP 4-1 추가 스키마

`0006_user_experience.sql`은 기존 장비 행과 공개 포인터를 유지한다.

| 추가 항목 | 역할 |
| --- | --- |
| `pdf_generation_jobs.layout_version` | 이전 생성 작업 기본값 1, 연속 출력 생성 작업 2 |
| `insight_categories` | 인사이트 게시글과 건의의 분류 |
| `insight_posts` | 검증된 문서 JSON, 검색용 텍스트, 게시 상태, 고정 여부, 조회수와 편집 버전 |
| `insight_assets` | 게시글별 이미지 소유 관계, 공용 `assets` 메타데이터와 연결 |
| `insight_suggestions` | 익명 건의와 처리 상태 |

게시글 버전이 바뀌면 이전 버전의 저장 요청은 409를 반환한다. 사진은 해당 게시글이 게시 상태이고 본문에 연결된 동안에 공개 API가 제공한다. 건의의 요청 제한에는 시간 구간별 해시를 사용한다.

## STEP 4-2 데이터 보존

[0007_review_safety.sql](../migrations/0007_review_safety.sql)은 공개 인사이트의 내용과 주소를 유지하면서 현재 게시본 스냅샷을 생성한다. `insight_posts`는 작업용 콘텐츠를 보관하고 `insight_publications`는 최신 공개 버전을 가리킨다. 관리자 이력 복원은 작업용 콘텐츠를 갱신한다. 조회수는 게시글 ID에 누적하며 1분 동안 같은 방문자를 중복 계산하지 않는다.

파일 삭제 후보의 참조는 장비 현행·과거 버전, 게시에 사용할 수 있는 생성 결과, 참고자료 버전, 인사이트 작업본 및 게시 이력에서 확인한다. 동시 변경으로 참조가 생기면 삭제를 거부한다. 관리자와 대상, 백업 체크섬 및 삭제 결과는 `asset_removals`에 남긴다.

## STEP 6-2 · 측정장비 데이터 설계

이 절은 STEP 6-3 이후의 **설계안**이다. 현재 마이그레이션은 0001~0009이며 아래 테이블과 API는 아직 없다. 새 구조는 기존 `equipment`, `equipment_revisions`, `equipment_publications`, `assets`와 QR·공개 주소를 수정하지 않는 추가 마이그레이션으로 만든다. D1은 검증·운영 각각 기존 DB를 사용하고 R2도 환경별 기존 비공개 버킷을 사용한다.

### 모델, 실물, 조직

| 제안 테이블 | 핵심 열과 관계 | 제약·이력 |
| --- | --- | --- |
| `measurement_org_units` | `id`, `parent_id`, `unit_type`(본부/관서/부서), `name`, `active` | 부모 FK, 같은 부모 안에서 이름 중복 방지. 초기 관서 **중부소방서**를 등록하고 해당 관서의 부서를 연결한다. 이동 후에도 조직 행은 보존한다. |
| `measurement_models` | `id`, 불변 `public_slug`, 선택적인 `source_equipment_id → equipment.id`, 생성·휴지통 시각 | 연결 대상은 관리자가 구조장비 목록에서 직접 선택한다. 같은 구조장비 모델을 복수 측정모델에 중복 연결하지 않도록 활성 연결 유일성을 둔다. 제조사·모델명 문자열만으로 자동 연결하지 않는다. |
| `measurement_model_revisions`, `measurement_model_publications` | 모델별 독립 정보의 수정본과 현재 공개본. 독립 모델에는 장비명·제조사·모델명·대표사진·제원·문서·영상 참조, 연결 모델에는 연계 정보와 측정장비 전용 설명만 저장 | 기존 장비의 공개본/수정본 패턴을 적용한다. 연결 모델의 공통 정보는 현재 게시된 `equipment_publications`에서 읽으며 원본 복제·수정은 하지 않는다. 원본이 비공개/휴지통이면 연결 모델의 공개 응답을 차단한다. |
| `measurement_model_assets` | 모델 수정본과 `assets.id`의 사진·설명서 PDF 연결 | 독립 모델의 공개본에 포함된 승인 파일만 공개 파일 API에서 제공한다. 기존 `public_asset_ids`를 무조건 확장하지 않는다. |
| `measurement_devices` | `id`, `model_id`, `current_unit_id`, `management_number`, `serial_number`, 원본 12열의 분류·상태·구분, 제조일·지급일, 불용 시각, `version` | 내부 UUID가 실물의 불변 식별자다. 한 모델에 여러 실물을 둔다. 관리번호는 Excel 원본에 없으므로 최초 가져오기에서 비워 두고 관리자가 나중에 입력한다. 활성 실물의 `(관서, 관리번호)`는 번호가 있을 때만 중복을 막는다. 시리얼은 TEXT로 저장한다. |
| `measurement_device_events` | `device_id`, `event_type`(부서 이동/수리/복귀/불용/정정), 이전·새 부서, 일자, 사유, 처리자 | 상태를 덮어써도 과거 사건은 삭제하지 않는다. 이동·수리·불용은 현재 상태와 사건 기록을 한 D1 트랜잭션에서 갱신한다. 정정은 원 사건을 보존하고 정정 사건을 추가한다. |
| `measurement_schedules` | `(device_id, kind)` 복합 키, 주기 개월, `legacy_last_on`, `next_due_on`, 일자 출처(import/manual), 변경 버전 | 최초 Excel의 최근·차기 교정일자를 일정에 그대로 보존한다. `legacy_last_on`은 **이력 건수에 포함하지 않는다**. 최초 업로드에서 과거 검·교정 이벤트나 성적서를 만들어 내지 않는다. 관리자가 차기일을 수정하면 변경 전후와 처리자를 감사 기록에 남긴다. |

기존 엑셀의 `장비분류`, `장비상태`, `장비구분`은 원본 선택값 확인 전까지 임의의 코드나 선택지를 만들지 않고 원문을 보존한다. 실제 원본을 받아 허용값·별칭·공백 규칙을 확정한 후 정규화와 검증 규칙을 추가한다. `부서`도 원문과 매핑 결과를 미리 보여 주고, 알 수 없는 부서를 자동으로 다른 부서에 넣지 않는다. 제조사·모델명이 같아도 모델 연결은 후보 제안과 관리자 확정 단계로 분리한다. 제조번호가 공란이거나 중복 가능하면 경고와 별도 검토 대상으로 남기며 임의의 번호를 생성하지 않는다.

### 검·교정, 성적서, 사업

| 제안 테이블 | 핵심 열과 관계 | 제약·이력 |
| --- | --- | --- |
| `measurement_calibration_events` | `id`, `device_id`, `kind`(검정/교정), 실시일, 기관, 결과, 성적서 번호, 비용(정수 원), 비고, `project_id` 선택, `supersedes_event_id`, 작성자·시각 | **실제로 확인된 실시 내역만** 등록한다. 정정 시 이전 행을 보존하고 새 행을 연결한다. 최근 실시일은 유효 이벤트의 최신 날짜와 Excel의 `legacy_last_on`을 비교해 표시하고 출처를 구분한다. |
| `measurement_certificates` | `id`, `asset_id → assets.id`, 성적서 번호·기관·발행일, 소유 관서, 검증 버전·체크섬 | 파일은 R2에 단일 보관하고 교체 때 새 파일/버전을 만든다. 실물당 복제하지 않는다. |
| `measurement_event_certificates` | `(event_id, certificate_id)` 복합 키 | 하나의 성적서를 여러 실물의 검·교정 이벤트에 연결한다. 연결 변경은 감사 기록에 남긴다. |
| `measurement_projects` | `id`, 연도, 구간(상반기/하반기/기타), 사업명, 시작·종료일, 기관, 예산(정수 원), 소유 관서·상태 | 연도·구간이 같아도 복수 사업을 허용한다. 사업명은 무조건 유일하지 않다. |
| `measurement_project_targets` | `(project_id, device_id)` 복합 키 | 사업 대상 실물을 등록한다. 사업에 연결된 이벤트는 같은 사업의 대상 실물에 속해야 한다. |
| `measurement_project_files` | 사업 ID, 파일 종류(공문/결과보고서), `asset_id → assets.id`, 버전·등록자 | PDF 원본과 이전 버전을 보존하며 내부 인증 후에만 제공한다. |
| `measurement_import_jobs`, `measurement_import_rows` | 원본 파일 SHA-256(기록용), 서버가 확인한 정규화 행 묶음의 체크섬, 관서·작성자, 행 번호·원문·정규화 값·검증 결과·확정 결과·재시도 키 | 미리보기와 확정을 분리한다. 같은 파일/행의 재시도는 동일 실물을 다시 만들지 않는다. 원본과 오류는 관리자만 열람하며 보존기간을 운영 정책으로 정한다. |
| `measurement_audit_log` | 대상 종류/ID, 행위, 변경 전후 요약, 처리자, 시각, 관서 범위 | 이력·일정·성적서 연결·사업·엑셀 확정과 권한 변경을 추적한다. 비밀값과 PDF 본문은 기록하지 않는다. |

모든 내부 목록·이벤트·파일에 `org_unit_id` 또는 조직을 역추적할 수 있는 FK를 둔다. 지금은 기존 Access 및 `ADMIN_EMAILS`의 전체 관리자만 사용한다. 향후 본부/관서 권한을 도입할 때 별도 관리자 범위 테이블을 만들고 **서버 쿼리와 파일 다운로드마다** 조직 범위를 검사한다. 클라이언트 필터만으로 권한을 구현하지 않는다.

### 관계 개요

```mermaid
erDiagram
  equipment o|--o| measurement_models : "명시적 연계"
  measurement_models ||--o{ measurement_model_revisions : "수정본"
  measurement_models ||--o{ measurement_devices : "실물"
  measurement_org_units ||--o{ measurement_devices : "소속"
  measurement_devices ||--o{ measurement_device_events : "이동·수리·불용"
  measurement_devices ||--o{ measurement_schedules : "일정"
  measurement_devices ||--o{ measurement_calibration_events : "검·교정"
  measurement_projects ||--o{ measurement_project_targets : "대상"
  measurement_devices ||--o{ measurement_project_targets : "참여"
  measurement_projects o|--o{ measurement_calibration_events : "사업 연결"
  measurement_calibration_events ||--o{ measurement_event_certificates : "성적서 연결"
  measurement_certificates ||--o{ measurement_event_certificates : "공유"
  assets ||--o| measurement_certificates : "비공개 PDF"
```

### 성적서 저장·접근과 자료 보존

성적서·공문·결과보고서는 기존 `assets`의 검증된 PDF 종류를 재사용하고 R2의 `measurements/{scopeId}/...` 아래 UUID 객체 키로 저장한다. 업로드 때 기존 PDF 파싱·능동 콘텐츠 차단·크기·SHA-256·저장 한도 검사를 그대로 적용한다. `assets.access_state='approved'`는 검증 완료를 뜻할 뿐 **익명 공개 권한을 주지 않는다**. 성적서와 사업 파일은 `public_asset_ids` 및 공개 모델 응답에 넣지 않는다. `/api/admin/measurements/.../files/{id}`에서 JWT·관리자 이메일·Origin·조직 범위·파일 연결을 다시 검사한 뒤 `Cache-Control: no-store`, `nosniff`, 안전한 다운로드 이름으로 제공한다. PDF 미리보기와 Range 요청에도 같은 검사를 수행한다. R2의 공개 도메인과 `r2.dev`는 비활성 상태를 유지한다.

성적서 1개가 여러 이벤트에 연결되므로 정리 작업은 **전체 연결과 수정이력·백업 상태를 재확인**한 후에만 수행한다. 원본 PDF는 교체와 정정 시 보존하며, 기존 운영 데이터와 QR 주소에는 손대지 않는다. 새 모델의 공개 URL은 별도 `/measurements/models/{slug}`로 두고 내부 실물 ID는 URL만으로 접근할 수 없게 관리자 API에서 검증한다.

### 기존 12열 엑셀 호환

가져오기와 내보내기 헤더 및 순서는 다음과 같이 고정한다. 기존 관리대장은 별도 양식 변경 없이 읽고, 내보내기도 같은 12열을 사용한다.

`장비분류 / 모델명 / 부서 / 시리얼번호 / 장비상태 / 장비구분 / 제조사 / 제조일자 / 지급일자 / 교정주기(개월) / 최근교정일자 / 차기교정일자`

관서 열이 없으므로 최초 가져오기 관서를 **중부소방서**로 기본 선택하고 확정 화면에 표시한다. 향후 다른 관서는 가져오기 화면에서 명시적으로 선택한다. 12열에는 장비관리번호가 없으므로 별도 관리자 편집 항목으로 관리한다. 시리얼번호는 화면·API·D1·내보내기에서 문자열이며, `0012-A` 같은 선행 0과 특수문자를 그대로 둔다. Excel 셀이 숫자로 저장되어 표시 형식도 없는 경우 원래 선행 0은 복원할 수 없으므로 해당 행을 검토 대상으로 표시한다.

브라우저에서 원본 Excel 워크북의 헤더 위치·12열 순서·셀 표시값·날짜 형식(1900/1904 체계)을 읽어 미리보기한다. 실제 원본의 확장자(`.xlsx`/`.xls` 등), 제목행·병합셀·시트 이름은 추후 제공될 파일로 확인한다. 원본이 구형 `.xls`이면 이용자에게 양식 변환을 요구하지 않고 안전한 읽기 방식의 지원 여부를 구현 전에 검증한다. 매크로는 실행하지 않는다. 원문은 보존하고 날짜는 유효한 ISO 날짜로 정규화하며 주기는 양의 정수 개월로 검사한다. 파일 안과 D1의 중복 후보는 관서·부서·시리얼·제조사·모델·관리번호를 함께 제시하되 자동 병합하지 않는다. 관리자는 새 등록, 기존 실물 갱신, 건너뛰기를 행별로 선택하고 결과를 다시 검토한다. 최초 가져오기는 `최근교정일자`를 `legacy_last_on`, `차기교정일자`를 `next_due_on`에 저장한다. 확인되지 않은 기관·결과·비용·성적서와 과거 이벤트는 생성하지 않는다.

확정 요청은 파싱된 정규화 행을 서버에서 다시 검증하고 서버가 계산한 행 묶음 체크섬으로 재시도를 식별한다. 클라이언트가 보낸 원본 파일 해시는 추적용이며 단독 신뢰하지 않는다. 작은 묶음으로 저장하고 행별 성공/실패·재시도 키를 기록해 중단 후 재개한다. 오류가 있는 행은 명시적으로 미반영 상태로 남긴다. 내보내기는 관리자 범위에서 부서·장비·연도·사업 필터로 페이지 조회한 데이터를 브라우저에서 `.xlsx`로 생성하고 **항상 원본 12열과 순서**를 유지한다. 해당 대장에 표현할 수 없는 사업·성적서·상세 이력은 별도 보고서 파일 또는 관리 화면에서 제공하고, 기존 양식 다운로드 파일은 12열 단일 시트로 유지한다. CSV 수식 주입과 Excel 수식·매크로·외부 링크는 입력에서 실행하지 않고, 출력 문자열의 수식 시작 문자는 일반 텍스트 셀로 기록한다.

### 무료 운영 가정과 계측

새 기능은 기존 Workers Free·D1·R2 사용량에 합산된다. 사업·실물·이력 목록은 인덱스와 페이지 나눔으로 읽기 행 수를 제한하고, `.xlsx` 해석·생성은 관리자 브라우저에서 처리한다. Worker는 행별 유효성·권한·중복을 다시 확인한다. 대용량 파일/일괄 확정은 한 요청에 몰지 않고 크기와 건수 상한을 정해 재개 가능한 작은 묶음으로 처리한다. 새 기능에서 Browser Run을 사용하지 않는다.

예시 가정으로 실물 1,000개, 연 2회 검·교정, 성적서 1개당 실물 10개, PDF 1개 1.5 MiB라면 성적서는 연 200개, 약 300 MiB/년(원본만)이다. 10,000개로 늘면 연 약 3 GiB에 이력·버전·백업·검증환경 사용량이 더해진다. 이는 용량 추정이며 무료 운영 보증이 아니다. 현행 [무료 한도](DEPLOYMENT.md#공식-무료-한도와-사용량-예시)의 Workers 요청·CPU, D1 읽기/쓰기·저장량, R2 GB-month·Class A/B를 검증/운영 **계정 합계**로 측정한다. 설계 구현 전 12열 원본과 예상 실물·연간 이력·성적서 건수를 받아 다시 산정하고, 격리 시험에서 가져오기 100·500·1,000행, 성적서 재사용, 권한 차단과 백업·복원을 검증한다. 한도를 넘는 입력은 업로드/확정을 거부하고 원인·재시도 방법을 안내한다. 요금제 변경은 별도 승인 사항이다.
