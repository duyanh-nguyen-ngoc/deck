// Deck native system tray host.
// Compiled with .NET Framework 4 csc.exe /target:winexe — C# 5 syntax only.

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace DeckTray
{
    internal static class Native
    {
        [StructLayout(LayoutKind.Sequential)]
        internal struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        internal static extern IntPtr CreateJobObject(IntPtr attributes, string name);

        [DllImport("kernel32.dll", SetLastError = true)]
        internal static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint infoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        internal static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [DllImport("kernel32.dll", SetLastError = true)]
        internal static extern bool CloseHandle(IntPtr handle);
    }

    internal sealed class AgentJob : IDisposable
    {
        private const int JobObjectExtendedLimitInformation = 9;
        private const uint KillOnJobClose = 0x2000;

        private IntPtr handle = IntPtr.Zero;

        public void Create()
        {
            handle = Native.CreateJobObject(IntPtr.Zero, null);
            if (handle == IntPtr.Zero) return;

            Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = KillOnJobClose;

            int size = Marshal.SizeOf(typeof(Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr buffer = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(info, buffer, false);
                Native.SetInformationJobObject(handle, JobObjectExtendedLimitInformation, buffer, (uint)size);
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
            }
        }

        public void Assign(IntPtr processHandle)
        {
            if (handle != IntPtr.Zero) Native.AssignProcessToJobObject(handle, processHandle);
        }

        public void Dispose()
        {
            if (handle != IntPtr.Zero)
            {
                Native.CloseHandle(handle);
                handle = IntPtr.Zero;
            }
        }
    }

    internal sealed class PairDialog : Form
    {
        public PairDialog(string url, string pin)
        {
            Text = "Deck — Pair a phone";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            MaximizeBox = false;
            MinimizeBox = false;
            ClientSize = new Size(420, 175);

            Label pinLabel = new Label();
            pinLabel.Location = new Point(20, 20);
            pinLabel.Size = new Size(380, 24);
            pinLabel.Text = "PIN: " + pin;
            pinLabel.Font = new Font(FontFamily.GenericMonospace, 14, FontStyle.Bold);
            Controls.Add(pinLabel);

            Label urlLabel = new Label();
            urlLabel.Location = new Point(20, 55);
            urlLabel.Size = new Size(380, 40);
            urlLabel.Text = "Pairing URL: " + url;
            Controls.Add(urlLabel);

            Button copyButton = new Button();
            copyButton.Location = new Point(20, 115);
            copyButton.Size = new Size(120, 32);
            copyButton.Text = "Copy URL";
            copyButton.Click += delegate(object sender, EventArgs e)
            {
                try { Clipboard.SetText(url); } catch { }
            };
            Controls.Add(copyButton);

            Button manageButton = new Button();
            manageButton.Location = new Point(150, 115);
            manageButton.Size = new Size(120, 32);
            manageButton.Text = "Open Manage";
            manageButton.Click += delegate(object sender, EventArgs e)
            {
                TrayContext.OpenUrl("http://localhost:7420/manage/");
            };
            Controls.Add(manageButton);

            Button closeButton = new Button();
            closeButton.Location = new Point(280, 115);
            closeButton.Size = new Size(110, 32);
            closeButton.Text = "Close";
            closeButton.DialogResult = DialogResult.OK;
            Controls.Add(closeButton);
        }
    }

    internal sealed class TrayContext : ApplicationContext
    {
        private const string ManageUrl = "http://localhost:7420/manage/";
        private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        private readonly Mutex singleton;
        private readonly NotifyIcon icon;
        private readonly MenuItem statusItem;
        private readonly MenuItem startItem;
        private readonly MenuItem stopItem;
        private readonly MenuItem autostartItem;
        private readonly string root;
        private readonly string logDir;
        private readonly string logPath;
        private readonly object logLock = new object();

        private Process agent;
        private AgentJob job;

        public TrayContext(Mutex singletonMutex)
        {
            singleton = singletonMutex;

            string exe = Application.ExecutablePath;
            string distDir = Path.GetDirectoryName(exe);
            root = Directory.GetParent(distDir).FullName;
            logDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".deck", "logs");
            logPath = Path.Combine(logDir, "agent.log");

            icon = new NotifyIcon();
            icon.Icon = LoadIcon(root);
            icon.Visible = true;
            icon.DoubleClick += delegate(object sender, EventArgs e) { OpenUrl(ManageUrl); };

            statusItem = new MenuItem("Deck — Stopped");
            statusItem.Enabled = false;

            startItem = new MenuItem("Start Agent");
            startItem.Click += delegate(object sender, EventArgs e) { StartAgent(); };

            stopItem = new MenuItem("Stop Agent");
            stopItem.Click += delegate(object sender, EventArgs e) { StopAgent(); };

            autostartItem = new MenuItem("Start with Windows");
            autostartItem.Click += delegate(object sender, EventArgs e) { ToggleAutostart(); };

            MenuItem pairItem = new MenuItem("Pair a Phone…");
            pairItem.Click += delegate(object sender, EventArgs e) { ShowPairDialog(); };

            MenuItem manageItem = new MenuItem("Open Management UI");
            manageItem.Click += delegate(object sender, EventArgs e) { OpenUrl(ManageUrl); };

            MenuItem restartItem = new MenuItem("Restart Agent");
            restartItem.Click += delegate(object sender, EventArgs e) { StopAgent(); StartAgent(); };

            MenuItem logsItem = new MenuItem("Open Logs Folder");
            logsItem.Click += delegate(object sender, EventArgs e)
            {
                try { Process.Start("explorer.exe", logDir); } catch { }
            };

            MenuItem quitItem = new MenuItem("Quit");
            quitItem.Click += delegate(object sender, EventArgs e) { Quit(); };

            icon.ContextMenu = new ContextMenu(new MenuItem[]
            {
                statusItem,
                manageItem,
                pairItem,
                new MenuItem("-"),
                startItem,
                stopItem,
                restartItem,
                new MenuItem("-"),
                autostartItem,
                logsItem,
                new MenuItem("-"),
                quitItem
            });

            RefreshAutostartState();
            StartAgent();
        }

        private static Icon LoadIcon(string root)
        {
            string path = Path.Combine(root, "apps", "tray", "deck.ico");
            if (File.Exists(path))
            {
                try { return new Icon(path); } catch { }
            }
            return SystemIcons.Application;
        }

        public static void OpenUrl(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }

        private string FindNode()
        {
            string configured = Environment.GetEnvironmentVariable("DECK_NODE");
            if (!string.IsNullOrEmpty(configured) && File.Exists(configured)) return configured;

            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetEnvironmentVariable("WINDIR") ?? "C:\\Windows", "System32", "node.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i])) return candidates[i];
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH");
            if (!string.IsNullOrEmpty(pathEnv))
            {
                string[] folders = pathEnv.Split(Path.PathSeparator);
                for (int i = 0; i < folders.Length; i++)
                {
                    string candidate = Path.Combine(folders[i], "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
            }
            return "node.exe";
        }

        private void StartAgent()
        {
            if (agent != null && !agent.HasExited) { UpdateStatus(); return; }

            job = new AgentJob();
            job.Create();

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = FindNode();
            psi.Arguments = "\"" + Path.Combine(root, "apps", "agent", "src", "index.ts") + "\"";
            psi.WorkingDirectory = root;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            agent = new Process();
            agent.StartInfo = psi;
            agent.EnableRaisingEvents = true;
            agent.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { AppendLog("out: " + e.Data); };
            agent.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) { AppendLog("err: " + e.Data); };
            agent.Exited += delegate(object sender, EventArgs e) { UpdateStatus(); };

            try
            {
                agent.Start();
                job.Assign(agent.Handle);
                agent.BeginOutputReadLine();
                agent.BeginErrorReadLine();
                AppendLog("agent started (pid " + agent.Id + ")");
            }
            catch (Exception error)
            {
                AppendLog("agent start failed: " + error.Message);
            }

            UpdateStatus();
        }

        private void StopAgent()
        {
            Process current = agent;
            agent = null;

            if (current != null)
            {
                try
                {
                    if (!current.HasExited)
                    {
                        current.Kill();
                        current.WaitForExit(5000);
                    }
                }
                catch { }
                try { current.Dispose(); } catch { }
            }

            if (job != null)
            {
                job.Dispose();
                job = null;
            }

            UpdateStatus();
        }

        private void UpdateStatus()
        {
            bool running = agent != null;
            try { running = agent != null && !agent.HasExited; } catch { running = false; }

            statusItem.Text = running ? "Deck — Running (:7420)" : "Deck — Stopped";
            icon.Text = statusItem.Text;
            startItem.Enabled = !running;
            stopItem.Enabled = running;
        }

        private void AppendLog(string text)
        {
            if (string.IsNullOrEmpty(text)) return;
            lock (logLock)
            {
                try
                {
                    Directory.CreateDirectory(logDir);
                    FileInfo info = new FileInfo(logPath);
                    if (info.Exists && info.Length > 2 * 1024 * 1024)
                    {
                        string rotated = logPath + ".1";
                        if (File.Exists(rotated)) File.Delete(rotated);
                        File.Move(logPath, rotated);
                    }
                    File.AppendAllText(logPath, "[" + DateTime.Now.ToString("s") + "] " + text + Environment.NewLine, Encoding.UTF8);
                }
                catch { }
            }
        }

        private void ShowPairDialog()
        {
            string pin = "------";
            string url = "http://localhost:7420/manage/";

            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create("http://localhost:7420/api/hello");
                request.Headers["Host"] = "localhost:7420";
                request.Timeout = 3000;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                    {
                        string body = reader.ReadToEnd();
                        Match pinMatch = Regex.Match(body, "\"pin\"\\s*:\\s*\"(\\d{6})\"");
                        Match urlMatch = Regex.Match(body, "\"pairingUrl\"\\s*:\\s*\"([^\"]+)\"");
                        if (pinMatch.Success) pin = pinMatch.Groups[1].Value;
                        if (urlMatch.Success) url = urlMatch.Groups[1].Value;
                    }
                }
            }
            catch { }

            using (PairDialog dialog = new PairDialog(url, pin))
            {
                dialog.ShowDialog();
            }
        }

        private void ToggleAutostart()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey, true))
                {
                    if (key == null) return;
                    if (key.GetValue("Deck") == null)
                    {
                        key.SetValue("Deck", "\"" + Application.ExecutablePath + "\"");
                    }
                    else
                    {
                        key.DeleteValue("Deck", false);
                    }
                }
            }
            catch { }
            RefreshAutostartState();
        }

        private void RefreshAutostartState()
        {
            bool enabled = false;
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey, false))
                {
                    enabled = key != null && key.GetValue("Deck") != null;
                }
            }
            catch { }
            autostartItem.Checked = enabled;
        }

        private void Quit()
        {
            StopAgent();
            icon.Visible = false;
            icon.Dispose();
            if (singleton != null)
            {
                try { singleton.ReleaseMutex(); } catch { }
                try { singleton.Dispose(); } catch { }
            }
            ExitThread();
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            bool createdNew;
            Mutex mutex = new Mutex(true, "DeckTraySingleInstance", out createdNew);

            if (!createdNew)
            {
                TrayContext.OpenUrl("http://localhost:7420/manage/");
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new TrayContext(mutex));
        }
    }
}
