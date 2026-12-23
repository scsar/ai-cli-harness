using System;
using System.Collections;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Drawing;
using System.IO;
using System.Net;
using System.Linq;
using System.Management.Automation;
using System.Management.Automation.Runspaces;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Harness
{
    internal enum HarnessAction { Install, Check, Guard, Restore, Uninstall, Update }

    // Looks for a newer GitHub release than the installed one. Never throws; no result means no notice.
    internal static class UpdateCheck
    {
        // Returns the newer version (without "v") or null when latestTag is not strictly newer or either input is not a version.
        public static string UpdateNotice(string installedFirstLine, string latestTag)
        {
            if (installedFirstLine == null || latestTag == null) return null;
            var installed = Regex.Match(installedFirstLine, @"^<!-- ai-cli-harness v(\d+\.\d+\.\d+)");
            var latest = Regex.Match(latestTag.Trim(), @"^v(\d+\.\d+\.\d+)$");
            if (!installed.Success || !latest.Success) return null;
            return new Version(latest.Groups[1].Value) > new Version(installed.Groups[1].Value) ? latest.Groups[1].Value : null;
        }

        public static string InstalledLine(string home)
        {
            foreach (var name in new[] { "CLAUDE.base.md", "CLAUDE.md" })
            {
                string path = Path.Combine(home, ".claude", name);
                if (!File.Exists(path)) continue;
                using (var reader = new StreamReader(path)) return reader.ReadLine();
            }
            return null;
        }

        public static string LatestTag()
        {
            // test-only: AI_CLI_HARNESS_LATEST_TAG replaces the network call.
            string forced = Environment.GetEnvironmentVariable("AI_CLI_HARNESS_LATEST_TAG");
            if (!string.IsNullOrEmpty(forced)) return forced;
            ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072;
            var request = (HttpWebRequest)WebRequest.Create("https://api.github.com/repos/scsar/ai-cli-harness/releases/latest");
            request.UserAgent = "ai-cli-harness";
            request.Timeout = 5000;
            request.ReadWriteTimeout = 5000;
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream()))
            {
                var match = Regex.Match(reader.ReadToEnd(), "\"tag_name\"\\s*:\\s*\"(v\\d+\\.\\d+\\.\\d+)\"");
                return match.Success ? match.Groups[1].Value : null;
            }
        }
    }

    internal sealed class RunResult
    {
        public int Code;
        public string Output = "";
        public string Errors = "";
    }

    internal sealed class Rule
    {
        public string Name, Title, Description, Group, Domain;
        public bool Enabled, Hint;
        public int Recent;
        public string[] ProtectedFolders;
    }

    internal sealed class Choice
    {
        public string Rules;
        public string[] Blocks, Plugins;
        public bool Strict, Pstack, NoPlugins, Fresh, StartMenuShortcut, DesktopShortcut;
    }

    // Runs the harness ps1 scripts in this process. Install logic stays in the scripts.
    internal sealed class Engine
    {
        public readonly string Root, Home;
        private Runspace data;

        public Engine(string root, string home) { Root = root; Home = home; }

        public static string FindRoot()
        {
            for (var dir = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory); dir != null; dir = dir.Parent)
                if (File.Exists(Path.Combine(dir.FullName, @"tools\install-checks.ps1"))) return dir.FullName;
            return null;
        }

        // One table for every action, like the old -Job switch.
        private string ScriptPath(HarnessAction action)
        {
            switch (action)
            {
                case HarnessAction.Install: return Path.Combine(Root, "install.ps1");
                case HarnessAction.Check: return Path.Combine(Home, @".claude\sync-harness.ps1");
                case HarnessAction.Update: return Path.Combine(Home, @".claude\update-harness.ps1");
                case HarnessAction.Guard: return Path.Combine(Root, "guard-settings.ps1");
                case HarnessAction.Restore: return Path.Combine(Root, "restore.ps1");
                default: return Path.Combine(Root, "uninstall.ps1");
            }
        }

        // The scripts call each other by path, so the runspace gets a process-only Bypass policy; nothing is written to the registry.
        private Runspace Open()
        {
            var state = InitialSessionState.CreateDefault();
            state.ExecutionPolicy = Microsoft.PowerShell.ExecutionPolicy.Bypass;
            var runspace = RunspaceFactory.CreateRunspace(state);
            runspace.Open();
            runspace.SessionStateProxy.Path.SetLocation(Root);
            return runspace;
        }

        // *>&1 would fold errors into the text; only warnings and Write-Host are merged so Errors stays separate.
        // Out-Host has no console to write to here, so it is shadowed to log like Write-Host (winget's output reaches the log).
        private const string Wrapper =
            "param($File, $Arguments) $ErrorActionPreference = 'Stop'\n" +
            "function global:Out-Host { process { Write-Host $_ } }\n" +
            "$global:LASTEXITCODE = 0\n" +
            "& $File @Arguments 3>&1 6>&1 | Out-String -Stream -Width 200\n" +
            "\"__EXIT__$LASTEXITCODE\"";

        public RunResult Run(HarnessAction action, Hashtable arguments, bool preview)
        {
            string file = ScriptPath(action);
            var result = new RunResult();
            if (!File.Exists(file)) { result.Code = 1; result.Errors = action == HarnessAction.Update ? "업데이트 스크립트가 없는 예전 설치입니다. 새 zip의 설치하기.bat으로 다시 설치하세요." : "하네스를 먼저 설치하세요."; return result; }
            var all = new Hashtable { { "HomeDir", Home } };
            foreach (DictionaryEntry entry in arguments) all[entry.Key] = entry.Value;
            if (preview) all["WhatIf"] = true;

            var lines = new StringBuilder();
            var errors = new StringBuilder();
            int code = 1;
            using (var runspace = Open())
            using (var ps = PowerShell.Create())
            {
                ps.Runspace = runspace;
                ps.AddScript(Wrapper).AddParameter("File", file).AddParameter("Arguments", all);
                var output = new PSDataCollection<PSObject>();
                try { ps.Invoke<PSObject>(null, output); }
                catch (RuntimeException error) { errors.AppendLine(error.Message); }
                foreach (var item in output)
                {
                    string line = item == null ? "" : item.ToString();
                    if (line.StartsWith("__EXIT__")) { if (!int.TryParse(line.Substring(8), out code)) code = 1; }
                    else lines.AppendLine(line);
                }
                foreach (var error in ps.Streams.Error) errors.AppendLine(error.ToString());
            }
            result.Code = code;
            result.Output = lines.ToString();
            result.Errors = errors.ToString();
            return result;
        }

        // Data calls run on the UI thread in one long-lived runspace that has the helper scripts dot-sourced.
        private Collection<PSObject> Query(Action<PowerShell> build)
        {
            if (data == null)
            {
                data = Open();
                using (var ps = PowerShell.Create())
                {
                    ps.Runspace = data;
                    ps.AddScript(". (Join-Path $args[0] 'install-ui.ps1'); . (Join-Path $args[0] 'tools\\install-checks.ps1')", false);
                    ps.AddArgument(Root);
                    ps.Invoke();
                }
            }
            using (var ps = PowerShell.Create())
            {
                ps.Runspace = data;
                build(ps);
                var result = ps.Invoke();
                if (ps.Streams.Error.Count > 0) throw new InvalidOperationException(ps.Streams.Error[0].ToString());
                return result;
            }
        }

        private static string[] Strings(object value)
        {
            if (value is PSObject) value = ((PSObject)value).BaseObject;
            if (value == null) return new string[0];
            if (value is string) return new[] { (string)value };
            var list = value as IEnumerable;
            if (list == null) return new[] { value.ToString() };
            return list.Cast<object>().Where(item => item != null).Select(item => item.ToString()).ToArray();
        }

        private static bool Flag(object value)
        {
            if (value is PSObject) value = ((PSObject)value).BaseObject;
            return value is bool && (bool)value;
        }

        public bool HasCommand(string name)
        {
            return Query(ps => ps.AddScript("[bool](Get-Command $args[0] -ErrorAction SilentlyContinue)", false).AddArgument(name))
                .Any(item => Flag(item));
        }

        public Choice PreviousChoice()
        {
            var table = (IDictionary)Query(ps => ps.AddCommand("Get-PreviousChoice").AddArgument(Home))[0].BaseObject;
            return new Choice
            {
                Rules = (string)table["Rules"], Blocks = Strings(table["Blocks"]), Plugins = Strings(table["Plugins"]),
                Strict = Flag(table["Strict"]), Pstack = Flag(table["Pstack"]), NoPlugins = Flag(table["NoPlugins"]), Fresh = Flag(table["Fresh"]),
                StartMenuShortcut = Flag(table["StartMenuShortcut"]), DesktopShortcut = Flag(table["DesktopShortcut"])
            };
        }

        public Hashtable InstallArgs(string rules, string[] blocks, bool strict, bool noPlugins, bool pstack, bool startMenuShortcut, bool desktopShortcut)
        {
            var table = (IDictionary)Query(ps => ps.AddCommand("Get-InstallArgs").AddArgument(rules).AddArgument(blocks)
                .AddArgument(strict).AddArgument(noPlugins).AddArgument(pstack).AddArgument(startMenuShortcut).AddArgument(desktopShortcut))[0].BaseObject;
            return new Hashtable(table);
        }

        public Dictionary<string, bool> Clients()
        {
            var table = (IDictionary)Query(ps => ps.AddCommand("Get-HarnessClients").AddArgument(Home))[0].BaseObject;
            return table.Keys.Cast<object>().ToDictionary(key => key.ToString(), key => Flag(table[key]));
        }

        public bool Attention(string output, string errors)
        {
            return Query(ps => ps.AddCommand("Test-HarnessAttention").AddParameter("Output", output).AddParameter("Errors", errors))
                .Any(item => Flag(item));
        }

        // null when guard-settings.ps1 fails (unreadable harness-local.json).
        public List<Rule> Rules()
        {
            try
            {
                var items = Query(ps => ps.AddScript("$global:LASTEXITCODE = 0; & $args[0] -HomeDir $args[1] -List; if ($LASTEXITCODE -ne 0) { throw 'guard-settings failed' }", false)
                    .AddArgument(Path.Combine(Root, "guard-settings.ps1")).AddArgument(Home));
                Func<PSObject, string, object> get = (item, name) => item.Properties[name].Value;
                return items.Select(item => new Rule
                {
                    Name = (string)get(item, "Name"), Title = (string)get(item, "Title"), Description = (string)get(item, "Description"),
                    Group = (string)get(item, "Group"), Domain = (string)get(item, "Domain"),
                    Enabled = Flag(get(item, "Enabled")), Hint = Flag(get(item, "Hint")), Recent = Convert.ToInt32(get(item, "Recent")),
                    ProtectedFolders = Strings(get(item, "ProtectedFolders"))
                }).ToList();
            }
            catch (Exception) { return null; }
        }
    }

    internal sealed class Pending
    {
        public HarnessAction Action;
        public Hashtable Arguments;
        public string Title;
    }

    internal sealed class HarnessForm : Form
    {
        private readonly Engine engine;
        private readonly string version;
        private readonly Label updateLabel, homeStatus, status, nodeStatus, clientStatus, setupHelp, plannedRules;
        public readonly TabControl tabs, ruleTabs;
        private readonly FlowLayoutPanel commands, foldersPanel;
        public readonly Button apply, installPreview, updateButton, openNewApp;
        public static string NextApp;  // set by [새 앱 열기]; Main starts it after this app released its single-instance mutex

        // The update prints "새 앱: <path>"; only an existing exe counts.
        public static string NewAppPath(string output)
        {
            foreach (string line in output.Split('\n'))
            {
                string t = line.Trim();
                if (t.StartsWith("새 앱: ") && File.Exists(t.Substring(5).Trim())) return t.Substring(5).Trim();
            }
            return null;
        }
        private readonly FlowLayoutPanel updateRow;
        private string newVersion, newAppPath;
        private bool installChanged;  // set after any real run: the startup check result is stale then
        public bool UpdateNoticeVisible { get { return updateRow.Visible; } }
        public string UpdateNoticeText { get { return updateLabel.Text; } }
        private readonly Button firstRecoveryButton;
        private readonly TextBox log;
        private readonly CheckBox nodeSetup, claudeSetup, strict, keep, startMenu, desktopLink, caveman, ponytail, pstack;
        private readonly ComboBox profile, backups;
        private readonly ListBox foldersList;
        private readonly Dictionary<string, CheckBox> blockBoxes = new Dictionary<string, CheckBox>();
        private readonly string[] domainOrder;
        public Dictionary<string, CheckBox> RuleBoxes = new Dictionary<string, CheckBox>();
        public List<Rule> AllRules = new List<Rule>(), Rules = new List<Rule>();
        public string[] InstalledDomains = new string[0];
        public string SavedFolders = "";
        public readonly FlowLayoutPanel FolderButtons;
        public bool Busy;
        public Pending PendingJob;
        private bool meetingTouched, pstackTouched;
        public string StatusText { get { return status.Text; } }
        public string LogText { get { return log.Text; } }
        public int FolderCount { get { return foldersList.Items.Count; } }
        public string FolderText { get { return string.Join(Environment.NewLine, foldersList.Items.Cast<object>().Select(i => i.ToString())); } }

        public HarnessForm(Engine engine, string version)
        {
            this.engine = engine;
            this.version = version;
            Text = "AI CLI 하네스 " + version;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (ArgumentException) { }  // UNC path: keep the default icon
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(800, 680);
            MinimumSize = new Size(680, 580);
            Font = new Font("Malgun Gothic", 10);

            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 4, ColumnCount = 1, Padding = new Padding(12) };
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 78));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 22));
            Controls.Add(layout);

            homeStatus = new Label { AutoSize = true, Margin = new Padding(0, 0, 0, 10) };
            // The notice sits above the tabs, beside the home status, so it shows on every tab.
            var top = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0) };
            top.Controls.Add(homeStatus);
            updateRow = new FlowLayoutPanel { AutoSize = true, Visible = false, Margin = new Padding(0, 0, 0, 6) };
            updateLabel = new Label { AutoSize = true, Margin = new Padding(0, 6, 8, 0), Font = new Font(Font, FontStyle.Bold) };
            updateButton = new Button { Text = "업데이트", AutoSize = true, Margin = new Padding(0) };
            updateRow.Controls.Add(updateLabel);
            updateRow.Controls.Add(updateButton);
            layout.Controls.Add(top, 0, 0);
            top.FlowDirection = FlowDirection.TopDown;
            top.Controls.Add(updateRow);
            tabs = new TabControl { Dock = DockStyle.Fill };
            layout.Controls.Add(tabs, 0, 1);
            commands = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 6, 0, 4) };
            layout.Controls.Add(commands, 0, 2);
            status = new Label { AutoSize = true, Text = "준비", Margin = new Padding(4, 8, 12, 0) };
            commands.Controls.Add(status);
            installPreview = new Button { Text = "설치 미리보기", AutoSize = true };
            commands.Controls.Add(installPreview);
            apply = new Button { AutoSize = true, Text = InstallIdle, Enabled = false };
            commands.Controls.Add(apply);
            openNewApp = new Button { AutoSize = true, Text = "새 앱 열기", Visible = false };
            commands.Controls.Add(openNewApp);
            openNewApp.Click += (s, e) => { if (Busy) return; NextApp = newAppPath; Close(); };
            log = new TextBox
            {
                Dock = DockStyle.Fill, ReadOnly = true, Multiline = true, ScrollBars = ScrollBars.Vertical,
                BackColor = SystemColors.Window, AccessibleName = "실행 결과와 상세 로그"
            };
            layout.Controls.Add(log, 0, 3);

            var previous = engine.PreviousChoice();

            // Install tab
            var install = Page("설치");
            Heading(install, "AI CLI 하네스");
            AddText(install, "Claude Code, Codex, Antigravity CLI에 공통 규칙과 안전 훅을 설치해 한글 파일 깨짐과 위험한 Git 작업을 줄입니다.");
            Heading(install, "필수 프로그램");
            nodeStatus = AddText(install, "");
            clientStatus = AddText(install, "");
            nodeSetup = Box(install, "Node.js LTS 자동 설치 (인터넷 사용)", false);
            claudeSetup = Box(install, "Claude Code 자동 설치 (인터넷 사용)", false);
            setupHelp = AddText(install, "직접 설치하려면 nodejs.org 또는 claude.com/claude-code에서 설치 후 앱을 다시 여세요.");
            Heading(install, "하네스가 적용할 규칙");
            profile = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 425, AccessibleName = "작업 규칙" };
            profile.Items.AddRange(new object[] { "일반 사용자 · 계획 확인과 원본 보호", "개발자 · Git, 인코딩, 테스트 규칙 추가" });
            profile.SelectedIndex = previous.Rules == "dev" ? 1 : 0;
            install.Controls.Add(profile);
            var domains = new[]
            {
                new[] { "office", "엑셀·워드·한글" }, new[] { "writing", "문서 작성·번역" },
                new[] { "web", "웹·데이터베이스" }, new[] { "data", "데이터 분석" },
                new[] { "unity", "Unity" }, new[] { "meeting", "긴 작업 중간 점검" }, new[] { "autonomous", "자율형 · 개발자 전용" }
            };
            domainOrder = domains.Select(d => d[0]).ToArray();
            var domainRow = Row(install);
            foreach (var domain in domains) blockBoxes[domain[0]] = Box(domainRow, domain[1], previous.Blocks.Contains(domain[0]));
            plannedRules = AddText(install, "");
            meetingTouched = !previous.Fresh;
            blockBoxes["meeting"].Click += (s, e) => meetingTouched = true;
            profile.SelectedIndexChanged += (s, e) => { if (profile.SelectedIndex == 1 && !meetingTouched) blockBoxes["meeting"].Checked = true; };
            strict = Box(install, "엄격 모드 · Claude의 비밀 파일 읽기와 강제 push 등 차단", previous.Strict);
            keep = Box(install, "기존 CLAUDE.md의 개인 규칙을 계속 적용", true);
            startMenu = Box(install, "시작 메뉴에 바로가기 만들기", previous.StartMenuShortcut);
            desktopLink = Box(install, "바탕화면에 바로가기 만들기", previous.DesktopShortcut);
            Heading(install, "선택 플러그인");
            AddText(install, "선택한 플러그인은 Claude Code와 Codex에 다운로드합니다. Antigravity CLI(agy)에는 공통 규칙과 안전 훅만 적용합니다.");
            var pluginRow = Row(install);
            Func<string, bool> pluginOn = name => !previous.NoPlugins && (previous.Plugins.Length == 0 || previous.Plugins.Contains(name));
            caveman = Box(pluginRow, "caveman · 짧은 답변", pluginOn("caveman"));
            ponytail = Box(pluginRow, "ponytail · 필요한 만큼만 코드 변경", pluginOn("ponytail"));
            pstack = Box(pluginRow, "pstack · 작업 절차 스킬 (개발자 기본, 자율형은 항상)", previous.Pstack);
            pstackTouched = !previous.Fresh;
            pstack.Click += (s, e) => pstackTouched = true;
            Heading(install, "설치 방법");
            AddText(install, "1. 아래 '설치 미리보기'를 눌러 바뀔 내용을 확인합니다.\n2. 버튼이 '설치 적용'으로 바뀌면 눌러 설치합니다. 위 선택을 바꾸면 미리보기를 다시 해야 합니다.");
            // Autonomous and pstack are developer-only; dev starts with pstack on (until touched); autonomous always locks it on and drops the automatic meeting.
            Action syncDev = () =>
            {
                bool dev = profile.SelectedIndex == 1;
                var auto = blockBoxes["autonomous"];
                auto.Enabled = dev; if (!dev) auto.Checked = false;
                if (auto.Checked || (dev && !pstackTouched)) pstack.Checked = true;
                pstack.Enabled = dev && !auto.Checked; if (!dev) pstack.Checked = false;
            };
            syncDev();
            profile.SelectedIndexChanged += (s, e) => syncDev();
            blockBoxes["autonomous"].CheckedChanged += (s, e) => syncDev();
            blockBoxes["autonomous"].Click += (s, e) => { if (blockBoxes["autonomous"].Checked && !meetingTouched) blockBoxes["meeting"].Checked = false; };

            // Check tab
            var check = Page("점검");
            AddText(check, "개인 규칙을 각 CLI에 반영하고, 훅 등록 상태와 경고를 확인합니다.");

            // Guard tab
            var guard = Page("안전장치");
            AddText(guard, "공통 훅과 설치한 분야의 훅을 표시합니다. 체크를 풀고 저장하면 해당 훅이 꺼집니다.");
            ruleTabs = new TabControl { Width = 625, Height = 230, AccessibleName = "안전장치 분류" };
            guard.Controls.Add(ruleTabs);
            foldersPanel = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.TopDown, WrapContents = false };
            guard.Controls.Add(foldersPanel);
            AddText(foldersPanel, "원본 폴더를 등록하면 그 안의 기존 데이터·Office 파일에 쓰기 전에 확인합니다.");
            foldersList = new ListBox { Width = 625, Height = 64, HorizontalScrollbar = true, AccessibleName = "등록된 원본 보호 폴더" };
            foldersPanel.Controls.Add(foldersList);
            FolderButtons = Row(foldersPanel);
            AddButton(FolderButtons, "원본 폴더 추가", AddFolder);
            AddButton(FolderButtons, "선택한 폴더 등록 해제", () => { if (foldersList.SelectedIndex >= 0) foldersList.Items.RemoveAt(foldersList.SelectedIndex); });

            // Recovery tab
            var recovery = Page("복구·제거");
            AddText(recovery, "설치 이전 상태로 되돌릴 백업");
            backups = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 300, AccessibleName = "설치 백업" };
            recovery.Controls.Add(backups);

            AddButton(check, "점검 및 동기화", () => Start(HarnessAction.Check, new Hashtable { { "NoUpdateCheck", true } }, "점검", false));
            AddButton(guard, "안전장치 설정 저장", SaveGuard);
            firstRecoveryButton = AddButton(recovery, "선택한 백업 미리보기", () =>
            {
                if (backups.SelectedItem == null) { status.Text = "되돌릴 설치 백업이 없습니다."; return; }
                Start(HarnessAction.Restore, new Hashtable { { "BackupName", (string)backups.SelectedItem }, { "Yes", true } }, "복구", true);
            });
            AddButton(recovery, "하네스 제거 미리보기", () => Start(HarnessAction.Uninstall, new Hashtable { { "Yes", true } }, "제거", true));

            tabs.SelectedIndexChanged += (s, e) => { ClearPreview(); installPreview.Visible = tabs.SelectedIndex == 0; };
            profile.SelectedIndexChanged += (s, e) => ClearPreview();
            foreach (var box in blockBoxes.Values.Concat(new[] { strict, keep, startMenu, desktopLink, caveman, ponytail, pstack }))
                box.CheckedChanged += (s, e) => { ClearPreview(); RefreshPlannedRules(); };
            nodeSetup.CheckedChanged += (s, e) => { ClearPreview(); RefreshPrerequisites(); };
            claudeSetup.CheckedChanged += (s, e) => { ClearPreview(); RefreshPrerequisites(); };
            backups.SelectedIndexChanged += (s, e) => ClearPreview();
            apply.Click += (s, e) =>
            {
                var next = PendingJob;
                if (next != null && MessageBox.Show(this, "미리보기에 표시된 변경을 적용할까요?", next.Title,
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
                    Start(next.Action, next.Arguments, next.Title, false);
            };
            installPreview.Click += (s, e) => PreviewInstall();
            updateButton.Click += (s, e) =>
            {
                if (Busy) return;
                if (MessageBox.Show(this, "새 버전 v" + newVersion + "을 받아 설치할까요?\n이전 설치 선택은 그대로 유지됩니다.", "업데이트",
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
                    Start(HarnessAction.Update, new Hashtable { { "Yes", true }, { "Expect", "v" + newVersion } }, "업데이트", false);
            };
            Load += (s, e) => Task.Run(() =>
            {
                try
                {
                    string line = UpdateCheck.InstalledLine(engine.Home);
                    string found = UpdateCheck.UpdateNotice(line, UpdateCheck.LatestTag());
                    if (found == null) return;
                    BeginInvoke((Action)(() =>
                    {
                        if (installChanged) return;
                        newVersion = found;
                        updateLabel.Text = "새 버전 v" + found + "이 있습니다 (설치된 버전 v" + Regex.Match(line, @"v(\d+\.\d+\.\d+)").Groups[1].Value + ")";
                        updateRow.Visible = true;
                    }));
                }
                catch (Exception) { }
            });
            FormClosing += (s, e) => { if (Busy) e.Cancel = true; };

            RefreshSettings();
        }

        public void ClickFirstRecoveryButton() { firstRecoveryButton.PerformClick(); }
        public void SelectRecoveryTab() { tabs.SelectedIndex = 3; }

        private FlowLayoutPanel Page(string title)
        {
            var page = new TabPage { Text = title };
            var body = new FlowLayoutPanel
            {
                Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, Padding = new Padding(12)
            };
            page.Controls.Add(body);
            tabs.TabPages.Add(page);
            return body;
        }

        private static Label AddText(Control page, string content)
        {
            var label = new Label { Text = content, AutoSize = true, MaximumSize = new Size(610, 0) };
            page.Controls.Add(label);
            return label;
        }

        private void Heading(Control page, string content)
        {
            var label = AddText(page, content);
            label.Font = new Font(Font, FontStyle.Bold);
            label.Margin = new Padding(3, 8, 3, 0);
        }

        private static FlowLayoutPanel Row(Control page)
        {
            var row = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 0, 0, 3) };
            page.Controls.Add(row);
            return row;
        }

        private static CheckBox Box(Control page, string content, bool isChecked)
        {
            var box = new CheckBox { Text = content, AutoSize = true, Checked = isChecked };
            page.Controls.Add(box);
            return box;
        }

        private static Button AddButton(Control page, string content, Action click)
        {
            var button = new Button { Text = content, AutoSize = true, Margin = new Padding(3, 8, 3, 3) };
            button.Click += (s, e) => click();
            page.Controls.Add(button);
            return button;
        }

        private void AddFolder()
        {
            try
            {
                string selected = FolderPicker.Show(Handle, "보호할 원본 폴더 선택");
                if (string.IsNullOrEmpty(selected)) return;
                if (!Regex.IsMatch(selected, @"^[A-Za-z]:[\\/]")) { status.Text = "이 PC의 폴더를 선택하세요."; return; }
                string folder = Path.GetFullPath(selected);
                if (!foldersList.Items.Contains(folder)) foldersList.Items.Add(folder);
                foldersList.SelectedItem = folder;
            }
            catch (Exception error)
            {
                status.Text = "폴더 선택 창을 열지 못했습니다.";
                log.Text = error.Message;
            }
        }

        private void SaveGuard()
        {
            var off = new List<string>();
            var on = new List<string>();
            foreach (var rule in Rules)
            {
                bool enabled = RuleBoxes[rule.Name].Checked;
                if (enabled && !rule.Enabled) on.Add(rule.Name);
                else if (!enabled && rule.Enabled) off.Add(rule.Name);
            }
            var args = new Hashtable { { "Off", string.Join(",", off) }, { "On", string.Join(",", on) } };
            string selection = FolderText;
            if (foldersPanel.Visible && selection != SavedFolders) args["ProtectedFolders"] = selection;
            if (off.Count == 0 && on.Count == 0 && !args.ContainsKey("ProtectedFolders")) { status.Text = "저장할 변경이 없습니다."; return; }
            if (off.Count > 0 && MessageBox.Show(this, "선택한 보호를 끕니다. 계속할까요?" + Environment.NewLine + string.Join(", ", off),
                "안전장치 설정", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
            Start(HarnessAction.Guard, args, "안전장치 설정", false);
        }

        private void PreviewInstall()
        {
            var selected = new List<string>();
            if (caveman.Checked) selected.Add("caveman");
            if (ponytail.Checked) selected.Add("ponytail");
            string rules = profile.SelectedIndex == 1 ? "dev" : "basic";
            bool withPstack = pstack.Checked && rules != "basic";
            var blocks = domainOrder.Where(d => blockBoxes[d].Checked).ToArray();
            var args = engine.InstallArgs(rules, blocks, strict.Checked, !(selected.Count > 0 || withPstack), withPstack, startMenu.Checked, desktopLink.Checked);
            args["Yes"] = true;
            args["KeepExistingRules"] = keep.Checked;
            args["Plugins"] = string.Join(",", selected);
            args["SkipPrerequisiteInstall"] = true;
            args["InstallMissingNode"] = nodeSetup.Visible && nodeSetup.Checked;
            args["InstallMissingClaude"] = claudeSetup.Visible && claudeSetup.Checked;
            Start(HarnessAction.Install, args, "설치", true);
        }

        private void RefreshPrerequisites()
        {
            bool hasNode = engine.HasCommand("node");
            var found = engine.Clients();
            var clients = new[] { new[] { "claude", "Claude" }, new[] { "codex", "Codex" }, new[] { "agy", "Antigravity CLI" } }
                .Where(c => found.ContainsKey(c[0]) && found[c[0]]).Select(c => c[1]).ToArray();
            bool winget = engine.HasCommand("winget");
            nodeStatus.Text = hasNode ? "Node.js 감지됨 · 안전 훅과 설정 병합에 필요합니다." : "Node.js 필요 · 안전 훅과 설정 병합에 사용합니다.";
            clientStatus.Text = clients.Length > 0 ? "지원 도구 감지됨 · " + string.Join(", ", clients) : "Claude Code, Codex, Antigravity CLI 중 하나를 설치해야 합니다.";
            nodeSetup.Visible = !hasNode && winget;
            claudeSetup.Visible = clients.Length == 0 && winget;
            setupHelp.Visible = !hasNode || clients.Length == 0;
            installPreview.Enabled = (hasNode || (winget && nodeSetup.Checked)) && (clients.Length > 0 || (winget && claudeSetup.Checked));
        }

        private void RefreshPlannedRules()
        {
            var draft = AllRules.Where(r => !string.IsNullOrEmpty(r.Domain) && blockBoxes.ContainsKey(r.Domain) && blockBoxes[r.Domain].Checked).ToList();
            int common = AllRules.Count(r => string.IsNullOrEmpty(r.Domain));
            plannedRules.Text = "적용 예정 · 공통 " + common + "개";
            if (draft.Count > 0) plannedRules.Text += " + " + string.Join(", ", draft.Select(r => r.Title));
        }

        public void RefreshSettings()
        {
            RefreshPrerequisites();
            string baseFile = Path.Combine(engine.Home, @".claude\CLAUDE.base.md");
            string installed = "설치 기록 없음";
            if (File.Exists(baseFile))
            {
                string stamp = File.ReadAllText(baseFile).Split(new[] { "\r\n", "\n" }, 2, StringSplitOptions.None)[0];
                var match = Regex.Match(stamp, @"^<!-- ai-cli-harness (\S+)");
                installed = match.Success ? "설치 " + match.Groups[1].Value : "설치 버전 확인 필요";
            }
            homeStatus.Text = installed + "   |   패키지 v" + version;
            var selectedBackup = backups.SelectedItem;
            backups.Items.Clear();
            string backupDir = Path.Combine(engine.Home, @".claude\backups");
            if (Directory.Exists(backupDir))
            {
                foreach (var name in Directory.GetDirectories(backupDir, "harness-install-*").Select(Path.GetFileName)
                    .OrderByDescending(n => n, StringComparer.OrdinalIgnoreCase))
                    if (Regex.IsMatch(name, @"^harness-install-\d{8}-\d{6}(?:-\d+)?$")) backups.Items.Add(name);
            }
            if (backups.Items.Count > 0)
                backups.SelectedIndex = Math.Max(0, selectedBackup == null ? 0 : backups.Items.IndexOf(selectedBackup));

            int selectedGroup = ruleTabs.SelectedIndex;
            while (ruleTabs.TabPages.Count > 0) ruleTabs.TabPages[0].Dispose();
            RuleBoxes = new Dictionary<string, CheckBox>();
            var all = engine.Rules();
            if (all == null)
            {
                status.Text = "안전장치 설정 확인 필요";
                log.AppendText(Environment.NewLine + "harness-local.json을 읽을 수 없습니다. 파일 내용을 확인하세요.");
                all = new List<Rule>();
            }
            AllRules = all;
            var choice = engine.PreviousChoice();
            InstalledDomains = choice.Blocks;
            if (!choice.Fresh && !File.Exists(Path.Combine(engine.Home, @".claude\harness-blocks.json"))) InstalledDomains = new[] { "unity" };
            Rules = AllRules.Where(r => string.IsNullOrEmpty(r.Domain) || InstalledDomains.Contains(r.Domain)).ToList();
            SavedFolders = AllRules.Count > 0 ? string.Join(Environment.NewLine, AllRules[0].ProtectedFolders) : "";
            foldersList.Items.Clear();
            if (SavedFolders.Length > 0) foldersList.Items.AddRange(AllRules[0].ProtectedFolders);
            foldersPanel.Visible = InstalledDomains.Contains("data") || InstalledDomains.Contains("office");
            RefreshPlannedRules();
            foreach (var group in Rules.GroupBy(r => r.Group))
            {
                var page = new TabPage { Text = group.Key };
                var panel = new FlowLayoutPanel
                {
                    Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, Padding = new Padding(6)
                };
                page.Controls.Add(panel);
                ruleTabs.TabPages.Add(page);
                foreach (var rule in group)
                {
                    string hint = rule.Hint ? " · 일만 방해한다면 꺼도 됩니다" : "";
                    RuleBoxes[rule.Name] = Box(panel, string.Format("{0} · 최근 7일 {1}회{2}", rule.Title, rule.Recent, hint), rule.Enabled);
                    AddText(panel, rule.Description);
                }
            }
            if (selectedGroup >= 0 && selectedGroup < ruleTabs.TabPages.Count) ruleTabs.SelectedIndex = selectedGroup;
        }

        // On the install tab the install button stays visible, disabled until a preview, so first-time users can find it.
        private const string InstallIdle = "설치 (먼저 미리보기)";
        private void ClearPreview()
        {
            PendingJob = null;
            // -1 while the window is being built: checkbox setup fires this before the tab control has a selection.
            apply.Visible = tabs.SelectedIndex <= 0;
            apply.Enabled = false;
            apply.Text = InstallIdle;
        }

        // The script runs on a worker thread; the UI stays disabled until the result is marshalled back.
        private void Start(HarnessAction action, Hashtable arguments, string title, bool preview)
        {
            if (Busy) return;
            ClearPreview();
            apply.Visible = false;
            Busy = true;
            status.Text = preview ? title + " 미리보기 준비 중…" : title + " 중…";
            log.Clear();
            installPreview.Enabled = false;
            tabs.Enabled = false;
            Task.Run(() =>
            {
                RunResult result;
                try { result = engine.Run(action, arguments, preview); }
                catch (Exception error) { result = new RunResult { Code = 1, Errors = error.Message }; }
                BeginInvoke((Action)(() => Finish(action, arguments, title, preview, result)));
            });
        }

        private void Finish(HarnessAction action, Hashtable arguments, string title, bool preview, RunResult result)
        {
            try
            {
                log.Text = (result.Output.TrimEnd() + Environment.NewLine + result.Errors.TrimEnd()).Trim();
                if (result.Code != 0) status.Text = title + " 실패 (종료 코드 " + result.Code + ")";
                else if (preview)
                {
                    status.Text = "변경 내용을 읽고 적용을 확인하세요.";
                    apply.Text = title + " 적용";
                    PendingJob = new Pending { Action = action, Arguments = arguments, Title = title };
                    apply.Visible = true;
                    apply.Enabled = true;
                }
                else if (engine.Attention(result.Output, result.Errors)) status.Text = title + " · 확인 필요";
                else status.Text = title + " 완료";
                if (result.Code == 0 && !preview && action != HarnessAction.Check)
                {
                    installChanged = true;
                    updateRow.Visible = false;
                    if (action == HarnessAction.Install && (Flag(arguments, "InstallMissingNode") || Flag(arguments, "InstallMissingClaude")))
                        Environment.SetEnvironmentVariable("Path", Environment.GetEnvironmentVariable("Path") + ";" +
                            Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.Machine) + ";" +
                            Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.User));
                    RefreshSettings();
                }
                if (action == HarnessAction.Update && result.Code == 0 && !result.Output.Contains("이미 최신"))
                {
                    string newApp = NewAppPath(result.Output);
                    if (newApp != null)
                    {
                        log.AppendText(Environment.NewLine + Environment.NewLine + "새 앱이 준비됐습니다. 지금 열린 이 창은 이전 버전이니 [새 앱 열기]를 누르세요.");
                        newAppPath = newApp;
                        openNewApp.Visible = true;
                    }
                    else
                        log.AppendText(Environment.NewLine + Environment.NewLine + "새 앱은 " + Path.Combine(engine.Home, @".claude\harness-package") +
                            @"\<버전>\...\AI-CLI-Harness.exe 에 있습니다. 지금 열린 이 창은 이전 버전이니 닫고 새 앱을 여세요.");
                }
                if (action == HarnessAction.Install && !preview)
                {
                    string message = result.Code != 0 ? "설치하지 못했습니다. 아래 로그에서 원인을 확인하세요."
                        : status.Text.EndsWith("확인 필요") ? "설치는 끝났지만 확인할 경고가 있습니다. 아래 로그를 확인하세요."
                        : "설치를 마쳤습니다.\n열려 있는 Claude, Codex, agy 창을 모두 닫고 다시 열어야 적용됩니다.\n자세한 안내는 아래 로그 끝의 '이제 할 일'을 보세요.";
                    MessageBox.Show(this, message, "설치", MessageBoxButtons.OK,
                        result.Code != 0 ? MessageBoxIcon.Error : status.Text.EndsWith("확인 필요") ? MessageBoxIcon.Warning : MessageBoxIcon.Information);
                }
            }
            catch (Exception error)
            {
                status.Text = title + " · 확인 필요";
                log.AppendText(Environment.NewLine + error.Message);
            }
            finally
            {
                Busy = false;
                tabs.Enabled = true;
                if (PendingJob == null) apply.Visible = tabs.SelectedIndex <= 0;
                try { RefreshPrerequisites(); } catch (Exception) { }
            }
        }

        private static bool Flag(Hashtable table, string key) { return table[key] is bool && (bool)table[key]; }
    }

    internal static class Program
    {
        private static StreamWriter Utf8(Stream stream) { return new StreamWriter(stream, new UTF8Encoding(false)) { AutoFlush = true }; }

        // A GUI exe has no console, so diagnostics go to the redirected standard streams.
        private static int Job(Engine engine)
        {
            var stdout = Utf8(Console.OpenStandardOutput());
            var stderr = Utf8(Console.OpenStandardError());
            try
            {
                var request = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(Environment.GetEnvironmentVariable("AI_CLI_HARNESS_JOB"));
                HarnessAction action;
                if (!Enum.TryParse((string)request["Action"], out action) || !Enum.IsDefined(typeof(HarnessAction), action)) throw new InvalidOperationException("Unknown app action.");
                var arguments = new Hashtable();
                object options;
                if (request.TryGetValue("Arguments", out options) && options is Dictionary<string, object>)
                    foreach (var pair in (Dictionary<string, object>)options) arguments[pair.Key] = pair.Value;
                if (request.ContainsKey("HomeDir") && request["HomeDir"] != null) engine = new Engine(engine.Root, (string)request["HomeDir"]);
                var result = engine.Run(action, arguments, false);
                stdout.Write(result.Output);
                stderr.Write(result.Errors);
                return result.Code;
            }
            catch (Exception error)
            {
                stderr.WriteLine(error.Message);
                return 1;
            }
        }

        private static int SelfTest(Engine engine)
        {
            var stdout = Utf8(Console.OpenStandardOutput());
            int failed = 0;
            Action<bool, string> check = (passed, label) => { stdout.WriteLine((passed ? "OK " : "FAIL ") + label); if (!passed) failed++; };
            try
            {
                string version = File.ReadAllText(Path.Combine(engine.Root, "VERSION")).Trim();
                using (var form = new HarnessForm(engine, version))
                {
                    check(UpdateCheck.UpdateNotice("<!-- ai-cli-harness v1.21.0 rules=dev", "v1.22.0") == "1.22.0", "UpdateNotice: newer tag shows notice");
                    check(UpdateCheck.UpdateNotice("<!-- ai-cli-harness v1.21.0 rules=dev", "v1.21.0") == null
                        && UpdateCheck.UpdateNotice("<!-- ai-cli-harness v1.21.0 rules=dev", "v1.9.0") == null
                        && UpdateCheck.UpdateNotice("<!-- ai-cli-harness v1.21.0 rules=dev", "latest") == null
                        && UpdateCheck.UpdateNotice("# no marker", "v9.0.0") == null
                        && UpdateCheck.UpdateNotice(null, "v9.0.0") == null
                        && UpdateCheck.UpdateNotice("<!-- ai-cli-harness v1.21.0", null) == null, "UpdateNotice: equal, older, garbage or missing gives no notice");
                    check(FolderPicker.SupportsFolderMode(), "folder picker supports folder mode");
                    check(form.tabs.TabPages.Count == 4 && form.tabs.TabPages.Cast<TabPage>().All(p => p.Controls.Count > 0), "4 populated tabs");
                    check(form.ruleTabs.TabPages.Count == 4 && form.RuleBoxes.Count == form.Rules.Count, "4 rule tabs, one box per installed rule");
                    check(form.AllRules.All(r => form.RuleBoxes.ContainsKey(r.Name) == (string.IsNullOrEmpty(r.Domain) || form.InstalledDomains.Contains(r.Domain))), "rule boxes match installed domains");
                    check(form.FolderText == form.SavedFolders && form.FolderButtons.Controls.Count == 2, "folders list matches saved folders");
                    form.ShowInTaskbar = false;
                    form.Opacity = 0;
                    form.Show();
                    // A read-only restore preview exercises the button, the worker thread and the result display.
                    if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AI_CLI_HARNESS_LATEST_TAG")) && UpdateCheck.InstalledLine(engine.Home) != null)
                    {
                        var wait = System.Diagnostics.Stopwatch.StartNew();
                        while (!form.UpdateNoticeVisible && wait.Elapsed.TotalSeconds < 5) { Application.DoEvents(); Thread.Sleep(20); }
                        check(form.UpdateNoticeVisible && form.UpdateNoticeText.Contains("새 버전") && form.updateButton.Visible, "update notice and button shown for a newer tag");
                    }
                    form.SelectRecoveryTab();
                    form.ClickFirstRecoveryButton();
                    var backups = Directory.Exists(Path.Combine(engine.Home, @".claude\backups"))
                        && Directory.GetDirectories(Path.Combine(engine.Home, @".claude\backups"), "harness-install-*").Length > 0;
                    if (backups)
                    {
                        var timeout = System.Diagnostics.Stopwatch.StartNew();
                        while (form.Busy && timeout.Elapsed.TotalSeconds < 15) { Application.DoEvents(); Thread.Sleep(20); }
                        bool ok = !form.Busy && form.PendingJob != null && form.apply.Visible;
                        check(ok, "restore preview shown with apply button");
                        if (!ok) stdout.WriteLine(form.StatusText + Environment.NewLine + form.LogText);
                    }
                    else check(form.StatusText == "되돌릴 설치 백업이 없습니다.", "no backup message");
                }
            }
            catch (Exception error) { check(false, "self-test crashed: " + error); }
            return failed == 0 ? 0 : 1;
        }

        [STAThread]
        private static int Main(string[] args)
        {
            // PowerShell decodes native output (node, npx) with Console.OutputEncoding, which is the OEM code page here
            // and garbles UTF-8 (Korean, emoji). The setter throws IOException without a console, so set its backing field.
            // shortcut: private field of .NET Framework 4.x (frozen); if it is ever missing, output garbles again instead of failing.
            var utf8 = new UTF8Encoding(false);
            try { Console.OutputEncoding = utf8; }
            catch (IOException)
            {
                var field = typeof(Console).GetField("_outputEncoding", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static);
                if (field != null) field.SetValue(null, utf8);
            }
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string mode = null;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--home" && i + 1 < args.Length) home = args[++i];
                else if ((args[i] == "--self-test" || args[i] == "--job") && mode == null) mode = args[i];
                else return 2;
            }
            string root = Engine.FindRoot();
            if (root == null)
            {
                string message = "tools\\install-checks.ps1을 찾을 수 없습니다. EXE를 하네스 폴더에 두세요.";
                if (mode == null) MessageBox.Show(message, "AI CLI 하네스"); else Utf8(Console.OpenStandardError()).WriteLine(message);
                return 2;
            }
            var engine = new Engine(root, home);
            if (mode == "--job") return Job(engine);
            if (mode == "--self-test") return SelfTest(engine);

            bool firstInstance;
            int code;
            using (var instance = new Mutex(true, @"Local\AI-CLI-Harness", out firstInstance))
            {
                if (!firstInstance) { MessageBox.Show("이미 앱이 열려 있습니다.", "AI CLI 하네스"); return 1; }
                try
                {
                    Application.EnableVisualStyles();
                    Application.Run(new HarnessForm(engine, File.ReadAllText(Path.Combine(root, "VERSION")).Trim()));
                    code = 0;
                }
                catch (Exception error)
                {
                    MessageBox.Show(error.Message, "AI CLI 하네스");
                    code = 1;
                }
            }
            if (HarnessForm.NextApp != null)
            {
                // The old version folder must not stay the new app's current directory: a later cleanup could not remove it.
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(HarnessForm.NextApp) { WorkingDirectory = Path.GetDirectoryName(HarnessForm.NextApp) }); }
                catch (Exception error) { MessageBox.Show(error.Message, "AI CLI 하네스"); }
            }
            return code;
        }
    }
}
