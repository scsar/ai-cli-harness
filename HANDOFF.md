# 작업 인계

최신 릴리스는 v1.9.0(2026-12-03, PR #2)입니다. 하네스에 pstack을 넣고 진행 방식을 협력형(기본)과 자율형(개발자 선택)으로 나눴습니다. 원칙: 작업 절차는 pstack, 안전은 하네스. 이 파일은 저장소에만 있고 릴리스 zip에는 들어가지 않습니다(`export-ignore`).

## 현재 상태 (1.9.0)

- 규칙 3종: 비개발자(basic, 협력형), 개발자 협력형(dev, 기본), 개발자 자율형(dev + `autonomous` 분야). 비개발자 자율형은 없습니다(설치가 멈춤).
- pstack: 원본 `cursor/plugins`, 커밋 `398a4386`(v0.15.50) 고정, Claude만, user 범위.
  - 개발자용 선택 옵션: `install.ps1 -Pstack`, 설치 창의 pstack 체크박스.
  - `autonomous`를 고르면 항상 함께 설치됩니다. Claude를 쓰는 PC(`.claude\plugins` 폴더, 또는 실제 홈의 `claude` 명령)에서 `-NoPlugins`와 함께면, pstack이 user 범위로 설치되어 있고 `installPath` 폴더가 있어야 하며, 아니면 아무것도 바꾸지 않고 멈춥니다. Codex·agy만 쓰는 PC는 pstack 없이 설치됩니다(테스트는 가짜 `installed_plugins.json`으로 확인).
- caveman, ponytail은 그대로 기본 설치입니다.
- 플러그인 고정 확인: 같은 저장소(포크 아님)이고 커밋이 같아야 고정으로 봅니다. 태그는 인정하지 않습니다. Claude는 선언된 ref(`marketplace list --json`의 `ref`, 없으면 `known_marketplaces.json`의 `source.ref`)가 sha와 같아야 합니다(`Test-Pinned`, git 호출 없음). 고정해서 추가했을 때 실제로 어느 쪽에 ref가 나오는지는 미확인: 틀려도 결과는 '고정 안 됨' 안내 한 줄. Codex는 `Test-CodexPinned`(source + ref, 들여쓰기·작은따옴표·표 이름 뒤 주석·따옴표 친 표 이름 허용).
- 재설치: 지정하지 않은 선택(규칙, 분야, `-Strict`, `-Pstack`, `-NoPlugins`)은 지난번 그대로 유지하고 첫 줄에 알립니다. 기록은 `harness-blocks.json`(`pstack`, `noPlugins`)과 `harness-strict.json`. 판정은 `install-ui.ps1`의 `Get-PreviousChoice` 하나(`install.ps1`이 dot-source). 1.8.x 기록(`noPlugins` 없음)은 추정하지 않고 no-plugins로 보고 켜는 방법을 안내합니다(`LegacyNoPlugins`). 설치 창은 끈 항목도 명시적으로 넘깁니다(`-Strict:$false`, `-Add ''`). 자율형 PC를 basic으로 재설치하면 자율형만 뺍니다.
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

- v1.9.0 릴리스(2026-12-03): PR #2 병합(d7ef3df), 태그, Release, zip 올라감. `PstackMerge` 브랜치 삭제(로컬, 원격).
- v1.8.1 릴리스(2026-12-02): 가드 수정 2건(437db9a, 9d46186 / PR #1). 태그, Release, zip 올라감.

## Start Here

1. `windows-app-guards` 브랜치(회사 PC 로컬, 원격에 없음)에도 `HANDOFF.md`가 있습니다. push한 뒤 합칠 때 두 내용을 한 파일로 정리합니다.
2. 실제 설치 확인: 테스트용 PC나 계정에서 `install.ps1 -Rules dev -Add autonomous`를 실행하고 `claude plugin list`에 `pstack@cursor-plugins`가 보이는지 확인합니다.
