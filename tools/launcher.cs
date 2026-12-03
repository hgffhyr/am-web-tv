using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

class AMTV
{
    const int PortApi = 3000;
    const int PortWeb = 8787;

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr hJob, int JobObjectInfoClass, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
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
    struct IO_COUNTERS
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    static IntPtr job = IntPtr.Zero;
    static string baseDir = "";
    static string logFile = "";

    static void Log(string s)
    {
        try
        {
            File.AppendAllText(logFile, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + s + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }

    static bool PortOpen(int port)
    {
        try
        {
            using (var c = new TcpClient())
            {
                IAsyncResult ar = c.BeginConnect("127.0.0.1", port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(300)) return false;
                c.EndConnect(ar);
                return true;
            }
        }
        catch { return false; }
    }

    static Process StartNode(string args, string tag)
    {
        var psi = new ProcessStartInfo();
        psi.FileName = Path.Combine(baseDir, "node.exe");
        psi.Arguments = args;
        psi.WorkingDirectory = baseDir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;

        var p = new Process();
        p.StartInfo = psi;

        string lf = Path.Combine(baseDir, "logs", tag + ".log");
        p.OutputDataReceived += delegate (object s, DataReceivedEventArgs e) { if (e.Data != null) LogOut(lf, e.Data); };
        p.ErrorDataReceived += delegate (object s, DataReceivedEventArgs e) { if (e.Data != null) LogOut(lf, e.Data); };

        p.Start();
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();

        if (job != IntPtr.Zero)
        {
            try { AssignProcessToJobObject(job, p.Handle); } catch { }
        }
        Log("spawned " + tag + " pid=" + p.Id);
        return p;
    }

    static void LogOut(string f, string line)
    {
        try { File.AppendAllText(f, line + Environment.NewLine, Encoding.UTF8); } catch { }
    }

    // 浏览器 profile 放用户目录，不写进程序文件夹（发布包干净，也方便放 U 盘/只读位置）
    static string ProfileDir()
    {
        string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AM-TV", "edge-profile");
        try { Directory.CreateDirectory(d); } catch { }
        return d;
    }
    // 打开 Aerial 主页（全屏 app 窗口，独立 profile，不去抢用户日常浏览器的窗口）
    static void OpenAerial()
    {
        string edge = null;
        string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
        string pf = Environment.GetEnvironmentVariable("ProgramFiles");
        string[] cands = new string[] {
            pf86 == null ? null : Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
            pf == null ? null : Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe")
        };
        foreach (string c in cands) if (c != null && File.Exists(c)) { edge = c; break; }

        if (edge == null)
        {
            Log("edge not found, use default browser");
            try { Process.Start("http://127.0.0.1:8787/"); } catch (Exception ex) { Log("open failed: " + ex.Message); }
            return;
        }

        var psi = new ProcessStartInfo();
        psi.FileName = edge;
        // kiosk 模式：真正的全屏壳，浏览器自己禁掉 F11 / 地址栏 / 标签栏，
        // 想退出只能走托盘，不会像 --app --start-fullscreen 那样被 F11 弹出全屏
        psi.Arguments = "--kiosk http://127.0.0.1:8787/"
            + " --edge-kiosk-type=fullscreen"
            + " --user-data-dir=\"" + ProfileDir() + "\""
            + " --start-maximized --window-size=1920,1080"
            + " --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required";
        psi.UseShellExecute = false;
        try { Process.Start(psi); Log("aerial window opened"); }
        catch (Exception ex)
        {
            Log("edge start failed: " + ex.Message);
            try { Process.Start("http://127.0.0.1:8787/"); } catch { }
        }
    }

    static void CloseOldWindow()
    {
        try
        {
            var psi = new ProcessStartInfo();
            psi.FileName = "powershell.exe";
            psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File \""
                + Path.Combine(baseDir, "tools", "close-aerial.ps1") + "\"";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            var p = Process.Start(psi);
            string o = p.StandardOutput.ReadToEnd();
            p.WaitForExit(8000);
            Log("close old window -> " + o.Trim());
        }
        catch (Exception ex) { Log("close old window failed: " + ex.Message); }
    }
    // 已经有 Aerial 窗口时，直接把它叫到前台，别开第二个
    static bool FocusExisting()
    {
        try
        {
            var psi = new ProcessStartInfo();
            psi.FileName = "powershell.exe";
            psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File \""
                + Path.Combine(baseDir, "tools", "aerial-window.ps1") + "\" -Action show";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            var p = Process.Start(psi);
            string o = p.StandardOutput.ReadToEnd();
            p.WaitForExit(6000);
            Log("focus existing -> " + o.Trim());
            return o.IndexOf("focused") >= 0;
        }
        catch (Exception ex) { Log("focus failed: " + ex.Message); return false; }
    }

    [STAThread]
    static void Main(string[] argv)
    {
        baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        Directory.CreateDirectory(Path.Combine(baseDir, "logs"));
        logFile = Path.Combine(baseDir, "logs", "launcher.log");
        Log("launcher start, dir=" + baseDir);

        if (!File.Exists(Path.Combine(baseDir, "node.exe")) || !File.Exists(Path.Combine(baseDir, "server.js")))
        {
            MessageBox.Show("没有找到 node.exe / server.js。\n请把整个 AM-TV 文件夹一起复制，不要只拷 exe。",
                "AM-TV", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        bool webAlready = PortOpen(PortWeb);

        // 整个进程树绑进 job：关掉托盘退出，node 子进程一起结束
        job = CreateJobObject(IntPtr.Zero, null);
        if (job != IntPtr.Zero)
        {
            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = 0x2000; // KILL_ON_JOB_CLOSE
            int len = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr pInfo = Marshal.AllocHGlobal(len);
            Marshal.StructureToPtr(info, pInfo, false);
            SetInformationJobObject(job, 9, pInfo, (uint)len);
            Marshal.FreeHGlobal(pInfo);
        }

        if (!PortOpen(PortApi))
            StartNode("\"" + Path.Combine(baseDir, "netease", "node_modules", "NeteaseCloudMusicApi", "app.js") + "\"", "api");
        else
            Log("api :3000 already running");

        if (!webAlready)
            StartNode("\"" + Path.Combine(baseDir, "server.js") + "\"", "server");
        else
            Log("web :8787 already running");

        for (int i = 0; i < 80 && !PortOpen(PortWeb); i++) Thread.Sleep(500);

        CloseOldWindow();
        OpenAerial();

        if (webAlready)
        {
            Log("second instance, page opened, exit");
            return;
        }

        var ni = new NotifyIcon();
        try { ni.Icon = new Icon(Path.Combine(baseDir, "app.ico")); }
        catch { ni.Icon = SystemIcons.Application; }
        ni.Text = "AM-TV 影音";
        ni.Visible = true;

        var menu = new ContextMenuStrip();
        menu.Items.Add("打开 Aerial 桌面", null, delegate { if (!FocusExisting()) OpenAerial(); });
        menu.Items.Add("打开数据目录", null, delegate { try { Process.Start("explorer.exe", baseDir); } catch { } });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出（停止服务）", null, delegate { ni.Visible = false; Application.Exit(); });
        ni.ContextMenuStrip = menu;
        ni.DoubleClick += delegate { if (!FocusExisting()) OpenAerial(); };

        Application.Run();
        Log("launcher exit");
    }
}
