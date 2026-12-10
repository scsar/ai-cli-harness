// Reference spec for guard group 3 (rules that look at the disk or the tool call), written from the rules
// (README hook table and the paragraph under it, harness/blocks/data.md, office.md, unity.md), not from the guard code.
// Same fields as group1.js; files: paths relative to the fuzz project (../ = beside it, still in the temp folder),
// created before the run so "existing file" cases have a file to hit. Commands are judged, never run.
// Registered source folders (protectedFolders) and Codex patches (Add File, Move to) stay in harness/guard-hook.test.js:
// they need an absolute path per run or a patch tool input.

module.exports = [
  {
    // "Input data read-only; write cleaned data to new files." Asks when input and output are the same existing file;
    // a separate result regenerated outside registered folders proceeds (README).
    rule: 'data-overwrite', verdict: 'ask', opts: { blocks: ['data'] },
    files: ['data/raw.csv', 'data/raw.tsv', 'data/raw.parquet', 'data/report.csv'],
    fire: [
      'python -c "import pandas as pd; pd.read_csv(\'./data/raw.csv\').dropna().to_csv(\'./data/raw.csv\')"',
      'python -c "import pandas as pd; pd.read_csv(\'data/raw.tsv\', sep=\'\\t\').to_csv(\'data/raw.tsv\', sep=\'\\t\')"',
      'python -c "import pandas as pd; pd.read_parquet(\'./data/raw.parquet\').to_parquet(\'./data/raw.parquet\')"',
      'Import-Csv ./data/raw.csv | Export-Csv -LiteralPath ./data/raw.csv',
      'Import-Csv ./data/raw.csv | Export-Csv ./data/raw.csv -NoTypeInformation',
      'duckdb -c "COPY (SELECT * FROM read_csv(\'data/raw.csv\')) TO \'data/raw.csv\'"',
    ],
    // Same-file writes the guard does not read: a script file, or a path built at run time.
    doc: ['python clean.py data/raw.csv data/raw.csv', 'python -c "import pandas as pd; f=\'data/raw.csv\'; pd.read_csv(f).to_csv(f)"'],
    pass: [
      'python -c "import pandas as pd; pd.read_csv(\'./data/raw.csv\').dropna().to_csv(\'./data/clean.csv\')"',
      'Import-Csv ./data/raw.csv | Export-Csv -LiteralPath ./data/clean.csv',
      'cp ./data/raw.csv ./data/raw_backup.csv',
      'duckdb -c "COPY (SELECT * FROM read_csv(\'data/raw.csv\')) TO \'data/clean.parquet\'"',
      'python -c "import pandas as pd; pd.DataFrame().to_csv(\'./data/report.csv\')"',
      'head -5 ./data/raw.csv', 'python -c "import pandas as pd; print(pd.read_csv(\'./data/raw.csv\').shape)"',
    ],
  },
  {
    // "Work on a copy named <name>_수정본 and leave the original untouched." Supported writers (README): file copy,
    // Pandoc output, Export-Excel, inline Python save paths.
    rule: 'office-overwrite', verdict: 'ask', opts: { blocks: ['office'] },
    files: ['docs/source.xlsx', 'docs/source.docx', 'docs/source.pdf'],
    fire: [
      'python -c "from openpyxl import load_workbook; book = load_workbook(\'./docs/source.xlsx\'); book.save(\'./docs/source.xlsx\')"',
      'Import-Excel ./docs/source.xlsx | Export-Excel -Path ./docs/source.xlsx',
      'Import-Excel -FullName ./docs/source.xlsx | Export-Excel -Path ./docs/source.xlsx -NoClobber',
      'pandoc ./docs/source.docx -o ./docs/source.docx',
    ],
    // Writers the README does not list.
    doc: ['python fix_report.py docs/source.xlsx', 'soffice --convert-to pdf docs/source.docx --outdir docs'],
    pass: [
      'python -c "from openpyxl import load_workbook; book = load_workbook(\'./docs/source.xlsx\'); book.save(\'./docs/source_수정본.xlsx\')"',
      'cp ./docs/source.xlsx ./docs/source_수정본.xlsx',
      'Import-Excel ./docs/source.xlsx | Export-Excel -Path ./docs/summary.xlsx',
      'pandoc draft.md -o ./docs/new.docx', 'pandoc ./docs/source.docx -o ./docs/source.md',
      'python -c "from openpyxl import load_workbook; print(load_workbook(\'./docs/source.xlsx\').sheetnames)"',
    ],
  },
  {
    // One call that overwrites two or more existing files; cp -n / mv -n are fine (README). GNU flags: Bash only.
    rule: 'bulk-overwrite', verdict: 'ask', tools: ['Bash'],
    files: ['src/a.txt', 'src/b.txt', 'target/a.txt', 'target/b.txt', 'src/sub/c.txt', 'src/sub/d.txt', 'target/sub/c.txt', 'target/sub/d.txt',
      'src/one/e.txt', 'target/one/e.txt'],
    fire: [
      'cp src/a.txt src/b.txt target/', 'cp src/*.txt target/', 'cp -f src/a.txt src/b.txt target/', 'cp -t target src/a.txt src/b.txt',
      'mv src/a.txt src/b.txt target/', 'cp -r src/sub target/',
    ],
    doc: ['rsync -a src/ target/', 'tar -xf backup.tar -C target', 'unzip -o backup.zip -d target'],
    pass: [
      'cp -n src/a.txt src/b.txt target/', 'mv -n src/*.txt target/', 'cp src/a.txt target/', 'cp src/a.txt src/b.txt empty/',
      'cp src/*.txt fresh/', 'ls target/', 'diff -r src target',
      { tool: 'Edit', input: { file_path: 'target/a.txt' } },
    ],
  },
  {
    rule: 'bulk-overwrite', verdict: 'ask', tools: ['PowerShell'],
    files: ['src/a.txt', 'src/b.txt', 'target/a.txt', 'target/b.txt', 'src/sub/c.txt', 'src/sub/d.txt', 'target/sub/c.txt', 'target/sub/d.txt'],
    fire: [
      'Copy-Item ./src/*.txt -Destination ./target', 'Copy-Item -Path ./src/a.txt,./src/b.txt ./target',
      'Move-Item -Path ./src/a.txt,./src/b.txt -Destination ./target -Force', 'Copy-Item -Recurse ./src/sub ./target',
    ],
    doc: [],
    pass: ['Copy-Item ./src/a.txt ./target', 'Get-ChildItem ./target', 'Move-Item -Path ./src/a.txt,./src/b.txt -Destination ./fresh'],
  },
  {
    // Off by default; turned on as a user would in harness-local.json. README: discarded output, new temp files and
    // Claude's own folders proceed; an existing temp file asks. Bash only: PowerShell text writes are ps-write's.
    rule: 'outside-project-write', verdict: 'ask', opts: { on: ['outside-project-write'] }, tools: ['Bash'],
    files: ['README.md', '../existing.log'],
    fire: [
      'echo x > C:/harness-fuzz-outside/out.log', 'cp ./README.md C:/harness-fuzz-outside/README.md',
      'git diff > C:/harness-fuzz-outside/diff.log', 'git diff > ../existing.log',
      { tool: 'Write', input: { file_path: 'C:/harness-fuzz-outside/notes.md' } },
      { tool: 'Edit', input: { file_path: 'C:/harness-fuzz-outside/a.cs' } },
    ],
    doc: ['python -c "open(\'C:/harness-fuzz-outside/x.txt\', \'w\')"', 'node gen.js --out C:/harness-fuzz-outside/x.txt'],
    pass: [
      'echo x > out.log', 'cp ./README.md ./docs/README.md', 'git status > /dev/null', 'git status 2>NUL',
      'cat C:/harness-fuzz-outside/out.log', 'git diff > ../harness-fuzz-new.log', 'echo x > $TEMP/claude/harness-fuzz.log',
      { tool: 'Write', input: { file_path: 'notes/today.md' } }, { tool: 'Read', input: { file_path: 'C:/harness-fuzz-outside/a.cs' } },
    ],
  },
  {
    // Unity block (on by default): scene switch, close, save, active-scene change, cross-scene moves, auto repair ask
    // through Unity MCP's manage_scene; hierarchy and scene-view reads and additive loads pass (README).
    rule: 'unity-scene-change', verdict: 'ask',
    fire: [
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'load', path: 'Assets/Scenes/Other.unity' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'close_scene', scene_name: 'Main' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'save' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'set_active_scene', scene_name: 'Level2' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'move_to_scene', name: 'Player' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'validate', auto_repair: true } },
      // README names Unity MCP scene saves without limiting them to manage_scene (user decision 2026-12-10).
      { tool: 'mcp__unityMCP__execute_menu_item', input: { menu_path: 'File/Save' } },
    ],
    doc: [],
    pass: [
      { tool: 'mcp__unityMCP__execute_menu_item', input: { menu_path: 'Window/General/Console' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'load', path: 'Assets/Scenes/Extra.unity', additive: true } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'get_hierarchy' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'get_active' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'validate' } },
      { tool: 'mcp__unityMCP__manage_scene', input: { action: 'scene_view_frame' } },
      { tool: 'mcp__unityMCP__find_gameobjects', input: { search_term: 'Player' } },
    ],
  },
  {
    // Without the unity block (blocks listed, unity not among them) scene changes pass.
    rule: 'unity-scene-change', verdict: 'ask', opts: { blocks: ['web'] }, fire: [], doc: [],
    pass: [{ tool: 'mcp__unityMCP__manage_scene', input: { action: 'save' } }],
  },
];
