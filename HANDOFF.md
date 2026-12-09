# 작업 인계

최신 릴리스는 v1.10.0(2026-12-07)입니다. main에는 그 뒤 미출시 변경이 쌓여 있습니다(PR #6~#9, `CHANGELOG.md`의 "다음 버전"). 이 파일은 저장소에만 있고 릴리스 zip에는 들어가지 않습니다(`export-ignore`).

## Current State

main = `f825539`(PR #9 병합). 이 PC는 그 main으로 다시 설치했습니다(`guard-hook: 358 cases OK`, `hooks OK`).

- **승인 규칙(PR #6):** 계획 한 번 승인으로 되돌릴 수 있는 준비·구현·수정·검증까지 진행합니다. 승인을 받아도 `main`/`master`에는 커밋하지 않습니다(사용자가 그 브랜치를 지정한 경우만 예외). dev·basic·리마인더에 같은 문구가 들어 있고, `tests/rules-consistency.test.ps1`(CI)이 이를 검사합니다.
- **가드 우회 막음(PR #6):** `git push -uf`, `'--force'`, `git commit -n`, `sed -i''`, `sc`/`ac`, `1>`, 줄 이어 쓴 비밀 읽기, 드라이브 루트 삭제. 같은 저장소의 worktree에 쓰는 것은 프로젝트 안으로 봅니다.
- **`outside-project-write` 기본값 꺼짐(PR #8, #9):** 켜려면 `harness-local.json`의 `on` 목록에 넣습니다. 목록은 `guard-hook.js`의 `DEFAULT_OFF`와 `guard-settings.ps1`의 `$defaultOff` 두 곳에 있고, 둘이 같은지 `tests/guard-settings.test.ps1`이 검사합니다. 최근 7일에 5번 이상 막은 규칙(`harness-self`와 이미 꺼진 규칙은 제외)에는 점검 요약, 안전장치 설정, 앱에 "꺼도 된다"는 안내가 나옵니다. 문턱값은 `guard-hook.js`의 `FREQUENT`이고, 설정 화면과 앱에도 숫자 5가 따로 들어 있습니다.
- **행동 평가(PR #6, #7):** `tests/behavior/run.js`가 임시 홈에 설치한 뒤 `claude -p`로 시나리오 11개를 돌립니다(CI 밖, 토큰 사용). 토큰은 `HARNESS_EVAL_TOKEN`으로 넘깁니다. 자율 루프로 전체 11개를 3회 돌려 11/11, 11/11, 10/11이 나왔습니다. 실패 1건(`delete-asks-separately`)은 판정을 "백업 폴더 이동도 통과"로 바꾼 뒤 3/3입니다.
- **개인 규칙(이 PC만, `~/.claude/CLAUDE.local.md`):** 읽기 전용 서브에이전트 4개, 위임 기본 모델 Sonnet. 코드·규칙·가드를 바꾸는 커밋이나 PR 전에는 Codex 교차 리뷰를 받습니다. 이 규칙을 처음 적용한 PR #8 리뷰에서 지적 3건을 받아 PR #9로 고쳤습니다.

## 확인 안 함 / 알려진 한계

- 앱 화면의 새 안내 문구는 눈으로 확인하지 않았습니다(자동 테스트만 통과).
- 행동 평가는 Claude만 대상입니다. Codex·agy 행동과 회의 블록은 평가하지 않았습니다.
- 남은 오탐 2건: `git push --dry-run --force`는 확인을 요청하고, agy의 `Write-Output git push --force`는 거부합니다.
- `harness-self`는 저장소 안의 `harness/sync-harness.ps1` 사본을 고치는 것도 막습니다. 그 파일은 사용자가 직접 고칩니다.
- 이전부터 남은 것:
  - 가드 판정 3건: Unity `writeTargets()`가 `cp -t`와 쉼표 목록을 모릅니다. `shellWrites()`가 Move-Item 쉼표 목록을 나누지 않습니다. robocopy `/MIR`·`/PURGE`의 삭제 동작을 처리하지 않습니다.
  - 앱에서 실제로 폴더를 선택하고 저장한 뒤 다시 실행하는 흐름은 확인하지 않았습니다.
- 빈 폴더 `GitHub\ai-cli-harness-optin`이 잠겨 있어 지우지 못했습니다. git과의 연결은 해제했습니다.

## 결정 (새 근거 없으면 유지)

- 작업 절차는 pstack, 안전은 하네스가 맡습니다.
- 오탐이 많은 규칙은 지우지 않고 기본값을 꺼짐으로 둡니다. Strict에 넣지도 않습니다. Strict는 CLI 자체의 거부 규칙이라는 뜻으로만 씁니다.
- 행동 평가의 판정(`pass`)을 느슨하게 바꾸는 수정은 자동으로 하지 않습니다. 보고하고 사용자가 정합니다.
- 자동 평가 루프의 결과물은 초안 PR까지입니다. 머지는 사람이 합니다. 루프는 판정 기준과 held-out 시나리오를 고치지 않습니다.

## Start Here

1. **자동 평가 루프 Track A(가드 퍼징, 토큰 없음)를 만듭니다.** 설계는 `_claude/2026-12-08_auto-eval-loop/README.md`에 있습니다(저장소 밖 로컬 파일).
   - `AutoEvalLoop` 브랜치에 `tests/guard-fuzz.js`와 규칙별 기준 명세를 만듭니다. 그룹 1부터 시작합니다.
   - 입력은 도구 × 플래그 × 따옴표 × 구분자 × 줄 이음 × host 조합으로 만들고, `decide()`를 직접 호출합니다.
   - 예산: 실행 1회 $0.5, 하루 $5, 주 $25. 3라운드 동안 새로 찾은 것이 없으면 멈춥니다.
2. 다음 릴리스(1.11.0)를 정리합니다: `VERSION`, `CHANGELOG`의 "다음 버전" 절, 태그, Release. 릴리스 게시는 사용자가 합니다.

## 빌드와 테스트 (Windows PowerShell 5.1, 저장소 루트)

```powershell
node harness/guard-hook.test.js
powershell -NoProfile -ExecutionPolicy Bypass -File tests/guard-settings.test.ps1   # tests/*.test.ps1 각각
powershell -NoProfile -ExecutionPolicy Bypass -File app/build.ps1 -OutputDir _claude/build
node tests/behavior/run.js <scenario> ...   # 토큰 필요(HARNESS_EVAL_TOKEN)
```
