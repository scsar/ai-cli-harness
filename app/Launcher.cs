using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using System.Threading;

internal static class Launcher
{
    [STAThread]
    private static int Main(string[] args)
    {
        bool selfTest = args.Length == 1 && args[0] == "--self-test";
        if (args.Length != 0 && !selfTest) return 2;

        bool firstInstance;
        using (var instance = new Mutex(true, @"Local\AI-CLI-Harness", out firstInstance))
        {
            if (!firstInstance)
            {
                if (!selfTest) MessageBox.Show("이미 앱이 열려 있습니다.", "AI CLI 하네스");
                return 1;
            }

            string root = Path.GetFullPath(Path.GetTempPath());
            string folder = Path.Combine(root, "ai-cli-harness-" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(folder);
                using (var bundle = Assembly.GetExecutingAssembly().GetManifestResourceStream("Harness.zip"))
                using (var zip = new ZipArchive(bundle, ZipArchiveMode.Read))
                {
                    string prefix = folder + Path.DirectorySeparatorChar;
                    foreach (var entry in zip.Entries)
                    {
                        string target = Path.GetFullPath(Path.Combine(folder, entry.FullName));
                        if (!target.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("Invalid bundle path.");
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        entry.ExtractToFile(target);
                    }
                }

                var info = new ProcessStartInfo
                {
                    FileName = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
                    Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -STA -File \"" +
                        Path.Combine(folder, @"app\harness-manager.ps1") + "\"" + (selfTest ? " -SelfTest" : ""),
                    WorkingDirectory = folder,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                using (var process = Process.Start(info))
                {
                    process.WaitForExit();
                    if (process.ExitCode != 0 && !selfTest)
                        MessageBox.Show("앱을 열지 못했습니다. 종료 코드 " + process.ExitCode, "AI CLI 하네스");
                    return process.ExitCode;
                }
            }
            catch (Exception error)
            {
                if (!selfTest) MessageBox.Show(error.Message, "AI CLI 하네스");
                return 1;
            }
            finally
            {
                if (Directory.Exists(folder) && string.Equals(Path.GetDirectoryName(folder),
                    root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
                {
                    try { Directory.Delete(folder, true); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
                instance.ReleaseMutex();
            }
        }
    }
}
