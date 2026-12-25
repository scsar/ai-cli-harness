# Defense Inventory

`ai-cli-harness`가 실제로 실행 단계에서 막거나 검증하는 방어선 목록입니다. 문서에만 있고 코드/테스트로 검증되지 않는 항목은 넣지 않습니다.

## 1. PreToolUse 가드 (`harness/guard-hook.js` → `harness/guard/decide.js`)

| 방어 대상 (규칙명) | 위치 | 증명 테스트 | 깨지는 조건 / 한계 |
|---|---|---|---|
| PowerShell 텍스트 쓰기 한글·UTF-16 깨짐 (`ps-write`) | `harness/guard/decide.js`, `shell.js` (`PS_WRITE`) | `harness/guard-hook.test.js`, `tests/guard-matrix.test.js`, `tests/guard-fuzz.js` | PowerShell을 거치지 않는 외부 바이너리나 별도 스크립트 내부 파일 쓰기는 셸 문자열만으로 탐지 불가 |
| `sed -i` CRLF→LF 변환 (`sed-inplace`) | `harness/guard/decide.js`, `shell.js` (`SED_INPLACE`) | `harness/guard-hook.test.js`, `tests/guard-matrix.test.js` | 스크립트 파일 내부의 `sed -i` 호출은 셸 명령 문자열에 드러나지 않으면 미탐지 |
| Office/HWP/PDF 바이너리 직접 텍스트 편집 (`office-binary`, `office` 블록) | `harness/guard/decide.js`, `checks.js` (`OFFICE_BINARY`) | `harness/guard-hook.test.js` | 확장자가 없는 바이너리 파일이나 `office` 블록 미설치 환경에서는 비활성 |
| Unity `.unity`/`.prefab`/`.asset`/`.meta` 직접 수정 (`unity-file`, `unity` 블록) | `harness/guard/decide.js`, `checks.js` (`writesUnity`, `unityTarget`: `Assets` 밖 임시·`_ai`·`_claude`·backup 폴더 사본은 제외) | `harness/guard-hook.test.js`, `tests/blocks.test.ps1` | Python/C# 스크립트 내부에서 직접 경로를 조합해 쓰는 경우 셸 인자만으로는 미탐지 |
| Unity 씬 전환·닫기·씬 간 이동·자동복구 (`unity-scene-change`, `unity` 블록) | `harness/guard/decide.js`, `checks.js` (`unitySceneChange`) | `harness/guard-hook.test.js` | `unityMCP` 외 커스텀 MCP 도구명으로 씬을 조작하는 경우 미탐지. additive 로드, 씬 저장, 활성 씬 변경, 저장 메뉴는 통과 |
| 홈·문서·프로젝트 루트·드라이브 삭제 및 `robocopy /MIR /PURGE` (`root-delete`) | `harness/guard/decide.js`, `checks.js` (`deletesRoot`, `robocopyPurgeTarget`) | `harness/guard-hook.test.js`, `tests/guard-matrix.test.js` | 스크립트 내부 삭제나 런타임 변수로 조합된 경로는 정적 파싱 불가 |
| 위험한 Git 명령: `--force`, `--mirror`, `reset --hard`, `--no-verify`, `--no-gpg-sign`, 미커밋 작업 폐기(`clean -f`, `stash drop/clear`, `branch -D`, `checkout/switch -f`, `worktree remove --force`, 변경 있는 경로의 `restore`/`checkout --`) (`git-risky`) | `harness/guard/decide.js`, `shell.js` (`GIT_RISKY`), `checks.js` (`discardedChanges`) | `harness/guard-hook.test.js`, `tests/guard-matrix.test.js` | 사용자 정의 git alias 내부에 숨겨진 옵션은 확장 전 명령 문자열로 판별 불가 |
| 기본 브랜치 push (`main-push`) | `harness/guard/decide.js`, `checks.js` (`defaultBranchPush`) | `harness/guard-hook.test.js`, `tests/guard-matrix.test.js` | `~/.claude/CLAUDE.local.md`의 `<!-- allow default branch push -->` 줄로 해제(에이전트도 고칠 수 있는 파일이라 요청 없는 추가는 규칙으로만 막음). 전체 경로로 부른 `git.exe`, 변수로 넘긴 브랜치 이름, `git checkout -`·`popd`·`gh pr checkout` 뒤의 인자 없는 push, 스크립트 내부의 push, `gh pr merge`나 웹에서 한 머지는 미탐지. 서버 쪽 강제는 GitHub 브랜치 보호 규칙이 담당 |
| 하네스 훅·규칙·설정 파일 변조 (`harness-self`) | `harness/guard/decide.js`, `shell.js` (`isHarnessFile`, `RUNS_GUARD_SWITCH`) | `harness/guard-hook.test.js`, `tests/guard-matrix.test.js` | CLI가 훅 자체를 우회하거나 Codex에서 훅 미승인 상태면 실행되지 않음 |
| DB 초기화·`DROP TABLE`/`TRUNCATE TABLE` (`db-destructive`, `web` 블록) | `harness/guard/decide.js`, `checks.js` (`dbWipe`) | `harness/guard-hook.test.js` | SQL 파일(`psql -f wipe.sql`) 본문이나 앱 코드 내부 쿼리는 미검사 (`--dry-run`은 허용) |
| 운영 배포·패키지 게시 (`deploy`, `web` 블록) | `harness/guard/decide.js`, `checks.js` (`deploys`) | `harness/guard-hook.test.js` | 목록에 없는 사내 배포 CLI나 `npm run deploy` 래퍼 스크립트 내부 명령은 미탐지 |
| 비밀 파일 읽기: `.env`, `*.pem`, `*.key`, `id_rsa*` 등 (`secret-read`) | `harness/guard/decide.js`, `shell.js` (`isSecret`, `readsSecret`) | `harness/guard-hook.test.js` | 파일명이 일반적(`config.json` 등)이거나 스크립트 내부에서 여는 경우는 미탐지 (`.env.example`, `*.pub`는 허용) |
| 커밋 전 스테이징 시크릿 스캔, push 전 미게시 커밋 스캔 (`secret-commit` + `--scan-staged`) | `harness/guard/decide.js`, `checks.js` (`findGitCommitTargets`, `scanStagedSecrets`, `findGitPushTargets`, `scanPushSecrets`), `guard-hook.js` | `harness/guard-hook.test.js`, `tests/guard-matrix.test.js` | 고신뢰 패턴(개인키·주요 API 키·JWT·URL 자격증명·비밀 파일명)만 탐지. `git add ... && git commit` 복합 명령(커밋 시점에 아직 미스테이징), 스테이징 검사는 git 호출당 10MB·2초를 넘기거나 git 실행이 실패하면 `cannot-decide`로 훅 통과 (`--scan-staged`는 exit 2). push 스캔은 HEAD에서 닿고 원격에 없는 커밋(최대 200개)만 보며, refspec으로 다른 브랜치를 push하면 그 브랜치는 보지 않음. 원격이 없거나 첫 push면 이력 전체(200개까지)를 보므로 옛 예시 키에도 push마다 물음. push 검사는 git 호출당 20MB·3초를 넘기면 `cannot-decide`로 통과 |
| 로컬 파일 외부 업로드 (`external-upload`) | `harness/guard/decide.js`, `checks.js` (`uploadDetails`) | `harness/guard-hook.test.js` | `curl`/`Invoke-WebRequest`/`Invoke-RestMethod` 외 언어별 HTTP 클라이언트 스크립트는 미탐지 |
| 읽을 수 없는 코드 실행 (`opaque-exec`): `eval`·`iex`·`Invoke-Expression` 인자가 변수·명령 출력, 내려받거나 디코드한 스트림을 셸·`iex`로 파이프, `bash <(...)`, `sh -c "$(...)"` | `harness/guard/decide.js`, `shell.js` (`pipelines`, `wrapped`, `hasOpaqueExec`, `scriptParts`) | `harness/guard-hook.test.js`, `tests/guard-fuzz/group2.js` | 글자 그대로의 `eval '...'`·`echo '...' \| sh`·`iex '...'`·`bash <<< '...'`는 중첩 셸처럼 풀어 안의 명령을 기존 훅이 검사(확인 없음). `alias`·함수 정의, 방금 쓴 파일의 `source`, `python -c` exec, `'a'+'b'`처럼 이어 붙인 문자열, heredoc로 셸에 넘기는 코드, `source <(...)`, `python -`·`node -`로 파이프한 코드, PowerShell `[scriptblock]::Create`·`Invoke-Command -ScriptBlock`·`& $변수`는 미탐지. `bash -c '...'` 안 heredoc 본문의 `eval $x`도 확인 요청(본문을 빼면 따옴표 속 `"<<EOF"`로 뒷 명령을 숨길 수 있어서) |
| 데이터 원본 덮어쓰기 (`data-overwrite`, `data` 블록) | `harness/guard/decide.js`, `checks.js` (`outputFiles`, `DATA_OUTPUT`) | `harness/guard-hook.test.js` | 스크립트 내부에서 동적으로 계산된 출력 경로는 미탐지 |
| Office 원본 덮어쓰기 (`office-overwrite`, `office` 블록) | `harness/guard/decide.js`, `checks.js` (`outputFiles`, `OFFICE_OUTPUT`) | `harness/guard-hook.test.js` | 스크립트 내부 동적 출력 경로는 미탐지 |
| 다수 기존 파일 일괄 덮어쓰기 (`bulk-overwrite`) | `harness/guard/decide.js`, `checks.js` (`copyWrites`) | `harness/guard-hook.test.js` | 훅 지연 방지를 위해 복사 대상 하위 폴더 내부 재귀 탐색은 생략 |
| 프로젝트 밖 쓰기 (`outside-project-write`, 기본 off) | `harness/guard/decide.js`, `checks.js` (`guardPaths`, `worktreeOf`) | `harness/guard-hook.test.js` | `config.json`에서 `defaultOff`이므로 사용자가 켜야 동작. git 루트를 못 찾으면 비활성 |
| agy 도구 이름으로 쓰기 경로 찾기 | `harness/guard/shell.js` (`normalize`) | `harness/guard-hook.test.js` | agy 도구는 이름에 write·edit·create·delete·move·rename 등이 있어야 경로 가드를 거칩니다. 이 말이 없는 도구와 이름에 `mcp`가 든 도구(파일 시스템 MCP 서버 포함)는 경로 가드를 건너뜁니다. CLI 업데이트 뒤 `--probe`로 도구 이름을 다시 확인 |

## 2. 규칙 재주입·동기화·점검

| 방어 대상 | 위치 | 증명 테스트 | 깨지는 조건 / 한계 |
|---|---|---|---|
| 매 턴 핵심 규칙 재주입, 압축 직후 규칙+작업 상태 재주입 | `harness/harness-reminder.js`, `harness-reminder.*.md` | `tests/rules-consistency.test.ps1`, `tests/blocks.test.ps1`, `tests/reminder.test.js` | CLI 업데이트로 `hooks.json`/`settings.json`이 덮어써지거나 Codex 훅 신뢰가 풀리면 미실행(`sync-harness.ps1`이 CLI별 마지막 실행 시각 표시). agy는 압축 이벤트가 없어 압축 재주입 없음 |
| 3개 CLI 규칙 동기화 + 훅 등록·Codex 신뢰·미검증 범위(`SKIPPED`/`UNKNOWN`) 점검 | `harness/sync-harness.ps1`, `harness/check-codex-hooks.js`, `app/HarnessApp.cs` | `tests/install-overlay.test.ps1`, `tests/windows-app.test.ps1` | Claude·agy는 훅 등록 문자열만 확인하며 실제 런타임 실행 여부는 각 CLI 대화에서 확인 필요. `codex` 미감지 시 `UNKNOWN` 출력 |
| 훅 오류 시 호스트 중단 방지 + 실패 로그 기록 | `harness/guard-hook.js` (`guard-error`, `--summary`) | `harness/guard-hook.test.js` | 가드 자체 예외 시 호스트를 막지 않고 허용(fail-open)하므로 `guard-log.jsonl`의 `guard-error` 경고를 `점검하기.bat`에서 확인해야 함 |
| 훅 입력 형식 확인 (`--probe`, 개발용) | `harness/guard-hook.js` | 없음 | 훅 입력 원문을 마스킹 없이 `guard-probe/<cli>.jsonl`에 쌓습니다(명령, 파일 내용, 토큰이 들어갈 수 있음, 크기 제한 없음). 확인이 끝나면 훅 설정에서 `--probe`를 빼고 그 폴더를 지울 것 |
| 세션 중도 모델 전환 사후 점검 | `tools/check-model-drift.js` (`--transcript`, `--expect`) | `tests/model-drift.test.js` | 자동 런타임 차단이 아닌 수동 사후 CLI 점검 도구. 턴별 모델 필드가 없는 스트림(`codex exec --json`, `agy`)이나 읽기 불가 파일은 통과시키지 않고 `UNKNOWN`(exit 2) 반환 |
