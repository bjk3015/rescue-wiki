# 구조위키 관리자 사용설명서

담당자에게 받은 구조위키 주소를 열면 누구나 공개 장비를 검색할 수 있습니다. 편집할 때는 주소 뒤에 `/admin`을 붙여 승인받은 이메일로 로그인하세요. 다른 사람의 공용 PC를 쓸 때는 작업을 마치고 관리자 화면에서 로그아웃하세요. [관리자 대시보드 화면](screenshots/ops-dashboard-desktop.png)

## 장비 등록과 자료 편집

1. **장비 관리 → 신규 등록**에서 공식 장비명, 별칭, 제조사, 모델명과 분류를 입력합니다. 원문 분류번호의 앞자리 0을 유지합니다. 비슷한 장비는 **복제**로 등록한 뒤 모델과 자료를 다시 확인합니다. 새 장비에는 새 주소가 생깁니다. [신규 등록 화면](screenshots/admin-new-desktop-light.png) · [기본정보 화면](screenshots/content-basic-desktop-light.png)
2. **대표사진**에서 승인된 JPG·PNG와 사진 설명을 넣습니다. **제원표**에는 단위와 출처를 확인한 값을 한 줄씩 추가합니다. 다른 장비의 제원표를 복사했으면 각 값을 해당 모델의 공식 설명서와 대조하세요. [대표사진](screenshots/content-cover-desktop-light.png) · [제원표](screenshots/content-specs-desktop-light.png)
3. **사용방법**, **점검 및 정비방법**, **주의사항** 편집기에 내용을 입력합니다. 제목, 목록, 표와 본문 사진을 사용해 구역을 정리합니다. **시연영상**에는 출처와 유튜브 원본 링크를 입력하고, **관련 자료**에는 배포 승인을 받은 PDF와 출처를 등록합니다. PDF 직접 업로드는 원본 파일을 보관합니다. PDF 생성은 작성한 웹 문서를 인쇄용으로 변환합니다. [문서 편집](screenshots/content-editor-desktop-light.png) · [시연영상](screenshots/content-videos-desktop-light.png) · [PDF 등록](screenshots/content-pdf-track-desktop-light.png)
4. 여러 장비가 함께 쓰는 PDF는 **공통 참고자료**에 등록합니다. 자료를 공개한 뒤 본문 편집기의 **각주**에서 해당 자료를 선택합니다. 참고자료 교체는 다른 장비의 각주에도 영향을 주므로 게시 전 연결된 자료를 확인하세요. [참고자료 화면](screenshots/pdf-step38-reference-management.png) · [각주 삽입](screenshots/pdf-step38-footnote-editor.png)
5. 화면의 저장 상태가 완료됐는지 확인합니다. 저장에 실패하면 현재 탭의 입력을 먼저 복사하거나 재시도하세요. 로그인 만료 안내가 표시되면 다시 로그인하고 입력을 확인합니다. 다른 담당자가 먼저 수정한 경우에는 자신의 입력을 복사한 뒤 최신 내용을 열어 변경 사항을 합칩니다. 게시된 버전은 새 수정본을 게시할 때까지 공개됩니다. [미리보기 화면](screenshots/content-preview-desktop-light.png)

## 검토, 게시, QR 인쇄

**자료 관리**에서 사진과 PDF의 출처, 저작권, 개인정보 및 외부 공개 가능 여부를 확인하고 공개를 승인합니다. 개별·통합 **PDF 생성**을 실행하고 사용자 화면과 PDF 미리보기에서 쪽번호, 사진, 표, 각주와 QR을 대조합니다. 수정본의 검토가 끝나면 **게시**를 누르고, 로그인하지 않은 창에서 공개 장비와 파일을 다시 엽니다. [자료 관리](screenshots/content-materials-desktop-light.png) · [PDF 생성](screenshots/pdf-step38-generation.png) · [게시 검토](screenshots/pdf-step38-publishing-review.png)

**QR코드** 화면에서 공개 장비를 선택하고 PNG·SVG 또는 A4 라벨을 내려받습니다. 운영 주소를 확인하고 실제 크기로 시험 인쇄한 뒤 스마트폰 카메라로 읽어 봅니다. 검증용 QR과 비공개 장비의 QR은 현장에 부착하지 않습니다. 기존 장비를 편집하거나 이전 버전으로 돌아가도 같은 주소를 사용합니다. [QR 발급 화면](screenshots/ops-qr-desktop.png) · [A4 라벨 화면](screenshots/ops-qr-print-desktop.png)

## 접수, 통계, 복원

- **오류 및 수정 요청**에서 당시 게시본과 요청 항목을 읽고 상태, 처리 결과와 메모를 저장합니다. 공개 장비를 고칠 때는 수정본을 작성하고 다시 검토해 게시합니다. [접수 관리 화면](screenshots/ops-requests-desktop.png)
- **통계**에서 기간을 고르고 전체, 장비별, 분류별 추이를 확인하거나 CSV를 받습니다. 집계는 한국 날짜를 사용합니다. [통계 화면](screenshots/ops-statistics-desktop.png)
- **수정이력**에서 이전 버전을 열어 현재 내용과 비교합니다. **복원**으로 작업용 수정본을 만들고 검토한 뒤 게시합니다. 긴급히 자료 노출을 중지할 때는 **비공개 전환**을 먼저 선택합니다. **휴지통**에서는 장비를 비공개 상태로 되살릴 수 있습니다. [수정이력 화면](screenshots/ops-history-desktop.png) · [휴지통 화면](screenshots/ops-trash-desktop.png)
- **백업 관리**에서 소규모 백업을 만들고 목록에 나타난 파일을 내려받습니다. 용량 한도를 넘거나 장애 복구를 준비할 때는 운영 담당자가 [전체 백업 및 복구](BACKUP.md)를 실행합니다. [백업 화면](screenshots/ops-backup-desktop.png)
- **환경설정**에서 공개 안내 문구, 보기 방식, 접수 사용 여부와 QR 라벨 모양을 관리합니다. 관리자 이메일 권한은 화면에서 직접 편집하지 않고 운영 담당자가 Access와 Worker의 허용 목록에서 함께 변경합니다. [환경설정 화면](screenshots/ops-settings-desktop.png)

장애가 발생하면 문제가 있는 주소, 시각, 장비 이름, 오류 메시지를 운영 담당자에게 전달하세요. 비밀값과 로그인 토큰은 보내지 않습니다. 운영 담당자는 Cloudflare 대시보드에서 최근 배포, 오류와 사용량을 확인하고 GitHub Pull Request에서 업데이트 내용과 테스트 결과를 검토합니다. [인수인계](HANDOVER.md) · [Cloudflare 사용량 기준](DEPLOYMENT.md#공식-무료-한도와-사용량-예시)
