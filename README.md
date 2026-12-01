# ai-cli-harness

한국어 | [English](README.en.md)

**한국어 Windows 사용자를 위한 AI 코딩 도구 안전 설치 패키지.**
Claude Code, Codex, Antigravity CLI(agy) 세 도구에 **같은 작업 규칙**을 한 번에 설치하고, 꼭 지켜야 하는 규칙은 **실행 전에 실제로 막습니다.** `.bat` 더블클릭 한 번이면 끝납니다.

### 이런 사고를 막습니다

| 실제로 겪는 사고 | 이 패키지가 하는 일 |
|---|---|
| AI가 PowerShell `>`나 `Set-Content`로 파일을 써서 **한글 주석이 깨짐** | 실행 전에 거부하고, 편집 도구로 다시 쓰게 함 |
| Git Bash `sed -i`가 **CRLF를 LF로 바꿔** diff가 파일 전체로 번짐 | 실행 전에 거부 |
| AI가 Unity `.prefab`, `.meta`를 직접 고쳐 **에셋 참조가 깨짐** | 실행 전에 거부 |
| 묻지도 않고 `git push --force`, `reset --hard` | 확인 창을 띄우거나 거부 |
| AI가 `.env`나 SSH 키를 읽어 **비밀번호가 대화에 그대로 노출됨** | 읽기 전에 확인 창을 띄우거나 거부 |
| 묻지도 않고 파일을 바꾸거나 지우거나, 밖으로 보냄 | 계획을 먼저 보여주고 허락을 받음. 지우기 전에는 백업 폴더로 옮기기를 제안 |
| 같은 실수를 몇 번이고 반복, 긴 대화에서 처음 목표를 잊음 | 2~3번 실패하면 멈추고 보고. 대화가 길어지면 중간 점검("회의") |
| Claude에만 규칙을 넣어서 Codex, agy는 제멋대로 | 규칙 원본 하나를 세 도구에 복사하고, 빠진 설정이 있으면 경고 |

### 규칙 종류와 분야를 고르세요

- **비개발자용**: 코드를 모르는 동료나 가족도 안전하게 쓰도록 쉬운 한국어로 설명하고, 단계별로 안내합니다.
- **개발자용**: git, 인코딩, 디버깅 절차, 검증, 리뷰 규칙이 들어 있습니다.
- **분야**(여러 개 선택 가능): 문서(office), 웹(web), 데이터(data), Unity(unity). 그 분야에서 자주 나는 사고를 막는 규칙과 안전 훅을 더합니다.

### 설계 원칙

- **텍스트 규칙은 짧게, 꼭 지켜야 하는 것은 hook으로.** AI는 텍스트 규칙을 "거의 항상" 따르지만, 한글 깨짐처럼 한 번만 어겨도 손해가 큰 것은 실행 단계에서 막습니다.
- **설정은 추가만 합니다.** 기존 설정을 지우지 않고, 바꾸기 전에 원본을 백업합니다. 여러 번 실행해도 안전하고, `-WhatIf`로 미리 볼 수 있습니다.
- 답은 짧게(caveman), 코드는 필요한 만큼만(ponytail) 쓰도록 두 플러그인을 함께 설치합니다.

## 설치 전에 필요한 것

1. **Windows 10 또는 11**
2. **Node.js**: 없으면 설치 프로그램이 물어본 뒤 대신 설치합니다. 관리자 권한 창이 뜨면 "예"를 누릅니다. 자동 설치가 안 되면 https://nodejs.org 에서 'LTS' 버튼을 눌러 직접 설치합니다.
3. **Claude Code**: 없으면 설치 프로그램이 물어본 뒤 대신 설치합니다. Claude 앱만 있어도 플러그인 설치에 필요해서 설치를 제안합니다. 자동 설치가 안 되면 https://claude.com/claude-code 의 Windows 설치 방법을 따릅니다.

Codex, agy는 있으면 함께 설정하고, 없으면 건너뜁니다.

> 회사 PC라면 먼저 확인하세요: 외부 플러그인(caveman, ponytail)을 GitHub에서 받아 설치해도 되는지 회사 정책을 확인합니다. 받지 않으려면 `-NoPlugins` 옵션으로 설치합니다(아래 "고급: 명령줄 옵션").

## 규칙 종류와 분야 고르기

`설치하기.bat`을 더블클릭하면 설치 창이 뜹니다.

1. **규칙 종류**: 비개발자용(`basic`) 또는 개발자용(`dev`)
2. **분야**: 하는 일에 맞는 것을 고릅니다. 안 골라도 됩니다.

   | 분야 | 이런 작업 | 더하는 규칙 | 안전 훅 |
   |---|---|---|---|
   | `office` | 엑셀, 워드, 한글, PDF | 사본에서 작업, 수식·차트 손실 확인, CSV는 BOM 붙은 UTF-8, 결과 다시 열어 확인, 스캔 PDF는 원본 대조 | 문서 파일(`.xlsx`, `.docx`, `.hwp`, `.pdf` 등)을 편집 도구로 직접 쓰기 거부 |
   | `web` | 웹 개발 | 비밀 값을 브라우저용 환경 변수에 넣지 않기, DB 작업 전 대상 DB 확인, 적용된 마이그레이션 수정 금지, 실행 중인 앱 직접 확인 | DB 초기화·`DROP TABLE`, 운영 배포·패키지 배포 전에 확인 |
   | `data` | 데이터 분석, 머신러닝 | 원본은 읽기 전용, 분석 전 데이터 형태 확인, 조인 전후 행 수 확인, 전처리 전에 데이터 분할, 노트북은 새 커널로 처음부터 실행 | 없음 |
   | `unity` | Unity 개발 | 씬·프리팹 직접 편집 금지, unityMCP 사용 규칙 등 | `.unity`, `.prefab`, `.asset`, `.meta` 직접 편집 거부 |

3. **Strict 모드**: Claude 자체 차단 규칙을 한 겹 더 겁니다(아래 "엄격 모드").

모든 조합이 같은 안전 장치(계획 승인, 백업, 안전 훅)를 씁니다. 나중에 바꾸려면 `설치하기.bat`을 다시 실행해 새로 고르면 됩니다. **고르지 않은 분야의 규칙과 안전 훅은 꺼집니다.**

창 없이 바로 설치하려면 `설치하기-개발자.bat`(개발자용) 또는 `설치하기-유니티.bat`(개발자용 + `unity`)을 더블클릭합니다. 창을 열 수 없는 PC에서는 `설치하기.bat`이 비개발자용 콘솔 설치로 넘어갑니다.

## 설치 방법

1. 압축을 푼 폴더에서 **`설치하기.bat`을 더블클릭**하고, 창에서 고른 뒤 [설치]를 누릅니다.
2. 파란 창에 바뀔 내용이 나옵니다. 읽어 보고 `Y`를 입력한 뒤 Enter를 누릅니다.
3. 마지막에 나오는 "이제 할 일"을 순서대로 합니다.
   1. 열려 있는 Claude(또는 Codex, agy) 창을 모두 닫고 다시 엽니다.
   2. 로그인하지 않았다면 로그인합니다.
   3. Codex를 쓴다면 `codex`를 한 번 실행하고, 새 훅을 믿을지 물으면 승인합니다.
   4. Claude에게 "HARNESS REMINDER로 시작하는 글이 보여?"라고 물어봅니다. 보인다고 하면 성공입니다.

"Windows의 PC 보호" 창이 뜨면 `추가 정보` → `실행`을 누릅니다.

여러 번 실행해도 안전합니다. 이미 들어간 설정은 그대로 두고, 빠진 것만 다시 넣습니다.
바꾸기 전 원본은 매번 `사용자 폴더\.claude\backups\harness-install-<날짜시간>\`에 보관합니다.

### 되돌리고 싶을 때

`되돌리기.bat`을 더블클릭합니다. 백업 목록에서 번호를 고르면(Enter = 가장 최근) 그 백업의 파일을 원래 위치로 다시 복사합니다.

- 덮어쓰기 전에 지금 상태를 `사용자 폴더\.claude\backups\harness-restore-<날짜시간>\`에 따로 보관합니다. 백업은 지우지 않습니다.
- 설치 뒤에 그 파일들을 직접 고쳤거나 다른 프로그램이 바꿨다면, 그 변경도 함께 사라집니다. (위 보관 폴더에는 남습니다.)
- 설치 때 새로 생긴 파일과 플러그인(caveman, ponytail)은 지우지 않습니다.
- Codex를 쓴다면 되돌린 뒤 `codex`를 한 번 실행해 훅을 다시 승인합니다.

### 하네스를 지우고 싶을 때

`제거하기.bat`을 더블클릭합니다. 되돌리기와 달리 설치 뒤에 바뀐 다른 설정은 그대로 두고, 하네스가 넣은 것만 뺍니다. 먼저 뺄 목록을 보여주고 `Y`를 물어봅니다.

- 빼는 것: 알림 훅과 안전 훅(다른 훅은 그대로), `사용자 폴더\.claude`의 하네스 파일, 하네스가 만든 `CLAUDE.md`·`AGENTS.md`·`GEMINI.md`.
- `CLAUDE.local.md`(내 규칙)가 있으면 `CLAUDE.md`·`AGENTS.md`·`GEMINI.md`에 내 규칙만 남깁니다. 없으면 이 파일들을 백업 폴더로 옮깁니다. 하네스가 만들지 않은 `CLAUDE.md`는 건드리지 않습니다.
- 지우지 않고 `사용자 폴더\.claude\backups\harness-uninstall-<날짜시간>\`로 옮깁니다. 바꾸기 전 설정 파일도 여기에 보관합니다.
- 플러그인(caveman, ponytail)과 agy 기본값은 그대로 둡니다. 플러그인을 지우는 명령은 마지막 화면에 나옵니다.

## 규칙을 고치고 싶을 때

Claude에게 말로 부탁하는 것이 가장 쉽습니다. 예: "작업 규칙에 '엑셀 파일은 항상 사본에서 작업한다'를 추가해줘."

직접 고친다면:
1. 내 규칙은 `사용자 폴더\.claude\CLAUDE.local.md`에 씁니다. 파일이 없으면 메모장으로 새로 만듭니다. (규칙은 AI가 잘 따르도록 영어로 쓰는 것을 권합니다.)
2. 패키지 폴더의 `점검하기.bat`을 더블클릭하거나, PowerShell에서 아래를 실행합니다. 하네스 규칙 뒤에 내 규칙을 붙여 `CLAUDE.md`를 다시 만들고, Codex, agy에도 복사합니다. 훅이 빠졌으면 `WARN` 줄로 알려줍니다. 새 버전이 나왔으면 `update:` 줄로 알려줍니다(GitHub에 최신 버전 번호만 물어보며, 개인정보는 보내지 않습니다. 인터넷이 안 되면 건너뜁니다).
   ```powershell
   powershell -File $HOME\.claude\sync-harness.ps1
   ```

`CLAUDE.local.md`는 설치나 업데이트가 건드리지 않습니다. 반대로 아래 파일은 다음 설치·점검 때 다시 만들어지므로 직접 고치지 않습니다.
- `CLAUDE.md`: 직접 고친 흔적이 있으면 덮어쓰지 않고 `WARN`으로 알려줍니다. 고친 줄을 `CLAUDE.local.md`로 옮긴 뒤 `sync-harness.ps1 -Rebuild`를 실행하세요.
- `CLAUDE.base.md`(하네스 규칙 원본), `AGENTS.md`, `GEMINI.md`(복사본), `harness-reminder.md`(매번 다시 알려주는 핵심 규칙).

`CLAUDE.md` 첫 줄의 `<!-- ai-cli-harness v1.3.0 rules=dev blocks=web,data ... -->`는 설치된 버전(패키지의 `VERSION` 파일), 규칙 종류, 분야입니다. 점검할 때도 `rules: ai-cli-harness v1.3.0 (dev + web,data)`로 보여줍니다. 바뀐 내용은 `CHANGELOG.md`에 있습니다.

## 참고

- **플러그인 버전 고정:** caveman, ponytail은 검토한 릴리스의 커밋(해시)으로 고정해 설치합니다. 태그는 나중에 다른 커밋으로 옮겨질 수 있지만 커밋 해시는 바뀌지 않습니다. 버전은 설치 전 안내 화면에 나옵니다. 플러그인 저장소에 새 코드가 올라와도 자동으로 따라가지 않습니다.
  - 이 하네스 이전 버전으로 이미 설치했다면, 기존 플러그인은 고정 없이 그대로 두고 설치 중에 `참고:` 줄로 알려줍니다. 고정하려면 아래를 실행한 뒤 설치를 다시 실행합니다(플러그인 설정값은 다시 정해야 할 수 있습니다).
    ```powershell
    claude plugin marketplace remove caveman; claude plugin marketplace remove ponytail   # Claude
    codex plugin marketplace remove ponytail                                              # Codex
    ```
- ponytail은 매 턴 사용량을 내 PC의 파일(`~/.config/ponytail/band/`)에 기록합니다. 원치 않으면 Claude Code에서 `/plugin configure ponytail@ponytail` → `ledger`를 끕니다.
- agy는 실행한 폴더 밖의 파일을 읽을 때 따로 묻습니다. 작업할 폴더 안에서 실행하세요.
- Orca 같은 도구가 설정 파일을 다시 쓰면 알림 훅이 빠질 수 있습니다. `설치하기.bat`를 다시 실행하면 빠진 것만 다시 넣습니다.

## 고급: 명령줄 옵션

PowerShell에서 `install.ps1`을 직접 실행할 때 쓸 수 있습니다.

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -WhatIf       # 바뀔 내용만 보기
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes          # Y/N 질문 없이 설치
powershell -ExecutionPolicy Bypass -File .\install.ps1 -AgyDefaults  # agy가 덜 묻도록 기본값 설정
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev    # 규칙 종류: basic(기본) | dev | unity(= dev -Add unity)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev -Add web,data   # 분야: office, web, data, unity (쉼표로 여러 개)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -NoPlugins    # caveman, ponytail을 받지 않고 규칙과 훅만 설치
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Strict       # 엄격 모드: Claude 자체 차단 규칙 추가 (아래 "엄격 모드")
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -WhatIf       # 되돌리기: 바뀔 내용만 보기 (-Yes: 질문 없이 가장 최근 백업으로)
```

### 안전 훅(guard-hook)이 막는 것

| 막는 것 | 이유 | Claude | Codex, agy |
|---|---|---|---|
| PowerShell로 코드·텍스트 파일 쓰기 (`Set-Content`, `Out-File`, `>`). `.gitignore` 같은 점 파일, `Dockerfile` 같은 확장자 없는 파일, Git Bash 등에서 `powershell -Command ...`로 부른 경우 포함 | 한글이 깨짐 | 거부 | 거부 |
| `sed -i` (Git Bash, PowerShell 모두) | 줄바꿈(CRLF)이 바뀜 | 거부 | 거부 |
| `.unity`, `.prefab`, `.asset`, `.meta` 직접 편집. 편집 도구, `cp`/`mv`/`Copy-Item`/`Move-Item`/`tee`/`>`로 쓰기·옮기기 포함 (읽기는 허용). **`unity` 분야만** | Unity 파일 손상 | 거부 | 거부 |
| 편집 도구로 문서 파일(`.xlsx`, `.xlsm`, `.xls`, `.docx`, `.doc`, `.pptx`, `.ppt`, `.hwp`, `.hwpx`, `.pdf`) 쓰기. **`office` 분야만** | 문서 파일이 깨짐. 라이브러리나 앱으로 저장해야 함 | 거부 | 거부 |
| DB 초기화·삭제: `prisma migrate reset`, `db push --force-reset`, `supabase db reset`, `manage.py flush`, `rails db:drop`, `alembic downgrade base`, `dropdb`, DB 프로그램(`psql`, `mysql`, `sqlite3` 등)으로 실행하는 `DROP TABLE`·`TRUNCATE TABLE`. **`web` 분야만** | 데이터가 사라짐 | 확인 창 | 거부 |
| 운영 배포·공개: `vercel --prod`, `netlify deploy --prod`, `wrangler deploy`, `fly deploy`, `firebase deploy`, `npm publish`, `terraform apply`·`destroy`, `cdk deploy` 등 (`--dry-run`은 허용). **`web` 분야만** | 되돌리기 어렵고 밖으로 나감 | 확인 창 | 거부 |
| `git push --force` (`+브랜치` 형태 포함), `reset --hard`, `--no-verify`, `--no-gpg-sign` | 되돌리기 어려움 | 확인 창 | 거부 |
| 비밀 파일 읽기 (`.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa*`, `id_ed25519*`, `credentials*.json`, `.npmrc`, `.pypirc`) | 키·비밀번호가 대화에 노출됨 | 확인 창 | 거부 |

**Claude 자동 모드에서는 "확인 창"이 "거부"가 됩니다.** 자동 모드(`auto`), 묻지 않는 모드(`dontAsk`, `bypassPermissions`)에서는 확인 창이 사용자에게 뜨지 않고 자동으로 넘어가기 때문입니다. 이때는 거부하고 "필요하면 직접 실행하세요"라고 안내합니다. 기본 모드와 편집 자동 승인 모드(`acceptEdits`)에서는 확인 창이 뜹니다.

비밀 파일 예외: `.env.example`, `.env.sample`, `.env.template`, `*.pub`는 막지 않습니다. 파일 읽기 도구와 `cat`, `type`, `Get-Content`(`gc`), `more`, `less`, `head`, `tail`, `grep`, `rg`, `findstr`, `Select-String`, `awk`, `sort`, `sed` 명령, `< .env` 입력 연결을 검사합니다.

막히면 AI 화면에 이렇게 나오고, AI는 이 안내대로 안전한 방법으로 다시 시도합니다.

```text
PreToolUse:PowerShell hook error: Harness: never write code/text files through PowerShell (Set-Content/Out-File/>) - it corrupts Korean text. Use the Edit/Write tools.
```

따옴표 속 문장(커밋 메시지, 검색어, 다른 AI에게 주는 지시)과 `#` 뒤 주석은 명령으로 보지 않습니다. 단 `bash -c "..."`, `powershell -Command "..."`처럼 셸에 넘기는 따옴표 속 명령은 검사합니다.

> **안전 훅은 안전벨트이지 샌드박스가 아닙니다.** 명령 글자를 보고 흔한 사고를 막을 뿐, 모든 우회를 막지는 못합니다. 예를 들어 다음은 막지 못합니다.
> - `node -e`, `python -c`처럼 프로그램 안에서 직접 파일을 쓰거나 읽는 것
> - 경로를 변수에 담아 쓰는 것 (`$f='a.cs'; Set-Content $f x`)
> - Unity 파일이 든 폴더를 통째로 복사·이동하는 것 (`cp -r Assets/Scenes ...`)
>
> 중요한 작업은 계획 승인과 백업 규칙이 함께 지킵니다.

#### 엄격 모드 (`-Strict`)

안전 훅 위에 **Claude 자체 차단 규칙**(`settings.json`의 `permissions.deny`)을 한 겹 더 겁니다. Claude가 직접 지키는 규칙이라 파일 읽기 도구뿐 아니라 Bash의 `cat`, `head`, `tail`, `sed`, `tee`와 `>` 대상에도 적용됩니다.

- 막는 것: 비밀 파일 읽기(`.env`, `.env.*`, `*.pem`, `*.key`, `~/.ssh`, `credentials*.json`, `.npmrc`, `.pypirc`), Unity 파일 쓰기(`.unity`, `.prefab`, `.asset`, `.meta`), `git push --force`, `git push -f`, `git reset --hard`, `git commit --no-verify`.
- 기본 모드와 다른 점: **승인해도 실행되지 않습니다.** 안전 훅도 확인 창 대신 거부합니다. force push가 꼭 필요하면 직접 터미널에서 실행합니다. 차단 규칙에는 예외를 둘 수 없어 `.env.example`도 읽지 못하고, Claude가 편집 도구로 `.env`를 만들거나 고치는 것도 막힙니다.
- Claude 차단 규칙은 경로에 변수가 들어가거나(`cat "$HOME/.env"`) 중간에 옵션이 끼면(`git -C repo push --force`) 알아보지 못합니다. 이런 경우는 안전 훅이 잡아 거부합니다.
- agy는 샌드박스 기본값(`-AgyDefaults`)을 함께 켭니다. Codex는 설정을 바꾸지 않고, 샌드박스나 승인을 끈 설정이면 `점검하기.bat`이 알려줍니다.
- Windows에서는 Claude의 OS 샌드박스가 동작하지 않습니다(WSL2에서만). 그래서 `node -e`처럼 프로그램이 직접 여는 파일은 엄격 모드로도 막지 못합니다.
- 넣은 규칙은 `사용자 폴더\.claude\harness-strict.json`에 기록해 두고, `제거하기.bat`이 그 규칙만 뺍니다. 원래 있던 내 규칙은 그대로입니다.

막거나 확인을 요청한 호출은 `사용자 폴더\.claude\guard-log.jsonl`에 한 줄씩 남습니다(시간, 프로그램, 도구, 규칙, 결정, 대상 경로나 명령 앞 200자). 파일 내용은 기록하지 않습니다. 명령에 보이는 키·토큰 값(`API_KEY=...`, `Bearer ...`, `sk-`·`ghp_` 등)은 `***`로 가립니다. 완벽하지 않으니 이슈에 올리기 전에 한 번 확인하세요. `점검하기.bat`은 최근 7일 동안 어떤 규칙이 몇 번 막았는지 요약해 보여줍니다. 정상 작업이 자꾸 막히면 GitHub 이슈로 알려 주세요. 1MB를 넘으면 `guard-log.1.jsonl`로 옮기고 새로 시작합니다(이전 것 하나만 보관).

막힌 이유는 AI에게 그대로 전달되므로, AI가 안전한 방법(편집 도구 등)으로 다시 시도합니다. Codex는 훅이 바뀌면 `codex`를 한 번 실행해 다시 승인해야 합니다. 승인하지 않으면 Codex가 훅을 조용히 건너뛰므로, 점검(`점검하기.bat`)이 `WARN codex hook not trusted`로 알려줍니다.

`-AgyDefaults`가 넣는 값 (`~/.gemini/antigravity-cli/settings.json`). 이미 값이 있으면 덮어쓰지 않습니다.

| 설정 | 값 | 효과 |
|---|---|---|
| `toolPermission` | `proceed-in-sandbox` | 명령은 터미널 샌드박스 안에서 묻지 않고 실행 |
| `enableTerminalSandbox` | `true` | 위 동작에 필요 |
| `agentMode` | `accept-edits` | 작업 폴더 안 파일 수정은 자동 승인 |
| `artifactReviewPolicy` | `always-proceed` | agy 자체 계획서 검토 생략. 계획 승인은 하네스가 대화창에서 받음 |
| `notifications` | `true` | 승인이 필요하거나 작업이 끝나면 알림 |

## 들어 있는 파일

| 파일 | 설치 위치 | 역할 |
|---|---|---|
| `설치하기.bat`, `install-ui.ps1` | (설치 안 함) | 더블클릭하면 설치 창을 띄움 (규칙 종류, 분야, 엄격 모드 선택) |
| `설치하기-개발자.bat`, `설치하기-유니티.bat` | (설치 안 함) | 창 없이 바로 설치 (개발자용 / 개발자용 + `unity`) |
| `점검하기.bat` | (설치 안 함) | 더블클릭으로 훅 점검 + 규칙 복사 (`sync-harness.ps1` 실행) |
| `install.ps1` | (설치 안 함) | 실제 설치 스크립트 |
| `되돌리기.bat`, `restore.ps1` | (설치 안 함) | 설치 백업으로 되돌리기 (더블클릭용 / 실제 스크립트) |
| `제거하기.bat`, `uninstall.ps1` | (설치 안 함) | 하네스만 빼기 (더블클릭용 / 실제 스크립트) |
| `VERSION`, `CHANGELOG.md` | (설치 안 함) | 패키지 버전 (`CLAUDE.md` 첫 줄에 기록됨) / 버전별 바뀐 내용 |
| `README.en.md`, `CONTRIBUTING.md`, `SECURITY.md` | (설치 안 함) | 영어 안내 / 기여 방법과 테스트 / 보안 문제 신고 방법 |
| `harness/CLAUDE.basic.md` | `~/.claude/CLAUDE.base.md` | 비개발자용 작업 규칙 |
| `harness/CLAUDE.dev.md` | `~/.claude/CLAUDE.base.md` | 개발자용 작업 규칙 |
| `harness/blocks/*.md` | (규칙에 합쳐짐) | 분야 규칙 (`office`, `web`, `data`, `unity`). 고른 분야만 `<!-- BLOCKS -->` 줄 자리에 들어감 |
| (설치 때 생성) | `~/.claude/harness-blocks.json` | 고른 분야 목록. 안전 훅이 읽어 분야별 규칙을 켬 |
| `harness/harness-reminder.basic.md`, `harness-reminder.dev.md` | `~/.claude/harness-reminder.md` | 매 턴 다시 알려주는 핵심 규칙 9줄 (dev와 unity는 같은 파일) |
| `harness/guard-hook.js` | `~/.claude/` | 안전 훅. 위험한 명령을 실행 전에 막음 |
| `harness/guard-hook.test.js` | `~/.claude/` | 안전 훅 자체 점검 (`node guard-hook.test.js`) |
| `harness/check-codex-hooks.js` | `~/.claude/` | Codex가 우리 훅을 승인(신뢰)했는지 Codex에 물어 확인. 승인 전이면 점검 때 `WARN` |
| `harness/harness-reminder.js` | `~/.claude/` | 위 규칙을 각 프로그램 형식으로 넣어주는 스크립트 |
| `harness/sync-harness.ps1` | `~/.claude/` | `CLAUDE.base.md` + `CLAUDE.local.md`로 `CLAUDE.md`를 만들어 Codex, agy로 복사하고, 훅이 빠졌는지 점검 |
| `tools/merge-config.js` | (설치 안 함) | 설정 파일에 항목을 **추가만** 하는 도구. 기존 설정은 지우지 않음 |
