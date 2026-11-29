# 바뀐 내용

버전 번호는 `VERSION` 파일에 있고, 설치하면 `CLAUDE.md` 첫 줄에 기록됩니다.

## 다음 버전 (아직 배포 안 함)

- `제거하기.bat`: 하네스 훅, 파일, 하네스가 만든 규칙 파일만 뺍니다. 다른 훅과 설정, `CLAUDE.local.md`, 플러그인은 그대로 둡니다. 뺀 것은 백업 폴더로 옮깁니다.

## 1.0.0 (2026-11-30)

첫 공개 버전.

- Claude Code, Codex, Antigravity CLI(agy)에 같은 작업 규칙을 설치합니다. 규칙 종류: 비개발자용(`basic`), 개발자용(`dev`), 개발자용 + Unity(`unity`).
- 알림 훅: 매 대화마다 핵심 규칙을 다시 알려줍니다.
- 안전 훅: PowerShell로 코드·텍스트 파일 쓰기, `sed -i`, Unity 파일 직접 편집은 막습니다. 위험한 git 명령과 비밀 파일(`.env`, 키) 읽기는 Claude에서 확인 창을 띄우고, Codex·agy에서는 막습니다. 막은 기록은 `guard-log.jsonl`에 남깁니다(1MB에서 교체).
- 개인 규칙은 `CLAUDE.local.md`에 씁니다. 설치·업데이트가 건드리지 않습니다.
- `점검하기.bat`: 훅 등록, Codex 훅 승인 여부를 점검하고 규칙을 다시 복사합니다.
- `되돌리기.bat`: 설치 전 백업으로 되돌립니다. 되돌리기 전 상태도 따로 보관합니다.
- caveman, ponytail 플러그인을 검토한 버전(caveman v5.0.0, ponytail v5.3.3)으로 고정해 설치합니다. `-NoPlugins`로 건너뛸 수 있습니다.
