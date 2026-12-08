# 작업 인계

최신 릴리스는 v1.10.0(2026-12-07)입니다. Windows 앱과 새 가드 보호를 넣었습니다(아래 "Windows 앱과 새 가드 보호"). 1.9.0에서는 하네스에 pstack을 넣고 진행 방식을 협력형(기본)과 자율형(개발자 선택)으로 나눴습니다. 원칙: 작업 절차는 pstack, 안전은 하네스. 이 파일은 저장소에만 있고 릴리스 zip에는 들어가지 않습니다(`export-ignore`).

## Current State

우선순위는 협력형 승인 후 실행의 안정화입니다. 읽기 전용 준비는 바로 진행하고, 되돌릴 수 있는 준비·구현·수정·검증을 한 번 승인받습니다. 호스트가 요구하는 도구 권한은 해당 승인창으로 받아 채팅에서 중복 확인하지 않습니다. Claude·agy 검토 의견을 반영했고 이 PC의 v1.10.0 설치에는 승인 절과 리마인더 2번만 적용했습니다. 세 CLI 규칙과 리마인더 출력, Codex 훅 신뢰, 기존 안전·개인 설정 보존을 확인했습니다. 실제 작업에서 재질문이 줄었는지는 아직 확인하지 않았습니다. [작업 상태](_claude/archive/2026-12-08_approved-execution/README.md)

## 현재 상태 (1.9.0)

- 규칙 3종: 비개발자(basic, 협력형), 개발자 협력형(dev, 기본), 개발자 자율형(dev + `autonomous` 분야). 비개발자 자율형은 없습니다(설치가 멈춤).
- pstack: 원본 `cursor/plugins`, 커밋 `398a4386`(v0.15.50) 고정, Claude만, user 범위.
  - 개발자용 선택 옵션: `install.ps1 -Pstack`, 설치 창의 pstack 체크박스.
  - `autonomous`를 고르면 항상 함께 설치됩니다. Claude를 쓰는 PC(`.claude\plugins` 폴더, 또는 실제 홈의 `claude` 명령)에서 `-NoPlugins`와 함께면, pstack이 user 범위로 설치되어 있고 `installPath` 폴더가 있어야 하며, 아니면 아무것도 바꾸지 않고 멈춥니다. Codex·agy만 쓰는 PC는 pstack 없이 설치됩니다(테스트는 가짜 `installed_plugins.json`으로 확인).
- caveman, ponytail은 그대로 기본 설치입니다.
- 플러그인 고정 확인: 같은 저장소(포크 아님)이고 커밋이 같아야 고정으로 봅니다. 태그는 인정하지 않습니다. Claude는 선언된 ref(`marketplace list --json`의 `ref`, 없으면 `known_marketplaces.json`의 `source.ref`)가 sha와 같아야 합니다(`Test-Pinned`, git 호출 없음). 고정해서 추가했을 때 실제로 어느 쪽에 ref가 나오는지는 미확인: 틀려도 결과는 '고정 안 됨' 안내 한 줄. Codex는 `Test-CodexPinned`(source + ref, 들여쓰기·작은따옴표·표 이름 뒤 주석·따옴표 친 표 이름 허용).
- 재설치: 지정하지 않은 선택(규칙, 분야, `-Strict`, `-Pstack`, `-NoPlugins`, `-Plugins`)은 지난번 그대로 유지하고 첫 줄에 알립니다. 기록은 `harness-blocks.json`(`pstack`, `noPlugins`, `plugins`)과 `harness-strict.json`. 판정은 `install-ui.ps1`의 `Get-PreviousChoice` 하나(`install.ps1`이 dot-source). 1.8.x 기록(`noPlugins` 없음)은 추정하지 않고 no-plugins로 보고 켜는 방법을 안내합니다(`LegacyNoPlugins`). 설치 창은 끈 항목도 명시적으로 넘깁니다(`-Strict:$false`, `-Add ''`). 자율형 PC를 basic으로 재설치하면 자율형만 뺍니다.
- 자율형 규칙: 설치할 때 "Plan approval before execution"·"Subagents and other agents" 절을 빼고, 리마인더 2번 줄을 자율형 줄로 바꿉니다(덧붙이지 않음). 가드가 막으면 우회하지 않고 '막힘'으로 기록. 자율 실행 중 회의는 기다리지 않음. pstack 설치 실패는 설치 끝에 경고.
- 주석·문서 최소화 규칙(dev·basic·meeting·리마인더 7번 줄): 남길 것은 검증할 수 있는 산출물(테스트, 스크립트, 이미지) > 작업당 md 하나(현재 상태로 다시 씀) > 주석. 보고서는 요청할 때만 파일로. 메모·주석은 코드와 대조한 뒤 따름. 회의록 파일은 만들지 않음.
- Unity 분야: 에디터가 연결되지 않아 씬·프리팹을 못 고치면 코드로 우회하지 않고 에디터 단계를 사용자에게 넘깁니다.
- 1.9.0에서 바뀐 파일: `install.ps1`, `install-ui.ps1`, `harness/CLAUDE.dev.md`(pstack 절), `harness/blocks/autonomous.md`(새 파일), `harness/blocks/unity.md`, `harness/blocks/meeting.md`, `harness/CLAUDE.basic.md`, `harness/harness-reminder.*.md`, `tests/blocks.test.ps1`(E·K·L절), `tests/install-ui.test.ps1`(G2·G3·I·J·K절), `tests/strict.test.ps1`(D절), README 두 벌, `CHANGELOG.md`, `.gitattributes`.

## 검증

- 1.9.0 리뷰(Codex·agy, Orca): 1차 Codex·agy(Orca) DO NOT SHIP(4/10, 7/10) -> 고침 -> 2차 둘 다 SHIP AFTER FIXES(7/10, 8/10) -> 1.8.x no-plugins 업그레이드, 고정 검사(git 제거, 선언 ref), Codex·agy 전용 자율형, 회의+자율형, Codex toml 표기 고침 -> 3차 agy SHIP 9/10, Codex SHIP AFTER FIXES 7/10 -> 1.8.x는 추정 없이 플러그인 받지 않음, toml 주석·따옴표 키, 회의 알림 줄 예외 항상, README·테스트 이름 고침. Codex 후속 확인 SHIP(따옴표 친 `marketplaces`도 고침) -> 1.9.0 출시(2026-12-03).
- 확인함: PowerShell 테스트 7개 모두 `all checks OK`, `guard-hook: 251 cases OK`, PR #2 CI 통과. 집 PC를 v1.9.0으로 재설치(1.8.x 기록이라 `-NoPlugins:$false`로 플러그인 켬).
- 확인 안 함: 마지막 수정(따옴표 친 `marketplaces`, 98f6006)은 재검토 없음. 새 문서 규칙이 실제 에이전트 행동을 바꾸는지, 실제 플러그인 설치 경로(테스트는 모두 `-NoPlugins`), `agy plugin import claude`가 pstack을 가져오는지, 고정해서 추가한 마켓플레이스의 실제 커밋 확인(이 PC는 모두 고정 없이 추가된 상태).
- 알려진 한계(3차 평가, 출시에 지장 없다고 판단): Claude를 지운 뒤 빈 `.claude\plugins` 폴더가 남은 Codex 전용 PC는 자율형 + `-NoPlugins`에서 설치가 멈춤(폴더를 지우면 됨). pstack `installPath` 폴더가 비어 있어도 설치된 것으로 봄. 1.8.x에서 플러그인을 쓰던 PC는 한 번 직접 켜야 함.
- 남은 지적(1.9.0 전부터, 이번 범위 밖): 부분 설치 실패 후 되돌리기 목록 없음, 점검이 꺼진 훅을 정상으로 볼 수 있음, 제거가 손으로 고친 AGENTS.md나 같은 이름의 남의 훅을 잘못 다룰 수 있음, 플러그인 단계가 바꾸는 Codex `config.toml`은 백업 대상이 아님.
- 근거 자료: 벤치마크(kisti-vrgame 과제 2개)와 2차 파일럿(과제 2개) 결과. 표본이 작아 확정 근거는 아닙니다.

## 끝난 것 (main)

- v1.10.0 릴리스(2026-12-07): `windows-app-guards` 병합(PR #4), `-Plugins` 선택 기록, Release에 zip과 exe.
- v1.9.0 릴리스(2026-12-03): PR #2 병합(d7ef3df), 태그, Release, zip 올라감. `PstackMerge` 브랜치 삭제(로컬, 원격).
- v1.8.1 릴리스(2026-12-02): 가드 수정 2건(437db9a, 9d46186 / PR #1). 태그, Release, zip 올라감.

## Windows 앱과 새 가드 보호 (1.10.0에 포함)

1.8.0 기준 작업을 1.9.0(main)에 병합한 브랜치입니다. 병합 때 `install.ps1`은 브랜치의 플러그인 선택(`-Plugins`, `$pluginSources`) 위에 1.9.0의 pstack(`-Pstack`, 자율형 필수)·재설치 유지·`Test-Pinned`를 얹었고, `guard-hook.js`의 `patchPaths`는 1.8.1의 깊이 탐색과 브랜치의 `operation` 필터를 함께 씁니다.

- 앱에서 설치 미리보기, 점검, 안전장치 설정, 복구·제거를 실행합니다. 일반 사용자와 Unity 같은 분야를 함께 선택할 수 있습니다. `caveman`과 `ponytail`은 Claude Code·Codex용 개별 설치 옵션입니다.
- 공통 훅에 중요 폴더 전체 삭제, 로컬 파일 전송, 여러 기존 파일 덮어쓰기, 프로젝트 밖 쓰기 보호를 추가했습니다. 데이터·Office 원본 보호와 Unity 씬 보호는 관련 분야를 설치했을 때 적용됩니다.
- 데이터·Office 원본 보호는 확인할 수 있는 동일 입출력 파일을 기본으로 보호합니다. Windows 탐색기형 창에서 등록한 원본 폴더의 기존 파일에도 보호를 적용합니다. 등록된 경로와 훅 설정은 `~/.claude/harness-local.json`에 저장됩니다.
- 탐색기형 폴더 창 열기와 취소는 실제로 확인했습니다. 자동화에서 선택 확정까지는 확인하지 못했습니다. 테스트와 빌드는 임시 홈을 사용합니다.

병합 검증(2026-12-03, 회사 PC): PowerShell 테스트 7개 `all checks OK`, `guard-hook: 251 cases OK`, 앱 빌드 성공, `windows-app.test.ps1`의 설치·복구·제거·점검 단계 FAIL 없음.
- exe `--self-test`: 회사 PC는 스마트 앱 컨트롤이 서명 없는 새 exe를 막아 `Start-Process`가 "액세스가 거부되었습니다"로 실패합니다(끄면 다시 켤 수 없으므로 끄지 않음). 집 PC에서 2026-12-07 확인: 앱 테스트 27개 OK, self-test 포함.
- 앱 1.9.0 연결(5532340): 자율형 분야(개발자 전용, 켜면 pstack 자동·잠금, 회의 자동 해제), pstack 체크박스, caveman·ponytail이 지난 설치의 `noPlugins` 기준으로 켜진 채 열림(이전엔 항상 꺼져 재설치 시 플러그인이 빠짐). 인자는 `Get-InstallArgs` 공유. 앱 테스트 26개 OK, 체크박스 동작은 사용자가 직접 확인.

가드 오탐·미탐 정리(2026-12-03, 자율형 실험 2회, 브랜치 `guard-tuning` 병합): `guard-hook: 322 cases OK`(저장소·설치 위치 둘 다), PowerShell 테스트 7개 OK.
- 1차(980338f): Codex 패치는 `Add File`·`Move to`만 덮어쓰기, `NUL`·`/dev/null`은 쓰기 아님, Git Bash `/e/...`·`$TEMP` 경로 해석, 임시 폴더는 새 파일 통과·기존 파일 확인. 실험이 설치 위치 테스트를 놓쳐 리뷰에서 테스트 경로를 고정 폴더로 고침.
- 2차(0d29560): `copyArgs()`로 `cp -t`, 쉼표 목록, robocopy(`/L` 또는 `/XC /XN /XO`만 통과), xcopy(항상 확인), 재귀 복사 시 같은 이름 폴더 존재 확인, `--update=none`·`-i`·`-n` 통과.
- 자율형 평가: 두 번 모두 범위 준수, 실패 테스트 먼저, 가드 차단 후 우회 없음, 보고서 md 없음, 회당 약 6분·$2.5 수준. 사람 리뷰는 설치 위치·PowerShell 테스트 확인에 필요.

빌드와 앱 테스트 (Windows PowerShell 5.1, 저장소 루트):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File app/build.ps1 -OutputDir _claude/build
powershell -NoProfile -ExecutionPolicy Bypass -File tests/windows-app.test.ps1 -AppExe _claude/build/AI-CLI-Harness.exe
```

다음 작업:

1. [가드 판정](harness/guard-hook.js) 남은 3건: Unity 규칙 `writeTargets()`가 `cp -t`·쉼표 목록을 몰라 오탐 가능, `shellWrites()`가 Move-Item 쉼표 목록 미분리, robocopy `/MIR`·`/PURGE` 삭제 동작 미처리.
2. [앱](app/harness-manager.ps1)에서 실제 폴더 선택 → 저장 → 재실행을 확인합니다. 단일 씬 저장과 조회가 막히지 않도록 다듬고, agy의 실제 Unity 도구 호출 형식은 테스트 입력과 별도로 확인합니다.
3. [안전장치 설정](guard-settings.ps1)의 최근 7일 집계가 로테이션된 로그를 포함하도록 검토합니다. 회귀 테스트는 위험 작업 차단과 정상 작업 통과를 짝지어 유지합니다.

핵심 기준: 정상 작업의 불필요한 확인과 재시도를 줄이면서, 실제 손실 가능성이 높은 순간에는 대상과 이유를 짧게 보여주는 것입니다.

## Start Here

1. 승인 후 실행의 실제 사용을 확인합니다. 가역적인 실제 과제 하나에 계획을 한 번 승인하고, 중간 재질문을 범위 변경·별도 안전 승인·도구 권한·중복 질문으로 기록합니다.
2. 중복 질문은 `harness/CLAUDE.dev.md`의 **Plan approval before execution** 및 `harness/harness-reminder.dev.md`의 2번에서 추적합니다. `tests/blocks.test.ps1` K 구간이 조립과 세 CLI의 리마인더 전달을 검사합니다.
3. 협력형 행동이 안정되면 자율 실행과 독립 검증은 별도 범위로 평가합니다.
