# pstack 통합 작업 인계

`PstackMerge` 브랜치는 하네스에 pstack을 넣고 진행 방식을 협력형(기본)과 자율형(개발자 선택)으로 나누는 작업본입니다. 원칙: 작업 절차는 pstack, 안전은 하네스.

## 현재 상태

- 규칙 3종: 비개발자(basic, 협력형), 개발자 협력형(dev, 기본), 개발자 자율형(dev + `autonomous` 분야). 비개발자 자율형은 없습니다(설치가 멈춤).
- pstack: 원본 `cursor/plugins`, 커밋 `398a4386`(v0.15.50) 고정, Claude만, user 범위.
  - 개발자용 선택 옵션: `install.ps1 -Pstack`, 설치 창의 pstack 체크박스.
  - `autonomous`를 고르면 항상 함께 설치됩니다. `-NoPlugins`와 함께면 설치하지 않고 경고만 합니다.
- caveman, ponytail은 그대로 기본 설치입니다.
- 플러그인 고정 확인: 같은 저장소(포크 아님)이고 sha가 같아야 고정으로 봅니다. 태그는 인정하지 않습니다.
- 주석·문서 최소화 규칙(dev·basic·meeting·리마인더 7번 줄): 남길 것은 검증할 수 있는 산출물(테스트, 스크립트, 이미지) > 작업당 md 하나(현재 상태로 다시 씀) > 주석. 보고서는 요청할 때만 파일로. 메모·주석은 코드와 대조한 뒤 따름. 회의록 파일은 만들지 않음.
- Unity 분야: 에디터가 연결되지 않아 씬·프리팹을 못 고치면 코드로 우회하지 않고 에디터 단계를 사용자에게 넘깁니다.
- 바뀐 파일: `install.ps1`, `install-ui.ps1`, `harness/CLAUDE.dev.md`(pstack 절), `harness/blocks/autonomous.md`(새 파일), `harness/blocks/unity.md`, `harness/blocks/meeting.md`, `harness/CLAUDE.basic.md`, `harness/harness-reminder.*.md`, `tests/blocks.test.ps1`(K·L절), `tests/install-ui.test.ps1`(I·J절), README 두 벌, `CHANGELOG.md`(1.9.0 미출시).

## 검증

- 확인함: PowerShell 테스트 7개 모두 `all checks OK`, `guard-hook: 247 cases OK`, `install.ps1 -Rules dev -Add autonomous -WhatIf`에 `pstack v0.15.50` 표시.
- 확인 안 함: 새 문서 규칙이 실제 에이전트 행동을 바꾸는지, 실제 플러그인 설치 경로(테스트는 모두 `-NoPlugins`), `agy plugin import claude`가 pstack을 가져오는지, `claude plugin marketplace list --json`에 `ref`가 안 나와 기존 설치가 모두 "고정 안 됨"으로 안내될 가능성.
- 근거 자료: 벤치마크(kisti-vrgame 과제 2개)와 2차 파일럿(과제 2개) 결과. 표본이 작아 확정 근거는 아닙니다.

## 정할 것

1. `437db9a`(가드 수정)를 1.8.1로 릴리스할지. 지금은 v1.8.0 사용자가 update 알림을 받지 못합니다.
2. 가드 수정 `fix/guard-patch-paths`(9d46186)가 push됐지만 PR은 아직 없습니다(이 PC에 `gh` 없음). main 병합 뒤 1.8.1에 437db9a와 함께 넣을지 정합니다. 이 PC의 설치된 가드는 이 수정 버전입니다(병합 전 재설치하면 옛 가드로 돌아감).
3. 자율형 + `-NoPlugins`를 경고로 둘지, 설치 중단으로 바꿀지.

## Start Here

1. 집 PC 작업과 병합: `git fetch origin`, `git diff PstackMerge <집 브랜치>`로 비교한 뒤 겹치는 부분을 정리합니다. 집 PC 결정(caveman·ponytail 유지, 원본 pstack)은 이미 반영했습니다.
2. `windows-app-guards` 브랜치에도 `HANDOFF.md`가 있습니다. 합칠 때 두 내용을 한 파일로 정리합니다.
3. `PstackMerge`에 main을 병합해 가드 수정을 받습니다(PR 병합 뒤).
4. 실제 설치 확인: 테스트용 PC나 계정에서 `install.ps1 -Rules dev -Add autonomous`를 실행하고 `claude plugin list`에 `pstack@cursor-plugins`가 보이는지 확인합니다.
