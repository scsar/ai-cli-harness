# ai-cli-harness

한국어 | [English](README.en.md)

**한국어 Windows 사용자를 위한 AI 코딩 도구 안전 설치 패키지입니다.**
Claude Code, Codex, Antigravity CLI(agy) 세 도구에 **같은 작업 규칙**을 한 번에 설치하고, 꼭 지켜야 하는 규칙은 AI가 명령을 **실행하기 전에 실제로 막아 줍니다.** 설치는 받은 zip을 풀고 `AI-CLI-Harness.exe`나 `설치하기.bat`을 더블클릭하는 것으로 끝납니다.

### 이런 사고를 막아 줍니다

| 자주 겪는 사고 | 이 패키지가 하는 일 |
|---|---|
| AI가 PowerShell `>`나 `Set-Content`로 파일을 써서 **한글 주석이 깨지는** 경우 | 실행 전에 막고, 편집 도구로 다시 쓰도록 안내합니다 |
| Git Bash `sed -i`가 **CRLF를 LF로 바꿔서** diff가 파일 전체로 번지는 경우 | 실행 전에 막습니다 |
| AI가 Unity `.prefab`, `.meta`를 직접 고쳐 **에셋 참조가 깨지는** 경우 | `unity` 분야를 설치하면 실행 전에 막습니다 |
| 묻지도 않고 `main`에 push하거나 `git push --force`, `reset --hard`를 실행하는 경우 | 확인 창을 띄우거나 막습니다 |
| AI가 `.env`나 SSH 키를 읽어서 **비밀번호가 대화에 그대로 드러나는** 경우 | 읽기 전에 확인 창을 띄우거나 막습니다 |
| AI가 훅 설정이나 규칙 파일을 고쳐 **안전 훅을 스스로 꺼 버리는** 경우 | 확인 창을 띄우거나 막습니다 |

비개발자용·개발자용 중 하나를 고르고, 분야(office, writing, web, data, unity, autonomous, meeting)를 더하면 해당 분야의 작업 규칙과 관련 안전 훅이 적용됩니다.

### 설계 원칙

- **글로 된 규칙은 짧게, 꼭 지켜야 하는 것은 hook으로.** AI는 글로 된 규칙을 "거의 항상" 따르지만, 한글 깨짐처럼 한 번만 어겨도 손해가 큰 것은 실행 단계에서 막습니다.
- **설정은 더하기만 합니다.** 사용자의 기존 설정은 지우지 않고(하네스가 넣은 항목만 추가하거나 고칩니다), 바꾸기 전에는 원본을 백업해 둡니다. 여러 번 실행해도 안전하며, `-WhatIf`로 바뀔 내용을 미리 볼 수 있습니다.

## 설치 전에 필요한 것

1. **Windows 10 또는 11**
2. **Node.js**: 없으면 설치 프로그램이 먼저 물어본 뒤 대신 설치해 드립니다. 관리자 권한 창이 뜨면 "예"를 누르시면 됩니다. 자동 설치가 되지 않으면 https://nodejs.org 에서 'LTS' 버튼을 눌러 직접 설치해 주세요.
3. **Claude Code, Codex, agy 중 하나 이상**: 셋 중 하나만 있어도 설치됩니다. 하나도 없으면 Claude Code를 대신 설치할지 물어봅니다. Claude 앱만 쓰고 계셔도 플러그인 설치에 Claude Code가 필요하기 때문에 설치를 권해 드립니다. 자동 설치가 되지 않으면 https://claude.com/claude-code 의 Windows 설치 방법을 따라 주세요.

설치되어 있는 도구만 설정하고, 없는 도구는 건너뜁니다.

> 회사 PC라면 먼저 확인해 주세요. 외부 플러그인(caveman, ponytail)을 GitHub에서 받아 설치해도 되는지 회사 정책을 확인하시고, 받지 않으려면 `-NoPlugins` 옵션으로 설치하시면 됩니다(아래 "고급: 명령줄 옵션" 참고).

## 규칙 종류와 분야 고르기

`설치하기.bat`을 더블클릭하면 설치 창이 뜹니다. 창에서 고르는 항목은 여섯 가지입니다.

1. **규칙 종류**: 비개발자용(`basic`)과 개발자용(`dev`) 중 하나를 고릅니다.
2. **분야**: 하는 일에 맞는 분야를 고릅니다. 하나도 고르지 않아도 괜찮습니다.

   | 분야 | 이런 작업에 | 더해지는 규칙 | 안전 훅 |
   |---|---|---|---|
   | `office` | 엑셀, 워드, 한글, PDF | 원본은 두고 사본에서 작업하고, 수식이나 차트가 사라지지 않는지 먼저 확인합니다. CSV는 엑셀에서 깨지지 않도록 BOM이 붙은 UTF-8로 저장합니다. 작업이 끝나면 결과 파일을 다시 열어 확인하고, 스캔한 PDF는 원본 이미지와 대조합니다 | 편집 도구로 문서 파일(`.xlsx`, `.docx`, `.hwp`, `.pdf` 등)을 직접 쓰려고 하면 막습니다. 기존 엑셀·워드·PDF에 변환 결과를 덮어쓰기 전에 확인합니다(`office-overwrite`) |
   | `writing` | 문서 작성·번역 | 독자와 목적에 맞춰 작성합니다. 편집할 때 글쓴이의 어조와 의도를 유지하고, 번역할 때 용어를 통일하며 이름·숫자·단위·링크를 원문과 대조합니다 | 없음 |
   | `web` | 웹 개발 | 비밀 값을 브라우저에 노출되는 환경 변수에 넣지 않습니다. DB 작업 전에는 어느 DB에 연결되어 있는지 먼저 확인하고, 이미 적용된 마이그레이션은 고치지 않습니다. 수정한 뒤에는 실행 중인 앱에서 직접 확인합니다 | DB 초기화나 `DROP TABLE`, 운영 배포나 패키지 배포 전에 확인을 받습니다 |
   | `data` | 데이터 분석, 머신러닝 | 원본 데이터는 읽기만 하고, 분석 전에 데이터 형태부터 확인합니다. 데이터를 합치기 전후로 행 수를 비교하고, 전처리 전에 학습용과 검증용 데이터를 나눕니다. 노트북은 새 커널에서 처음부터 다시 실행해 봅니다 | 기존 CSV·TSV·Parquet에 결과를 덮어쓰기 전에 확인합니다(`data-overwrite`) |
   | `unity` | Unity 개발 | 씬과 프리팹은 직접 고치지 않고, unityMCP를 쓰는 방법 등을 따릅니다 | `.unity`, `.prefab`, `.asset`, `.meta`를 직접 고치려고 하면 막습니다 |
   | `autonomous` | 자율형 진행 (개발자용만) | 되돌릴 수 있는 로컬 작업은 먼저 하고 결과를 보여줍니다. 지우기, 배포, 외부 전송, 훅·권한 변경은 그대로 먼저 묻습니다. 계획 승인 규칙 대신 들어갑니다. 검토 지적은 확인해서 바로 고치고, 막힌 일은 기록한 뒤 다음 일로 넘어가며, 질문은 마지막 보고에 모읍니다. 커밋과 push는 작업 브랜치에만 하고 `main` push·PR·머지는 먼저 묻습니다. 안전 훅이 막으면 다른 방법으로 우회하지 않고 '막힘'으로 기록합니다. 고르면 `meeting`은 자동으로 켜지지 않고, pstack 플러그인이 함께 설치됩니다(Claude만) | 없음 (안전 훅은 그대로) |
   | `meeting` | 긴 작업 (개발자용을 고르면 자동으로 체크) | 대화가 길어지거나 방향이 바뀔 때 멈추고 목표, 한 일, 남은 결정을 짧게 정리해 묻습니다("회의") | 없음 |

3. **Strict 모드**: Claude 자체 차단 규칙을 한 겹 더 겁니다(아래 "엄격 모드" 참고).
4. **플러그인 없이 설치**: caveman, ponytail을 GitHub에서 받지 않습니다. Antigravity CLI에는 어느 경우든 플러그인을 넣지 않고 규칙과 훅만 적용합니다. 외부 프로그램 설치가 막힌 회사 PC에서 고르시면 됩니다.
5. **pstack 플러그인** (개발자용만): 작업 절차 스킬 모음을 Claude에 설치합니다. `autonomous`를 고르면 항상 함께 설치됩니다.
6. **바로가기**: 시작 메뉴·바탕화면에 앱 바로가기를 만들지 고릅니다. 처음 설치는 시작 메뉴만 체크되어 있습니다.

어떤 조합을 고르든 백업, 안전 훅, 지우기·배포·외부 전송 전 확인 같은 기본 안전 장치는 똑같이 적용됩니다(계획 승인은 `autonomous`에서만 빠집니다). 설정을 바꾸고 싶다면 `설치하기.bat`을 다시 실행해 새로 고르면 됩니다. 창은 지난번에 고른 상태로 열리며, **창에서 체크를 푼 항목은 다시 설치할 때 꺼집니다.** 창 없이(옵션 없는 `install.ps1`) 다시 설치하면 지정하지 않은 선택(규칙 종류, 분야, Strict, pstack, 플러그인 없이 설치, 고른 플러그인)은 지난번 그대로 유지하고, 설치 첫 줄에 무엇을 유지했는지 알려줍니다. 처음 설치하는 개발자용에는 `meeting`이 함께 켜집니다(`autonomous`를 고른 경우는 제외).

창 없이 바로 설치하고 싶다면 PowerShell에서 `.\install.ps1 -Rules dev`(개발자용)나 `.\install.ps1 -Rules dev -Add unity`(개발자용 + `unity`)를 실행하면 됩니다. 창을 열 수 없는 PC에서는 `설치하기.bat`이 자동으로 콘솔 설치로 넘어갑니다(처음 설치는 비개발자용, 다시 설치는 지난 선택 유지).

## 설치 방법

1. [GitHub Releases](https://github.com/scsar/ai-cli-harness/releases/latest)에서 `ai-cli-harness-<버전>.zip`을 받습니다.
2. zip을 마우스 오른쪽 버튼으로 눌러 **압축 풀기**를 합니다. zip 안에서 바로 실행하면 다른 파일을 찾지 못합니다.
3. 압축을 푼 폴더에서 아래 두 방법 중 하나로 설치합니다. 앱(`AI-CLI-Harness.exe`)이 막히는 PC에서는 배치 파일을 쓰세요.

### Windows 앱으로 설치·관리하기

`AI-CLI-Harness.exe`를 실행하면 설치, 점검, 안전장치 설정, 복구·제거를 한 창에서 할 수 있습니다. 설치와 복구·제거는 미리보기에서 바뀔 내용을 보고 적용합니다. 실행 결과와 경고는 같은 창 아래에 표시됩니다. 앱을 열 때 GitHub에 새 릴리스가 있으면 창 위쪽에 안내와 [업데이트] 버튼이 나타납니다(인터넷이 안 되면 아무 안내도 없습니다).

`AI-CLI-Harness.exe`는 릴리스 zip 안(`install.ps1` 옆)에 있습니다. 스크립트를 담지 않고 같은 폴더의 `.ps1`을 앱 안에서 실행하므로, 압축을 푼 폴더에서 실행하세요. 서명하지 않은 EXE라 Windows SmartScreen이나 스마트 앱 컨트롤이 실행을 막거나 경고할 수 있습니다. 그런 PC에서는 zip의 배치 파일로 설치하세요.

- Node.js와 지원 AI 도구의 감지 상태를 먼저 볼 수 있습니다. Node.js는 안전 훅과 설정 병합에 필요합니다. 빠진 프로그램은 직접 설치하거나 앱에서 자동 설치를 선택할 수 있습니다.
- `caveman`(짧은 답변)과 `ponytail`(필요한 만큼만 코드 변경)은 Claude Code와 Codex에서 각각 골라 설치합니다. 처음에는 둘 다 켜져 있고, 다시 열면 지난번 선택으로 열립니다. Antigravity CLI에는 공통 규칙과 훅을 설치합니다.
- 기존 `CLAUDE.md`의 개인 규칙을 계속 적용하는 옵션은 기본으로 켜져 있습니다.
- 점검은 개인 규칙을 각 CLI에 동기화하고 등록 상태를 확인합니다. 앱의 점검은 로컬에서 실행됩니다.
- 소스에서 EXE를 빌드하려면 Windows PowerShell 5.1에서 `powershell -NoProfile -ExecutionPolicy Bypass -File .\app\build.ps1 -OutputDir <출력 폴더>`를 실행하세요. 빌드는 Windows의 .NET Framework 컴파일러를 사용합니다. 개발 중에는 소스 폴더 아래 폴더에 빌드해도 상위 폴더에서 찾습니다.

### 배치 파일로 설치하기

1. 압축을 푼 폴더에서 **`설치하기.bat`을 더블클릭**하고, 창에서 원하는 항목을 고른 뒤 [설치]를 누릅니다.
2. 파란 창에 바뀔 내용이 나옵니다. 읽어 보신 뒤 `Y`를 입력하고 Enter를 누르면 설치가 진행됩니다.
3. 마지막에 나오는 "이제 할 일"을 순서대로 따라 해 주세요.
   1. 열려 있는 Claude(또는 Codex, agy) 창을 모두 닫고 다시 엽니다.
   2. 아직 로그인하지 않았다면 로그인합니다.
   3. Codex를 쓰신다면 `codex`를 한 번 실행하고, 새 훅을 믿을지 물으면 승인합니다.
   4. Claude에게 "HARNESS REMINDER로 시작하는 글이 보여?"라고 물어봅니다. 보인다고 답하면 설치가 잘 된 것입니다.

"Windows의 PC 보호" 창이 뜨면 `추가 정보` → `실행`을 누르시면 됩니다.

여러 번 실행해도 안전합니다. 이미 들어간 설정은 그대로 두고, 빠진 것만 다시 넣습니다.
바꾸기 전의 원본은 매번 `사용자 폴더\.claude\backups\harness-install-<날짜시간>\`에 보관됩니다.

### 되돌리고 싶을 때

`되돌리기.bat`을 더블클릭하면 백업 목록이 나옵니다. 번호를 고르면(Enter를 누르면 가장 최근 백업) 그 백업의 파일을 원래 위치로 다시 복사합니다.

- 덮어쓰기 전에 지금 상태를 `사용자 폴더\.claude\backups\harness-restore-<날짜시간>\`에 따로 보관하며, 기존 백업은 지우지 않습니다.
- 설치한 뒤에 그 파일들을 직접 고쳤거나 다른 프로그램이 바꿨다면, 그 변경도 함께 되돌려집니다. (위 보관 폴더에는 남아 있습니다.)
- 설치하면서 새로 생긴 하네스 파일(훅, 엄격 모드 설정 등)은 지우지 않고 위 보관 폴더로 옮깁니다. 설치가 실제로 만든 파일만 옮기고, 설치 뒤에 다른 프로그램이나 사용자가 만든 파일은 건드리지 않습니다. 고른 백업에 원래 있던 설정(다른 훅 포함)은 그대로 되살아납니다. (1.6.0 이전에 만든 백업은 이 목록을 믿을 수 없어서 새로 생긴 파일도 그대로 남겨 둡니다.)
- 플러그인(caveman, ponytail, pstack)은 그대로 둡니다.
- Codex를 쓰신다면 되돌린 뒤 `codex`를 한 번 실행해 훅을 다시 승인해 주세요.

### 하네스를 지우고 싶을 때

`제거하기.bat`을 더블클릭합니다. 되돌리기와 달리, 설치한 뒤에 바뀐 다른 설정은 그대로 두고 하네스가 넣은 것만 뺍니다. 뺄 목록을 먼저 보여드리고 `Y`를 입력하면 진행합니다.

- 빼는 것: 알림 훅과 안전 훅(다른 훅은 그대로 둡니다), `사용자 폴더\.claude`에 있는 하네스 파일, 하네스가 만든 `CLAUDE.md`·`AGENTS.md`·`GEMINI.md`, 시작 메뉴·바탕화면의 하네스 앱 바로가기.
- `CLAUDE.local.md`(내 규칙)가 있으면 `CLAUDE.md`·`AGENTS.md`·`GEMINI.md`에 내 규칙만 남깁니다. 없으면 이 파일들을 백업 폴더로 옮깁니다. 하네스가 만들지 않은 `CLAUDE.md`는 건드리지 않습니다.
- 파일은 지우는 대신 `사용자 폴더\.claude\backups\harness-uninstall-<날짜시간>\`로 옮기며, 바꾸기 전의 설정 파일도 이곳에 보관합니다. 바로가기는 보관하지 않고 지웁니다.
- 플러그인(caveman, ponytail, pstack)과 agy 기본값은 그대로 둡니다. 플러그인까지 지우는 명령은 마지막 화면에서 안내합니다.

## 규칙을 고치고 싶을 때

Claude에게 말로 부탁하는 것이 가장 쉽습니다. 예를 들어 "작업 규칙에 '엑셀 파일은 항상 사본에서 작업한다'를 추가해줘."라고 하면 됩니다.

직접 고치고 싶다면 이렇게 하시면 됩니다.
1. 내 규칙은 `사용자 폴더\.claude\CLAUDE.local.md`에 씁니다. 파일이 없으면 메모장으로 새로 만들면 됩니다. (AI가 더 잘 따르도록 규칙은 영어로 쓰는 것을 권해 드립니다.)
2. 패키지 폴더의 `점검하기.bat`을 더블클릭하거나, PowerShell에서 아래 명령을 실행합니다. 하네스 규칙 뒤에 내 규칙을 붙여 `CLAUDE.md`를 다시 만들고, Codex와 agy에도 복사합니다. 빠진 훅이 있으면 `WARN` 줄로, 새 버전이 나왔으면 `update:` 줄로 알려줍니다. (GitHub에는 최신 버전 번호만 물어보며 개인정보는 보내지 않습니다. 인터넷이 안 되면 이 확인은 건너뜁니다.)
   ```powershell
   powershell -File $HOME\.claude\sync-harness.ps1
   ```

`CLAUDE.local.md`는 설치나 업데이트 때 건드리지 않습니다. 반대로 아래 파일은 다음 설치나 점검 때 다시 만들어지므로 직접 고치지 않는 것이 좋습니다.
- `CLAUDE.md`: 직접 고친 흔적이 있으면 덮어쓰지 않고 `WARN`으로 알려줍니다. 고친 줄을 `CLAUDE.local.md`로 옮긴 뒤 `sync-harness.ps1 -Rebuild`를 실행해 주세요.
- `CLAUDE.base.md`(하네스 규칙 원본), `AGENTS.md`, `GEMINI.md`(복사본), `harness-reminder.md`(매번 다시 알려주는 핵심 규칙).

### 하네스 규칙을 내 방식으로 바꾸기

하네스는 회사가 나눠 준 **기본 업무 매뉴얼**과 같습니다. 여기에 내 메모를 붙이면 **메모가 매뉴얼보다 우선**합니다. 매뉴얼이 새 판으로 바뀌어도(업데이트, 다시 설치) 내 메모는 그대로 남습니다.

| 이렇게 하고 싶으면 | 이렇게 하세요 |
|---|---|
| AI의 말투나 일하는 방식을 바꾸고 싶다 (예: "회의는 하지 마", "답은 더 자세히") | Claude에게 **"내 규칙에 ○○ 추가해줘"**라고 말한 뒤, `점검하기.bat`을 더블클릭합니다 |
| 매번 상기시킬 말을 넣고 싶다 | Claude에게 **"매번 알려주는 규칙에 ○○ 추가해줘"**라고 말합니다. 다음 질문부터 적용됩니다 |
| 안전장치가 내 일을 자꾸 막는다 | `안전장치-설정하기.bat`을 더블클릭하고, 끌 안전장치의 번호를 고릅니다. 최근 7일 동안 몇 번 막았는지도 보여줍니다 |
| 혼자 개발해서 `main`에 바로 push하고 싶다 | Claude에게 **"`main` push 허용해줘"**라고 말합니다. `CLAUDE.local.md`에 `<!-- allow default branch push -->` 줄과 허용 규칙을 추가하며, 그 줄을 지우면 다시 막습니다 |
| 원래대로 돌리고 싶다 | Claude에게 "내 규칙에서 ○○ 지워줘"라고 하거나, `안전장치-설정하기.bat`에서 다시 켭니다 |

> **안전장치는 본인이 끄는 것을 전제로 합니다.** AI가 스스로 안전장치를 끄지 못하도록, `안전장치-설정하기.bat`·`AI-CLI-Harness.exe`와 그 설정 파일은 AI가 실행하거나 고치려고 하면 막힙니다. 예외는 `main-push`입니다. AI도 고칠 수 있는 `CLAUDE.local.md`로 풀며, 사용자가 요청할 때만 추가하도록 규칙으로 정해 두었습니다. 다만 안전 훅이 알아보는 명령과 경로만 막으므로 완전한 잠금은 아닙니다. 끈 안전장치는 더 이상 막아 주지 않으니, 무엇을 막는지 모르겠다면 끄지 마세요.

#### 고급: 직접 파일로 바꾸기

위 방법은 모두 `사용자 폴더\.claude\`의 개인 파일 3개를 고치는 것입니다. 이 파일들은 설치, 업데이트, 되돌리기, 제거 때 건드리지 않습니다.

| 파일 | 하는 일 |
|---|---|
| `CLAUDE.local.md` | 하네스 규칙 뒤에 붙고, 충돌하면 이 파일이 이깁니다. 첫 줄에 `<!-- replace harness rules -->`를 쓰면 하네스 규칙을 빼고 이 파일만 씁니다. 고친 뒤 `점검하기.bat`을 실행합니다 |
| `harness-reminder.local.md` | 핵심 규칙 전체를 알려주는 턴 끝에 붙습니다(중간의 한 줄 턴에는 붙지 않음). 첫 줄에 `<!-- replace harness reminder -->`를 쓰면 하네스 리마인더 대신 이 파일만 씁니다 |
| `harness-local.json` | 안전장치 설정입니다. 예: `{"off": ["sed-inplace"], "allow": ["^git push --force origin my-branch$"]}`. `off`에 적은 안전장치는 꺼지고, `allow`의 정규식(대소문자 무시)에 맞는 명령이나 경로는 검사 없이 통과합니다. 메모장으로 직접 고치거나 `안전장치-설정하기.bat`(`off`만 바꿈)을 씁니다 |

막혔을 때 `guard-log.jsonl`의 `rule`에서 규칙 이름을 확인할 수 있습니다. 앱의 안전장치 탭에서도 같은 분류를 씁니다.

설치 화면에는 선택한 분야의 적용 예정 훅을 표시합니다. 안전장치 탭에는 공통 훅과 설치된 분야의 훅이 표시됩니다. 예를 들어 일반 사용자와 Unity를 함께 고르면 일반 사용자용 기본 규칙과 Unity 보호가 적용됩니다. 분야를 껐다 다시 켜면 각 훅의 켜짐·꺼짐 설정을 다시 사용합니다.

##### 파일·폴더 보호

| 훅 | 확인하는 상황과 추천 분야 |
|---|---|
| `ps-write`, `sed-inplace` | 공통. PowerShell 텍스트 쓰기나 `sed -i`가 한글 인코딩과 줄바꿈을 바꿀 수 있는 작업을 차단합니다. |
| `root-delete` | 공통. 홈, 기본 Documents, OneDrive Documents, 알려진 프로젝트 루트나 `.git`이 있는 폴더 전체를 삭제하기 전에 확인합니다. `robocopy /MIR`·`/PURGE`는 비어 있지 않은 대상이나 상태를 확인할 수 없는 대상을 정리하기 전에 확인합니다. |
| `bulk-overwrite` | 공통. 문서·이미지 일괄 정리에서 유용합니다. 단일 호출의 `cp`·`copy`·`Copy-Item`·`mv`·`Move-Item -Force` 또는 Codex 패치의 `Add File`·`Move to`가 기존 파일 두 개 이상을 덮어쓰는 경우 확인합니다. `cp -n`·`mv -n`과 패치의 `Update File`(일반 수정)은 확인하지 않습니다. 복사는 직접 지정한 파일과 한 폴더의 와일드카드를 검사합니다. |
| `outside-project-write` | 공통. **기본값 꺼짐**: 정상 작업을 자주 막아서, 필요한 사람만 안전장치 설정에서 켭니다(`harness-local.json`의 `on`). 여러 저장소를 오가는 작업에서 유용합니다. 프로젝트 루트와 대상 경로가 확인되면 편집 도구, 복사·이동, 쓰기 명령과 셸 리디렉션이 프로젝트 밖에 쓰기 전에 확인합니다. `NUL`·`/dev/null`로 버리는 출력, 임시 폴더의 새 파일, Claude 자신의 메모리(`~/.claude/projects/*/memory`)와 작업 폴더(`%TEMP%\claude`)는 확인하지 않고, 임시 폴더의 기존 파일 덮어쓰기는 확인합니다. |
| `office-binary` | Office 분야. 텍스트 편집 도구로 엑셀·워드·한글·PDF 파일을 수정하려 하면 차단합니다. |
| `office-overwrite` | Office 분야. 기존 엑셀·워드·PDF에 변환 결과를 쓰기 전에 확인합니다. 파일 복사, Pandoc의 출력 인자, PowerShell `Export-Excel`, 인라인 Python에 적힌 저장 경로 등을 확인합니다. |
| `data-overwrite` | 데이터 분야. 기존 CSV·TSV·Parquet에 정제 결과를 쓰기 전에 확인합니다. 파일 복사, PowerShell `Export-Csv`, DuckDB의 인라인 `COPY … TO`, pandas의 인라인 저장 호출 등을 확인합니다. |

두 원본 보호 훅은 입력과 출력이 같은 기존 파일로 확인되면 폴더 설정과 관계없이 묻습니다. **안전장치 → 원본 폴더 추가**에서 폴더를 고른 뒤 **안전장치 설정 저장**을 누르면, 그 폴더와 하위 폴더의 기존 파일에 쓰는 작업도 확인합니다. 등록 해제는 목록에서만 경로를 제거합니다. 새 결과 파일에 저장하거나 등록 밖에서 별도 결과물을 재생성하는 작업은 이 원본 보호 확인 없이 진행합니다. 셸 훅은 지원하는 명령에 직접 적힌 경로를 검사합니다.

##### 정보 보호

| 훅 | 확인하는 상황과 추천 분야 |
|---|---|
| `secret-read` | 공통. `.env`나 개인 키 등 비밀 파일을 열기 전에 확인합니다. |
| `secret-commit` | 공통. 커밋·push 전에 올라갈 내용에서 비밀 파일이나 키·토큰 모양의 값을 찾으면 확인합니다. `git add ... && git commit`처럼 한 줄로 이어 쓰면 커밋 시점에 아직 올라가지 않은 파일이라 잡지 못합니다. |
| `external-upload` | 공통. 문서·데이터·로그를 공유할 때 유용합니다. `curl`의 로컬 파일 첨부와 PowerShell 웹 요청의 `-InFile`을 감지해 파일과 수신 호스트를 보여줍니다. |
| `opaque-exec` | 공통. 읽을 수 없는 코드를 실행할 때 확인합니다. `eval`·`iex`·`Invoke-Expression`에 변수나 명령 출력을 넘기거나, `curl ... \| sh`·`iwr ... \| iex`처럼 내려받거나 디코드한 내용을 셸로 바로 넘기거나, `bash <(curl ...)`를 실행할 때입니다. 글자 그대로 쓴 `eval '...'`, `echo '...' \| sh`, `iex '...'`는 안의 명령을 다른 훅이 그대로 검사합니다. |

##### 개발·운영

| 훅 | 확인하는 상황과 추천 분야 |
|---|---|
| `git-risky` | 공통. 강제 push, `reset --hard`, 커밋하지 않은 작업을 버리는 명령(`clean -f`, `stash drop`, `branch -D` 등) 같은 되돌리기 어려운 Git 작업 전에 확인합니다. |
| `main-push` | 공통. `main`, `master`나 원격의 기본 브랜치로 push하기 전에 확인합니다. 작업 브랜치와 태그 push는 통과합니다. 확인 창이 없는 Claude auto mode와 Codex, agy에서는 거부하므로, 혼자 개발하며 `main`에 바로 올린다면 Claude에게 "`main` push 허용해줘"라고 말하세요. 설정 메뉴에는 없고 `CLAUDE.local.md`로 풉니다. |
| `unity-file` | Unity 분야. 씬·프리팹·메타 파일 직접 편집을 차단합니다. `Assets` 밖의 임시·`_ai`·백업 폴더로 복사해 두는 것은 막지 않습니다. |
| `unity-scene-change` | Unity 분야. Unity MCP에서 씬 전환·닫기, 씬 간 오브젝트 이동, 자동 복구 전에 확인합니다. 계층 조회, 씬 화면 확인, additive 로드, 저장, 활성 씬 변경은 통과합니다. |
| `db-destructive`, `deploy` | 웹 분야. DB 초기화, 테이블 제거, 운영 배포, 패키지 게시 전에 확인합니다. |

##### 하네스 보호

| 훅 | 확인하는 상황과 추천 분야 |
|---|---|
| `harness-self` | 공통. 하네스 파일, 훅 설정과 안전장치 자체를 바꾸기 전에 확인합니다. |

공통 훅은 기본 활성화되고, 분야 전용 훅은 해당 분야를 설치하면 활성화됩니다. 해당 CLI에서 승인 창을 띄울 수 없는 모드의 감지 작업은 거부합니다. 셸 훅의 판정 범위는 인식하는 명령과 호출에 드러난 경로입니다.
- `allow`에 `.*`처럼 넓은 패턴을 넣으면 안전장치가 사실상 꺼집니다.
- `harness-local.json` 내용이 깨져 있으면(JSON 오류, 잘못된 정규식) 그 부분만 무시하고 기본 보호를 유지합니다.

`CLAUDE.md` 첫 줄의 `<!-- ai-cli-harness v1.6.0 rules=dev blocks=web,data ... -->`에는 설치된 버전(패키지의 `VERSION` 파일), 규칙 종류, 분야가 기록됩니다. 점검할 때도 `rules: ai-cli-harness v1.6.0 (dev + web,data)`처럼 보여줍니다. 버전별로 바뀐 내용은 `CHANGELOG.md`에서 볼 수 있습니다.

## 참고

- **플러그인 버전 고정:** caveman, ponytail, pstack은 검토를 마친 릴리스의 커밋(해시)으로 고정해 설치합니다. 같은 이름이라도 다른 저장소(포크)에서 받았거나 태그로 받은 것은 고정되지 않은 것으로 봅니다. 태그는 나중에 다른 커밋으로 옮겨질 수 있지만, 커밋 해시는 바뀌지 않기 때문입니다. 설치되는 버전은 설치 전 안내 화면에 나오며, 플러그인 저장소에 새 코드가 올라와도 자동으로 따라가지 않습니다.
  - 이 하네스의 이전 버전으로 이미 설치하셨다면, 기존 플러그인은 고정하지 않은 채 그대로 두고 설치 중에 `참고:` 줄로 알려드립니다. 고정하고 싶다면 아래 명령을 실행한 뒤 설치를 다시 해 주세요(플러그인 설정값은 다시 정해야 할 수도 있습니다).
    ```powershell
    claude plugin marketplace remove caveman --scope user; claude plugin marketplace remove ponytail --scope user   # Claude (--scope 없이 쓰면 모든 범위에서 지워짐)
    codex plugin marketplace remove ponytail                                              # Codex
    ```
- **pstack:** 개발자용(`dev`/`unity`) 최초 설치에 기본 포함되는 플러그인입니다(`-Pstack:$false` 또는 설치 창에서 해제 가능, `-NoPlugins`일 때는 건너뜀, `autonomous`를 고르면 항상 포함, Claude만). 작업 절차 스킬(`/pstack:poteto-mode` 등)을 씁니다. 이 스킬은 사용자만 시작할 수 있지만(`disable-model-invocation`), 개발자용 규칙은 협력형에서도 큰 코드 작업(새 동작, 설계 판단, 대략 50줄 이상)을 `poteto-mode` 플레이북 방식으로 진행하게 합니다. 몇 줄짜리 작은 수정은 메인 세션이 하고, pstack이 없으면 큰 작업도 같은 순서로 작성 서브에이전트 하나에 맡깁니다(`autonomous`도 pstack 없이 설치되며 경고만 합니다). Claude가 스킬 파일을 직접 읽고, 계획 승인을 받은 뒤 코드 작성은 `poteto-agent` 서브에이전트에 맡기고, 설계·검토·검증은 메인 세션이 합니다. `~/.claude/rules/pstack-models.md`가 있으면 그 모델과 effort를 따르고, 없으면 기본값을 씁니다. 계획 승인, 커밋, 위험한 작업 확인 같은 진행 방식은 하네스 규칙이 우선합니다. `-NoPlugins`로 설치했다면 직접 설치할 수 있습니다.
    ```powershell
    claude plugin marketplace add cursor/plugins#398a4386fc824cb5e5aa538b156fccc93c73857a
    claude plugin install pstack@cursor-plugins
    ```
- ponytail은 매 턴의 사용량을 내 PC의 파일(`~/.config/ponytail/band/`)에 기록합니다. 원치 않으시면 Claude Code에서 `/plugin configure ponytail@ponytail` → `ledger`를 끄면 됩니다.
- agy는 실행한 폴더 밖의 파일을 읽을 때 따로 물어봅니다. 작업할 폴더 안에서 실행하시는 것이 편합니다.
- Orca 같은 도구가 설정 파일을 다시 쓰면 알림 훅이 빠질 수 있습니다. 이럴 때는 `설치하기.bat`을 다시 실행하면 빠진 것만 다시 넣습니다.

## 고급: 명령줄 옵션

PowerShell에서 `install.ps1`과 다른 스크립트를 직접 실행할 때 쓸 수 있는 옵션입니다.

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -WhatIf       # 바뀔 내용만 보기
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes          # Y/N 질문 없이 설치
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes -KeepExistingRules   # 직접 쓴 기존 CLAUDE.md를 묻지 않고 CLAUDE.local.md로 옮김 (-Yes만 주면 옮기지 않고 백업에만 남음)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipPrerequisiteInstall  # Node.js·Claude Code가 없어도 winget으로 설치하지 않음 (Node.js나 AI 프로그램이 하나도 없으면 설치를 멈춤)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -AgyDefaults  # agy가 덜 묻도록 기본값 설정
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev    # 규칙 종류: basic(기본) | dev | unity(= dev -Add unity)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev -Add web,data   # 분야: office, writing, web, data, unity, meeting, autonomous (쉼표로 여러 개)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -NoPlugins    # caveman, ponytail, pstack을 받지 않고 설치 중 새 버전 확인도 하지 않음 (Node.js 등 필수 프로그램이 없으면 winget 설치는 따로 물어봄)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Plugins caveman   # 고른 플러그인만 받기 (기본: caveman,ponytail). 다음 설치에도 유지
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev -Pstack   # pstack 플러그인(작업 절차 스킬, cursor/plugins). 개발자용 최초 설치 기본 포함(-NoPlugins 제외, 끄려면 -Pstack:$false), Claude만. autonomous를 고르면 항상 포함
powershell -ExecutionPolicy Bypass -File .\install.ps1 -DesktopShortcut   # 바탕화면 바로가기 만들기 (-StartMenuShortcut: 시작 메뉴 바로가기. 처음 설치는 시작 메뉴만 만듦. 안 주면 지금 있는 바로가기만 새 앱으로 다시 연결. 끄려면 -StartMenuShortcut:$false, -DesktopShortcut:$false)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Strict       # 엄격 모드: Claude 자체 차단 규칙 추가 (아래 "엄격 모드")
.\install.ps1 -Rules dev -Add '' -Strict:$false -Pstack:$false -NoPlugins:$false   # 지난번 선택을 모두 끄고 다시 고르기 (PowerShell 창에서 직접 실행. powershell -File로는 :$false가 안 됨. 옵션을 안 주면 지난번 선택 유지)
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -WhatIf       # 되돌리기: 바뀔 내용만 보기
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -Yes          # 질문 없이 가장 최근 백업으로 되돌리기
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -BackupName harness-install-20261214-103000   # 이 백업으로 되돌리기 (이름은 사용자 폴더\.claude\backups 안의 폴더 이름, Y/N은 그대로 묻고 -Yes를 더하면 묻지 않음)
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -WhatIf     # 제거: 뺄 목록만 보기 (-Yes: 질문 없이 제거)
powershell -ExecutionPolicy Bypass -File .\guard-settings.ps1 -Off sed-inplace   # 안전장치 끄기 (쉼표로 여러 개, -On으로 다시 켜기). AI는 실행할 수 없음
powershell -ExecutionPolicy Bypass -File $HOME\.claude\update-harness.ps1   # 업데이트: 최신 릴리스를 받아 설치 (Y/N을 묻고, -Yes: 묻지 않음. 이전 선택 유지. 인터넷이 안 되면 받아 둔 zip을 -ZipPath <zip> -Tag v<버전>으로 함께 지정)
powershell -ExecutionPolicy Bypass -File $HOME\.claude\sync-harness.ps1 -Rebuild   # 점검: 직접 고친 CLAUDE.md도 다시 만들기 (기존 파일은 백업). -NoUpdateCheck: 새 버전 확인 안 함
```

### 안전 훅(guard-hook)이 막는 것

| 막는 것 | 이유 | Claude | Codex, agy |
|---|---|---|---|
| PowerShell로 코드나 텍스트 파일을 쓰는 것 (`Set-Content`, `Out-File`, `>`). `.gitignore` 같은 점 파일, `Dockerfile`처럼 확장자가 없는 파일, Git Bash 등에서 `powershell -Command ...`로 부른 경우도 포함됩니다 | 한글이 깨집니다 | 거부 | 거부 |
| `sed -i` (Git Bash, PowerShell 모두) | 줄바꿈(CRLF)이 바뀝니다 | 거부 | 거부 |
| `.unity`, `.prefab`, `.asset`, `.meta`를 직접 고치는 것. 편집 도구는 물론 `cp`/`mv`/`Copy-Item`/`Move-Item`/`tee`/`>`로 쓰거나 옮기는 것도 포함됩니다(읽기와 `Assets` 밖 임시·`_ai`·백업 폴더로 복사해 두는 것은 괜찮습니다). **`unity` 분야를 골랐을 때만** | Unity 파일이 손상됩니다 | 거부 | 거부 |
| 편집 도구로 문서 파일(`.xlsx`, `.xlsm`, `.xls`, `.docx`, `.doc`, `.pptx`, `.ppt`, `.hwp`, `.hwpx`, `.pdf`)을 쓰는 것. **`office` 분야를 골랐을 때만** | 문서 파일이 깨집니다. 라이브러리나 해당 앱으로 저장해야 합니다 | 거부 | 거부 |
| DB를 초기화하거나 지우는 명령: `prisma migrate reset`, `db push --force-reset`, `supabase db reset`, `manage.py flush`, `rails db:drop`, `alembic downgrade base`, `dropdb`, 그리고 DB 프로그램(`psql`, `mysql`, `sqlite3` 등)으로 실행하는 `DROP TABLE`·`TRUNCATE TABLE`(독립된 `--dry-run` 플래그는 허용합니다). **`web` 분야를 골랐을 때만** | 데이터가 사라집니다 | 확인 창 | 거부 |
| 운영 배포나 공개: `vercel --prod`, `netlify deploy --prod`, `wrangler deploy`, `fly deploy`, `firebase deploy`, `npm publish`, `terraform apply`·`destroy`, `cdk deploy` 등(독립된 `--dry-run` 플래그는 허용합니다). 큰따옴표 안의 `"$(vercel --prod)"`나 `x=$(npm publish)`처럼 실제로 실행되는 경우도 확인합니다. **`web` 분야를 골랐을 때만** | 되돌리기 어렵고 외부에 바로 반영됩니다 | 확인 창 | 거부 |
| `git push --force`(`+브랜치` 형태 포함), `reset --hard`, `--no-verify`, `--no-gpg-sign` | 되돌리기 어렵습니다 | 확인 창 | 거부 |
| 기본 브랜치(`main`, `master`, 원격의 기본 브랜치)로 가는 `git push`. `HEAD:main`, `--all`, `main`에서 인자 없이 실행한 `git push`, 기본 브랜치 삭제도 포함합니다(작업 브랜치, 태그, `--dry-run`은 허용) | 검토 없이 공용 브랜치가 바뀝니다 | 확인 창 | 거부 |
| 커밋하지 않은 작업을 버리는 Git 명령: `git clean -f`, `git stash drop/clear`, `git branch -D`, `git checkout/switch -f`, `git worktree remove --force`, 변경이 있는 파일의 `git restore`·`git checkout -- <경로>` (변경 없는 파일과 `--staged`만은 허용) | 저장하지 않은 작업이 사라집니다 | 확인 창 | 거부 |
| 하네스 자신의 파일을 고치거나 지우는 것: 훅 설정(`.claude/settings*.json`(프로젝트 폴더 포함), `.codex/hooks.json`·`config.toml`, `.gemini/config/hooks.json`, `.gemini/antigravity-cli/settings.json`), 사용자 폴더의 `guard-hook.js`·`harness-reminder.*`·`update-harness.ps1`·`CLAUDE.md`·`AGENTS.md`·`GEMINI.md` 등. 편집 도구와 `>`·`cp`·`mv`·`rm`·`Remove-Item`이 대상이며, 읽기와 밖으로 백업 복사는 괜찮습니다. 내 규칙(`CLAUDE.local.md`)은 막지 않습니다 | AI가 훅을 끄거나 규칙을 지우면 나머지 보호가 모두 사라집니다 | 확인 창 | 거부 |
| 비밀 파일 읽기 (`.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa*`, `id_ed25519*`, `credentials*.json`, `.npmrc`, `.pypirc`) | 키나 비밀번호가 대화에 드러납니다 | 확인 창 | 거부 |
| 커밋·push 전 시크릿 스캔 (`git push` 시에는 아직 원격에 없는 커밋의 추가된 줄과 커밋 메시지도 확인; `git commit` 시 스테이징된 비밀 파일, 개인키, 주요 API 키·토큰, JWT, URL 자격증명; `node guard-hook.js --scan-staged`로 직접 실행 가능) | 비밀번호나 키가 Git 이력에 남습니다 | 확인 창 | 거부 |

전체 17개 가드 규칙, 점검기, 테스트 및 한계(깨지는 조건)는 [docs/defense-inventory.md](docs/defense-inventory.md)에 정리되어 있습니다.

**Claude 자동 모드에서는 "확인 창"이 "거부"로 바뀝니다.** 자동 모드(`auto`)나 묻지 않는 모드(`dontAsk`, `bypassPermissions`)에서는 확인 창이 사용자에게 보이지 않고 자동으로 넘어가 버리기 때문입니다. 그래서 이 모드에서는 거부한 뒤 "필요하면 직접 실행해 주세요"라고 안내합니다. 기본 모드와 편집 자동 승인 모드(`acceptEdits`)에서는 확인 창이 그대로 뜹니다.

비밀 파일 중 `.env.example`, `.env.sample`, `.env.template`, `*.pub`는 막지 않습니다. 검사 대상은 파일 읽기 도구, Claude의 `Grep` 도구, 그리고 `cat`, `type`, `Get-Content`(`gc`), `more`, `less`, `head`, `tail`, `grep`, `rg`, `findstr`, `Select-String`, `awk`, `sort`, `sed` 명령, 그리고 `< .env` 같은 입력 연결입니다.

막히면 AI 화면에 아래처럼 나옵니다. 훅은 막은 이유와 대신 쓸 방법을 AI에게 돌려줍니다.

```text
PreToolUse:PowerShell hook error: Harness: never write code/text files through PowerShell (Set-Content/Out-File/>) - it corrupts Korean text. Use the Edit/Write tools.
```

따옴표 안의 문장(커밋 메시지, 검색어, 다른 AI에게 주는 지시)과 `#` 뒤의 주석은 명령으로 보지 않습니다. 다만 `bash -c "..."`, `powershell -Command "..."`처럼 셸에 넘기는 따옴표 속 명령은 검사합니다. 명령 치환(`$(...)`, `` `...` ``, `<(...)`, `( )`) 안의 명령도 큰따옴표 안이나 변수 대입(`x=$(curl ...)`)에 있어도 모든 검사가 봅니다. 작은따옴표 안과 heredoc 본문은 글자로 봅니다.

> **안전 훅은 안전벨트이지 샌드박스가 아닙니다.** 명령 글자를 보고 흔한 사고를 막아 줄 뿐, 모든 우회까지 막지는 못합니다. 예를 들어 다음과 같은 경우는 막지 못합니다.
> - `node -e`, `python -c`처럼 프로그램 안에서 직접 파일을 쓰거나 읽는 경우
> - 경로를 변수에 담아 쓰는 경우 (`$f='a.cs'; Set-Content $f x`)
> - Unity 파일이 든 폴더를 통째로 복사하거나 옮기는 경우 (`cp -r Assets/Scenes ...`)
> - 사용자 폴더 안에서 상대 경로로 하네스 파일을 쓰는 경우 (`cd ~; echo x > .claude/guard-hook.js`), 공백이 든 상대 경로를 따옴표로 쓰는 경우
>
> 반대로 하네스 자기 보호는 이름만 같은 파일도 확인합니다. 예를 들어 프로젝트의 `.claude/settings.json`이나 테스트용 `.codex/config.toml`을 고칠 때도 Claude는 확인 창을 띄우고, Codex·agy는 거부합니다.
>
> 이런 부분은 계획 승인과 백업 규칙이 함께 지켜 줍니다.

#### 엄격 모드 (`-Strict`)

안전 훅 위에 **Claude 자체 차단 규칙**(`settings.json`의 `permissions.deny`)을 한 겹 더 거는 모드입니다. Claude가 직접 지키는 규칙이라서 파일 읽기 도구뿐 아니라 Bash의 `cat`, `head`, `tail`, `sed`, `tee`와 `>` 대상에도 적용됩니다.

- 막는 것: 비밀 파일 읽기(`.env`, `.env.*`, `*.pem`, `*.key`, `~/.ssh`, `credentials*.json`, `.npmrc`, `.pypirc`), Unity 파일 쓰기(`.unity`, `.prefab`, `.asset`, `.meta`), `git push --force`, `git push -f`, `git reset --hard`, `git commit --no-verify`.
- 기본 모드와 달리 **승인해도 실행되지 않습니다.** 안전 훅도 확인 창 대신 거부합니다. force push가 꼭 필요하다면 터미널에서 직접 실행해 주세요. 차단 규칙에는 예외를 둘 수 없어서 `.env.example`도 읽지 못하고, Claude가 편집 도구로 `.env`를 만들거나 고치는 것도 막힙니다.
- Claude 차단 규칙은 경로에 변수가 들어가거나(`cat "$HOME/.env"`) 중간에 옵션이 끼어 있으면(`git -C repo push --force`) 알아보지 못합니다. 이런 경우는 안전 훅이 잡아서 거부합니다.
- agy는 샌드박스 기본값(`-AgyDefaults`)도 함께 켭니다. Codex는 설정을 바꾸지 않으며, 샌드박스나 승인이 꺼진 설정이면 `점검하기.bat`이 알려줍니다.
- Windows에서는 Claude의 OS 샌드박스가 동작하지 않습니다(WSL2에서만 동작). 그래서 `node -e`처럼 프로그램이 직접 여는 파일은 엄격 모드로도 막을 수 없습니다.
- 넣은 규칙은 `사용자 폴더\.claude\harness-strict.json`에 기록해 두고, 설치 창에서 Strict를 풀고 다시 설치하거나(`-Strict:$false`) `제거하기.bat`을 실행하면 그 규칙만 뺍니다. 옵션 없이 다시 설치하면 Strict는 유지됩니다. 원래 있던 내 규칙은 그대로 남습니다.

막거나 확인을 요청한 호출은 `사용자 폴더\.claude\guard-log.jsonl`에 한 줄씩 기록됩니다(시간, 프로그램, 도구, 규칙, 결정, 대상 경로나 명령 앞 200자). 파일을 열어 내용을 기록하지는 않지만, 명령에 직접 적힌 텍스트는 남을 수 있습니다. 명령에 보이는 키나 토큰 값(`API_KEY=...`, `Bearer ...`, `sk-`·`ghp_`, `curl -u 사용자:비밀번호`, JWT, URL의 `sig=` 등)은 `***`로 가립니다. 다만 완벽하지는 않으니 이슈에 올리기 전에 한 번 확인해 주세요. `점검하기.bat`을 실행하면 최근 7일 동안 어떤 규칙이 몇 번 막았는지 요약해서 보여줍니다. 정상적인 작업이 자꾸 막힌다면 GitHub 이슈로 알려 주세요. 기록 파일이 1MB를 넘으면 `guard-log.1.jsonl`로 옮기고 새로 시작합니다(이전 파일은 하나만 보관).

Codex는 훅이 바뀌면 `codex`를 한 번 실행해 다시 승인해야 합니다. 승인하지 않으면 Codex가 훅을 조용히 건너뛰기 때문에, 점검(`점검하기.bat`) 때 `WARN codex hook not trusted`로 알려드립니다.

`-AgyDefaults`가 넣는 값은 다음과 같습니다(`~/.gemini/antigravity-cli/settings.json`). 이미 값이 있으면 덮어쓰지 않습니다.

| 설정 | 값 | 효과 |
|---|---|---|
| `toolPermission` | `proceed-in-sandbox` | 명령을 터미널 샌드박스 안에서 묻지 않고 실행합니다 |
| `enableTerminalSandbox` | `true` | 위 동작에 필요합니다 |
| `agentMode` | `accept-edits` | 작업 폴더 안의 파일 수정은 자동으로 승인합니다 |
| `artifactReviewPolicy` | `always-proceed` | agy 자체 계획서 검토를 건너뜁니다. 계획 승인은 하네스가 대화창에서 받습니다 |
| `notifications` | `true` | 승인이 필요하거나 작업이 끝나면 알림을 보냅니다 |

## 들어 있는 파일

| 파일 | 설치 위치 | 역할 |
|---|---|---|
| `AI-CLI-Harness.exe` | (설치 안 함) | 설치, 점검, 안전장치 설정, 복구·제거를 한 창에서 하는 Windows 앱. 같은 폴더의 `.ps1`을 앱 안에서 실행합니다. AI는 실행할 수 없습니다 |
| `app/` | (설치 안 함) | 위 앱의 소스(`HarnessApp.cs`, `FolderPicker.cs`), 아이콘(`app.ico`)과 빌드 스크립트(`build.ps1`) |
| `설치하기.bat`, `install-ui.ps1` | (설치 안 함) | 더블클릭하면 설치 창을 띄웁니다 (규칙 종류, 분야, 엄격 모드, 플러그인, 바로가기 선택) |
| `점검하기.bat` | (설치 안 함) | 더블클릭으로 훅을 점검하고 규칙을 복사합니다 (`sync-harness.ps1` 실행) |
| `install.ps1` | (설치 안 함) | 실제 설치 스크립트 |
| `되돌리기.bat`, `restore.ps1` | (설치 안 함) | 설치 백업으로 되돌립니다 (더블클릭용 / 실제 스크립트) |
| `안전장치-설정하기.bat`, `guard-settings.ps1` | (설치 안 함) | 안전장치를 번호로 골라 켜고 끕니다 (`harness-local.json`의 `off`). AI는 실행할 수 없습니다 |
| `제거하기.bat`, `uninstall.ps1` | (설치 안 함) | 하네스만 뺍니다 (더블클릭용 / 실제 스크립트) |
| `VERSION`, `CHANGELOG.md` | (설치 안 함) | 패키지 버전(`CLAUDE.md` 첫 줄에 기록됨) / 버전별 바뀐 내용 |
| `README.en.md`, `CONTRIBUTING.md`, `SECURITY.md` | (설치 안 함) | 영어 안내 / 기여 방법과 테스트 / 보안 문제 신고 방법 |
| `harness/CLAUDE.basic.md` | `~/.claude/CLAUDE.base.md` | 비개발자용 작업 규칙 |
| `harness/CLAUDE.dev.md` | `~/.claude/CLAUDE.base.md` | 개발자용 작업 규칙 |
| `harness/blocks/*.md` | (규칙에 합쳐짐) | 분야 규칙(`office`, `writing`, `web`, `data`, `unity`, `meeting`, `autonomous`). 고른 분야만 `<!-- BLOCKS -->` 줄 자리에 들어갑니다 |
| (설치 때 생성) | `~/.claude/harness-blocks.json` | 고른 분야 목록과 플러그인 선택(`pstack`, `noPlugins`, `plugins`). 안전 훅이 분야를 읽어 분야별 규칙을 켜고, 다음 설치 창이 지난 선택으로 열립니다 |
| `harness/harness-reminder.basic.md`, `harness-reminder.dev.md` | `~/.claude/harness-reminder.md` | 다시 알려주는 핵심 규칙 8줄, `meeting`을 고르면 한 줄 추가, `autonomous`를 고르면 2번 줄(계획 승인)과 6번 줄(막힘)을 바꿈 (dev와 unity는 같은 파일) |
| `harness/guard-hook.js` | `~/.claude/` | 안전 훅. 위험한 명령을 실행 전에 막습니다. 판정은 아래 `guard/` 파일들이 합니다 |
| `harness/guard/*.js`, `harness/guard/config.json` | `~/.claude/guard/` | 안전 훅 본체: 명령 해석(`shell.js`), 검사 규칙(`checks.js`), 판정(`decide.js`), 기록(`log.js`), 설정 읽기(`settings.js`), 기본으로 꺼진 규칙 목록(`config.json`) |
| `harness/guard-hook.test.js` | `~/.claude/` | 안전 훅 자체 점검 (`node guard-hook.test.js`) |
| `harness/check-codex-hooks.js` | `~/.claude/` | Codex가 우리 훅을 승인(신뢰)했는지 Codex에 물어 확인합니다. 승인 전이면 점검 때 `WARN`으로 알려줍니다 |
| `harness/harness-reminder.js` | `~/.claude/` | 위 규칙을 각 프로그램 형식에 맞춰 넣어 주는 스크립트. 대화 압축(compaction) 직후에는 규칙과 최근 작업 상태 파일(`_ai/*/README.md`)·`_ai/HANDOFF.md`(예전 이름 `_claude/`도 읽음)(이 순서로 최대 2000자, git 저장소 안에서는 저장소 루트까지 찾고 밖에서는 현재 폴더만)를 한 번 다시 넣습니다(Claude, Codex. agy는 압축 이벤트가 없어 미지원). 규칙 전체는 세션의 첫 입력, 압축 직후, 이후 10번째 입력마다(`~/.claude/harness-reminder.json`의 `{"every": N}`으로 변경, 1이면 매번) 넣고 그 사이에는 한 줄 안내와 1번(답변 언어)·3번(삭제·외부 전송 별도 승인) 줄만 넣어 토큰을 아낍니다(세션별 횟수는 `~/.claude/reminder-state.json`, 최근 200세션만 보관, 세션 ID가 없으면 매번 전체). 실행 기록은 `~/.claude/reminder-log.jsonl` |
| `harness/update-harness.ps1` | `~/.claude/` | 최신 릴리스 zip을 내려받아 확인한 뒤 그 `install.ps1`을 실행합니다(이전 선택 유지, 백업 포함). 받은 파일은 `~/.claude/harness-package/`에 남고, 오래된 버전은 업데이트 뒤 정리됩니다(방금 설치한 것과 바로 이전 것 하나는 유지). 이미 있는 `AI CLI Harness` 바로가기(시작 메뉴·바탕화면)를 새 앱으로 다시 연결합니다 |
| `harness/sync-harness.ps1` | `~/.claude/` | `CLAUDE.base.md` + `CLAUDE.local.md`로 `CLAUDE.md`를 만들어 Codex, agy로 복사하고, 빠진 훅이 없는지 점검합니다 |
| `tools/merge-config.js` | (설치 안 함) | 설정 파일에 항목을 **더하기만** 하는 도구. 기존 설정은 지우지 않습니다 |
| `tools/install-checks.ps1` | (설치 안 함) | 설치 스크립트와 앱이 함께 쓰는 감지 함수(설치된 AI 도구, 플러그인 고정 여부 등) |
| `tools/check-model-drift.js` | (설치 안 함) | 대화 기록을 보고 세션 중간에 모델이 바뀌었는지 사후 점검합니다 (`--transcript <파일>`) |
