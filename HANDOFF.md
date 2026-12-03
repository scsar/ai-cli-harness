# Windows 앱 작업 인계

`windows-app-guards` 브랜치는 v1.8.0 이후 Windows 앱과 새 안전 훅을 집에서도 이어서 개발하기 위한 작업본입니다.

## 현재 상태

- 앱에서 설치 미리보기, 점검, 안전장치 설정, 복구·제거를 실행합니다. 일반 사용자와 Unity 같은 분야를 함께 선택할 수 있습니다. `caveman`과 `ponytail`은 Claude Code·Codex용 개별 설치 옵션입니다.
- 공통 훅에 중요 폴더 전체 삭제, 로컬 파일 전송, 여러 기존 파일 덮어쓰기, 프로젝트 밖 쓰기 보호를 추가했습니다. 데이터·Office 원본 보호와 Unity 씬 보호는 관련 분야를 설치했을 때 적용됩니다.
- 데이터·Office 원본 보호는 확인할 수 있는 동일 입출력 파일을 기본으로 보호합니다. Windows 탐색기형 창에서 등록한 원본 폴더의 기존 파일에도 보호를 적용합니다. 등록된 경로와 훅 설정은 `~/.claude/harness-local.json`에 저장됩니다.
- 탐색기형 폴더 창 열기와 취소는 실제로 확인했습니다. 자동화에서 선택 확정까지는 확인하지 못했습니다. 테스트와 빌드는 임시 홈을 사용합니다.

## 집에서 빌드하기

Windows PowerShell 5.1에서 저장소 루트를 기준으로 실행합니다.

```powershell
git fetch origin
git switch --track origin/windows-app-guards
powershell -NoProfile -ExecutionPolicy Bypass -File app/build.ps1 -OutputDir _claude/build
powershell -NoProfile -ExecutionPolicy Bypass -File tests/windows-app.test.ps1 -AppExe _claude/build/AI-CLI-Harness.exe
```

이미 해당 로컬 브랜치가 있으면 `git switch windows-app-guards`로 전환한 뒤 `git pull --ff-only`를 실행합니다.

## 다음 작업

1. [가드 판정](harness/guard-hook.js)의 오탐부터 줄입니다. agy와 읽기 전용 토론에서 구현·테스트 파일을 함께 바꾸는 일반 Codex 패치는 통과시키고, 여러 기존 파일을 실제로 덮어쓰는 복사는 확인하자는 데 합의했습니다. `NUL`·`/dev/null` 출력은 예외 후보입니다. 임시 폴더는 새 파일 생성과 기존 파일 덮어쓰기를 구분해 검증합니다.
2. [앱](app/harness-manager.ps1)에서 실제 폴더 선택 → 저장 → 재실행을 확인합니다. 단일 씬 저장과 조회가 막히지 않도록 다듬고, agy의 실제 Unity 도구 호출 형식은 테스트 입력과 별도로 확인합니다.
3. [안전장치 설정](guard-settings.ps1)의 최근 7일 집계가 로테이션된 로그를 포함하도록 검토합니다. 회귀 테스트는 위험 작업 차단과 정상 작업 통과를 짝지어 유지합니다.

핵심 기준은 정상 작업의 불필요한 확인과 재시도를 줄이면서, 실제 손실 가능성이 높은 순간에는 대상과 이유를 짧게 보여주는 것입니다.
