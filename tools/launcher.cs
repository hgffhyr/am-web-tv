using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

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

    /* ================= 输入模式：Windows / TV =================
       本分支（orange）默认 Windows：光标常显、鼠标可用、键盘恢复。
       Alt+2 在 Windows / TV 之间来回切（同一个键），Alt+1 仍是原来的调试模式。
       切换 = 写模式文件 + 重启自己，不做热切换：鼠标钩子、光标计数、WebView2
       注入的 __AM_MODE 都是"启动期一次性"的状态，热切必然互相污染。
       契约见 module_input_contract.md。 */
    static string inputMode = "windows";        /* 生效中的模式 */
    static bool restartedForMode = false;       /* 本次启动是"切模式"带起来的：直接进音乐 */

    static string ModeFilePath()
    {
        string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AM-TV");
        try { Directory.CreateDirectory(d); } catch { }
        return Path.Combine(d, "input-mode.txt");
    }
    static void SaveInputMode() { try { File.WriteAllText(ModeFilePath(), inputMode); } catch { } }
    static void LoadInputMode()
    {
        try
        {
            string f = ModeFilePath();
            string m = File.Exists(f) ? File.ReadAllText(f).Trim().ToLower() : "";
            if (m == "tv" || m == "windows") inputMode = m;
            else { inputMode = "windows"; SaveInputMode(); }   /* 首次运行：本分支默认 Windows */
        }
        catch { inputMode = "windows"; }
        Log("input mode = " + inputMode);
    }
    static bool IsWindowsMode() { return inputMode != "tv"; }

    /* 自己起的 node 子进程：切模式重启前要先把它们停掉，否则新进程接到的
       是旧实例的端口，旧实例一退 job 一关，新窗口立刻变白页 */
    static readonly List<Process> nodeProcs = new List<Process>();

    static void KillNodes()
    {
        foreach (var p in nodeProcs.ToArray())
        {
            try { if (p != null && !p.HasExited) p.Kill(); } catch { }
        }
        nodeProcs.Clear();
    }
    static void WaitPortsFree(int ms)
    {
        var sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < ms)
        {
            if (!PortOpen(PortWeb) && !PortOpen(PortApi)) return;
            Thread.Sleep(100);
        }
    }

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

    /* 8787 上的后端是不是 Orange 自己的：/json/ping 里带 app:"orange"。
       旧 TV 版（AppName=Aerial TV）也占 8787，蹭它的后端会导致页面是旧版、天气接口 404。 */
    static bool PingIsOrange()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + PortWeb + "/json/ping");
            req.Timeout = 1500;
            req.ReadWriteTimeout = 1500;
            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                string body = sr.ReadToEnd();
                return body.IndexOf("\"orange\"", StringComparison.OrdinalIgnoreCase) >= 0;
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
        nodeProcs.Add(p);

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
        string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AM-TV", "wv2-profile");
        try { Directory.CreateDirectory(d); } catch { }
        return d;
    }

    /* ---------- 任务栏：Windows 模式下"沉浸"就是连任务栏一起盖住 ----------
       系统标题栏要保留（用户明确要），那就不能靠无边框全屏去盖任务栏；
       做法是把任务栏窗口（Shell_TrayWnd）先收起来，最大化窗口会自动铺满整屏。
       只在我们的窗口是前台时收：Alt+Tab 走掉、最小化、退出、被关掉都立刻还回去，
       免得用户在外面对着没有任务栏的桌面发愣。 */
    static void SetTaskbarVisible(bool show)
    {
        try
        {
            string[] cls = { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };
            foreach (var c in cls)
            {
                IntPtr h = FindWindowW(c, null);
                if (h != IntPtr.Zero) ShowWindow(h, show ? 5 : 0);   /* SW_SHOW / SW_HIDE */
            }
        }
        catch { }
    }
    static void HideTaskbar() { SetTaskbarVisible(false); Log("taskbar hidden"); }
    static void ShowTaskbar() { SetTaskbarVisible(true); Log("taskbar shown"); }

    // ================= WebView2 承载层 =================
    // 窗口是我们自己的 WinForms 窗口，不是浏览器进程的全屏窗口：
    // 不存在「按 Esc 退出全屏」气泡、不存在首启引导、任务栏图标天然正确。
    static AerialForm aerialForm = null;
    static volatile bool pageReady = false;

    class AerialForm : Form
    {
        public WebView2 web;
        public AerialForm()
        {
            Text = "Aerial TV Orange · " + (IsWindowsMode() ? "Windows" : "TV");
            BackColor = Color.Black;
            if (IsWindowsMode())
            {
                /* Windows 模式：给系统标题栏（可拖动 / 最小化 / 最大化 / 关闭），默认最大化。
                   用户要的就是"一个正常的 Windows 窗口"，别再铺一张无边框假全屏。 */
                FormBorderStyle = FormBorderStyle.Sizable;
                StartPosition = FormStartPosition.CenterScreen;
                MinimumSize = new Size(960, 600);
                /* 每次启动一律最大化（用户明确要求）：不记忆上次的位置/尺寸，
                   也不恢复"上次是窗口态"；点了还原按钮也不影响下次启动 */
                WindowState = FormWindowState.Maximized;
                Shown += delegate
                {
                    try { WindowState = FormWindowState.Maximized; } catch { }
                    HideTaskbar();          /* 沉浸：任务栏一起盖住 */
                };
            }
            else
            {
                FormBorderStyle = FormBorderStyle.None;
                StartPosition = FormStartPosition.Manual;
                Bounds = Screen.PrimaryScreen.Bounds;
            }
            try { Icon = new Icon(Path.Combine(baseDir, "app.ico")); } catch { }

            web = new WebView2();
            web.Dock = DockStyle.Fill;
            web.DefaultBackgroundColor = Color.Black;
            Controls.Add(web);

            Load += delegate { InitWeb(); };
            Activated += delegate
            {
                try { web.Focus(); } catch { }
                if (IsWindowsMode())
                {
                    /* 回到前台：重新铺满整屏（最大化 + 收任务栏） */
                    try { if (WindowState == FormWindowState.Normal) WindowState = FormWindowState.Maximized; } catch { }
                    HideTaskbar();
                }
            };
            Deactivate += delegate
            {
                /* 走开去用别的程序：任务栏还回去，别让人在桌面里找不到它 */
                if (IsWindowsMode()) ShowTaskbar();
            };
            Resize += delegate
            {
                if (!IsWindowsMode()) return;
                if (WindowState == FormWindowState.Minimized) ShowTaskbar();
            };
            FormClosing += delegate { if (IsWindowsMode()) ShowTaskbar(); };
        }

        async void InitWeb()
        {
            try
            {
                var opts = new CoreWebView2EnvironmentOptions(
                    "--autoplay-policy=no-user-gesture-required"
                    + " --disable-features=Translate,msEdgeIdentityFeature,msEdgeSidebarV2,msEdgeWebView2Deprecation,CalculateNativeWinOcclusion"
                    + " --no-first-run --no-default-browser-check"
                    + " --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"
                    + " --enable-gpu-rasterization --ignore-gpu-blocklist --enable-zero-copy"
                    + " --remote-debugging-port=9222");

                // 优先用包里自带的固定版本运行时；没有就退回系统 WebView2 Runtime
                string bundled = Path.Combine(baseDir, "WebView2Runtime");
                string browserDir = Directory.Exists(bundled) && File.Exists(Path.Combine(bundled, "msedgewebview2.exe"))
                    ? bundled : null;
                Log("webview2 runtime: " + (browserDir ?? "system"));

                var env = await CoreWebView2Environment.CreateAsync(browserDir, ProfileDir(), opts);
                wv2env = env;                 /* 外部站点窗口要复用同一套环境（同一 user-data-folder 一个进程只能一套） */
                await web.EnsureCoreWebView2Async(env);

                /* 天气组件要真实定位：定位权限直接放行，不弹权限框 */
                try {
                    web.CoreWebView2.PermissionRequested += (s2, e2) => {
                        if (e2.PermissionKind == CoreWebView2PermissionKind.Geolocation)
                            e2.State = CoreWebView2PermissionState.Allow;
                    };
                } catch { }

                var st = web.CoreWebView2.Settings;
                st.AreBrowserAcceleratorKeysEnabled = false;  // F11 / Ctrl+Tab / Ctrl+P 全不响应
                st.AreDefaultContextMenusEnabled = false;
                st.IsStatusBarEnabled = false;
                st.IsZoomControlEnabled = false;
                st.IsSwipeNavigationEnabled = false;
                st.IsPasswordAutosaveEnabled = false;
                st.IsGeneralAutofillEnabled = false;
                st.IsPinchZoomEnabled = false;

                web.CoreWebView2.NewWindowRequested += delegate (object o, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };

                /* 页面请求"外部打开"（不内嵌的站点，比如可可兔）：只认白名单域名 */
                web.CoreWebView2.WebMessageReceived += delegate (object o, CoreWebView2WebMessageReceivedEventArgs e)
                {
                    try
                    {
                        string msg = e.TryGetWebMessageAsString();
                        if (string.IsNullOrEmpty(msg) || !msg.StartsWith("am-open-external|")) return;
                        var parts = msg.Split('|');
                        if (parts.Length < 2) return;
                        OpenExternalSite(parts[1], parts.Length > 2 ? parts[2] : "");
                    }
                    catch (Exception ex) { Log("webmessage fail: " + ex.Message); }
                };

                /* 模式必须在页面首帧之前就定好：否则先按默认渲染一帧再切，
                   会看到光标闪一下、焦点环闪一下（宿主注入优先级高于 localStorage） */
                try
                {
                    /* 真名带 Async（核心 WebView2 API 没有同步版）；不 await，页面首帧后注入即可 */
                    web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(
                        "(function(){try{window.__AM_MODE='" + inputMode + "';}catch(e){}})();");
                }
                catch (Exception ex) { Log("inject mode fail: " + ex.Message); }

                web.CoreWebView2.NavigationCompleted += delegate (object o, CoreWebView2NavigationCompletedEventArgs e)
                {
                    Log("page loaded ok=" + e.IsSuccess);
                    pageReady = true;
                    try { web.Focus(); } catch { }
                    /* 切模式重启后不落桌面，直接进音乐（用户口径：切完就该在放歌的地方） */
                    if (restartedForMode && e.IsSuccess)
                    {
                        restartedForMode = false;
                        try { web.CoreWebView2.ExecuteScriptAsync("window.amOpenApp && amOpenApp('Apple Music')"); }
                        catch (Exception ex2) { Log("auto open music fail: " + ex2.Message); }
                    }
                };

                web.CoreWebView2.Navigate("http://127.0.0.1:8787/");
            }
            catch (Exception ex)
            {
                Log("webview2 init fail: " + ex.Message);
                DebugToast("WebView2 初始化失败：" + ex.Message);
            }
        }
    }
    // ================= 外部站点窗口（不内嵌的站点） =================
    /* 可可兔这类站点有反嵌（X-Frame-Options / CSP frame-ancestors）和 CDN 浏览器校验，
       塞进 iframe 只会白屏。这里给它一个自己的窗口、WebView2 顶层导航，网页原样跑。 */
    static CoreWebView2Environment wv2env = null;
    static Form extForm = null;
    static WebView2 extWeb = null;

    static bool ExternalAllowed(string url)
    {
        try
        {
            var u = new Uri(url);
            if (u.Scheme != "https") return false;
            string h = u.Host.ToLowerInvariant();
            /* 白名单：keke2.app / keke1.app（keke2.app 会 301 到 www.keke1.app） */
            return h == "keke2.app" || h.EndsWith(".keke2.app") || h == "keke1.app" || h.EndsWith(".keke1.app");
        }
        catch { return false; }
    }

    static void OpenExternalSite(string url, string name)
    {
        if (!ExternalAllowed(url))
        {
            Log("external blocked: " + url);
            DebugToast("这个地址不在白名单里");
            return;
        }
        Log("open external: " + url);
        try
        {
            if (extForm != null && !extForm.IsDisposed)
            {
                try { if (extWeb != null && extWeb.CoreWebView2 != null) extWeb.CoreWebView2.Navigate(url); } catch { }
                extForm.Show();
                if (extForm.WindowState == FormWindowState.Minimized) extForm.WindowState = FormWindowState.Normal;
                extForm.Activate();
                return;
            }

            var f = new Form();
            f.Text = (string.IsNullOrEmpty(name) ? "可可兔" : name) + " · 外部网页";
            /* 全屏沉浸（用户口径）：无边框铺满主屏 + 前台时收起任务栏，和 Aerial 主界面一致。
               没有标题栏，退出靠 Ctrl+W / Alt+F4，进入时给一条 1.4s 的提示。 */
            f.FormBorderStyle = FormBorderStyle.None;
            f.StartPosition = FormStartPosition.Manual;
            f.Bounds = Screen.PrimaryScreen.Bounds;
            f.BackColor = Color.Black;
            f.KeyPreview = true;
            f.KeyDown += delegate (object o, KeyEventArgs ke)
            {
                if (ke.Control && ke.KeyCode == Keys.W) { ke.Handled = true; try { f.Close(); } catch { } }
            };
            f.Activated += delegate { try { HideTaskbar(); } catch { } };
            f.Deactivate += delegate { try { ShowTaskbar(); } catch { } };
            try { f.Icon = new Icon(Path.Combine(baseDir, "app.ico")); } catch { }

            var w = new WebView2();
            w.Dock = DockStyle.Fill;
            w.DefaultBackgroundColor = Color.Black;
            f.Controls.Add(w);

            f.FormClosed += delegate
            {
                Log("external window closed");
                try { ShowTaskbar(); } catch { }   /* 全屏窗口走了，任务栏还回去 */
                try { extWeb = null; extForm = null; } catch { }
                /* 回到 Aerial：单纯 Activate 常被 Windows 的前台锁拒（窗口留在后面，用户看着像没回来），
                   走 RaiseWindow（置顶/取消置顶 + AttachThreadInput + Alt 兜底）。
                   任务栏的收起在 Aerial 的 Activated 里做，这里不用重复。 */
                try { if (aerialForm != null && !aerialForm.IsDisposed) RaiseWindow(aerialForm.Handle); } catch { }
            };

            f.Shown += async delegate
            {
                try
                {
                    if (wv2env != null) await w.EnsureCoreWebView2Async(wv2env);
                    else await w.EnsureCoreWebView2Async(null);
                    var st = w.CoreWebView2.Settings;
                    st.AreDevToolsEnabled = false;
                    st.AreDefaultContextMenusEnabled = true;   /* 这是人家的网页，右键菜单按网页习惯来 */
                    st.IsStatusBarEnabled = false;

                    w.CoreWebView2.NewWindowRequested += delegate (object o, CoreWebView2NewWindowRequestedEventArgs ev)
                    {
                        /* 站内弹窗（播放页常见）：本窗口打开，别丢给系统浏览器 */
                        try { ev.Handled = true; w.CoreWebView2.Navigate(ev.Uri); } catch { }
                    };
                    w.CoreWebView2.DocumentTitleChanged += delegate
                    {
                        try
                        {
                            string t = w.CoreWebView2.DocumentTitle;
                            if (!string.IsNullOrEmpty(t)) f.Text = t + " · 可可兔";
                        }
                        catch { }
                    };
                    w.CoreWebView2.NavigationCompleted += delegate (object o, CoreWebView2NavigationCompletedEventArgs ev)
                    {
                        if (ev.IsSuccess) return;
                        Log("external nav failed: " + ev.WebErrorStatus);
                        var r = MessageBox.Show("这个站点没打开成功（可能被网络或校验拦了）。\n要用系统默认浏览器打开吗？",
                            "可可兔", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                        if (r == DialogResult.Yes)
                        {
                            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
                            try { f.Close(); } catch { }
                        }
                    };

                    w.CoreWebView2.Navigate(url);
                }
                catch (Exception ex)
                {
                    Log("external webview2 fail: " + ex.Message);
                    MessageBox.Show("打不开这个网页：" + ex.Message, "可可兔", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    try { f.Close(); } catch { }
                }
            };

            extForm = f;
            extWeb = w;
            f.Show();
            f.Activate();
            DebugToast((string.IsNullOrEmpty(name) ? "可可兔" : name) + " · 全屏 · Ctrl+W 关闭");
        }
        catch (Exception ex) { Log("open external fail: " + ex.Message); }
    }

    // ================= 任务栏图标 + 全屏锁定（F11 / Win 键） =================
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc2 cb, IntPtr p);
    delegate bool EnumProc2(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr h, string n, uint t, int cx, int cy, uint f);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowW(string cls, string title);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int idx, int val);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);

    // ---- 系统光标隐藏：从 App 启动第一帧起就不给看指针，调试模式下才放出来 ----
    [DllImport("user32.dll")] static extern int ShowCursor(bool bShow);
    [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO pci);
    [StructLayout(LayoutKind.Sequential)]
    struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT ptScreenPos; }
    const int CURSOR_SHOWING = 0x1;

    static bool CursorVisible()
    {
        try
        {
            var ci = new CURSORINFO();
            ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
            return GetCursorInfo(ref ci) && (ci.flags & CURSOR_SHOWING) != 0;
        }
        catch { return false; }
    }
    /* 只在"确实还看得见"时递减计数，反复调用也不会把计数拉到很深，Alt+1 一次就能放出来 */
    static void HideSystemCursor()
    {
        try { for (int i = 0; i < 12 && CursorVisible(); i++) if (ShowCursor(false) < 0) break; } catch { }
    }
    static void ShowSystemCursor()
    {
        try { for (int i = 0; i < 12 && !CursorVisible(); i++) if (ShowCursor(true) >= 0) break; } catch { }
    }
    static System.Threading.Timer cursorGuard = null;
    /* 兜底：窗口显示 / WebView2 初始化会时不时把光标重新画出来，
       400ms 探一次（只有 GetCursorInfo 一个轻调用），看见就立刻按回去 */
    static void StartCursorGuard()
    {
        cursorGuard = new System.Threading.Timer(delegate
        {
            try { if (!IsWindowsMode() && !debugMode && CursorVisible()) ShowCursor(false); } catch { }
        }, null, 100, 400);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc2 f, IntPtr hmod, uint tid);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
    delegate IntPtr HookProc2(int code, IntPtr w, IntPtr l);

    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT
    {
        public uint vkCode;
        public uint scanCode;
        public uint flags;
        public uint time;
        public IntPtr extra;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct POINT { public int x, y; }

    [StructLayout(LayoutKind.Sequential)]
    struct MSLLHOOKSTRUCT
    {
        public POINT pt;
        public uint mouseData;
        public uint flags;
        public uint time;
        public IntPtr extra;
    }

    static HookProc2 hookProc;
    static IntPtr hookId = IntPtr.Zero;
    static IntPtr aerialHwnd = IntPtr.Zero;

    static string WindowTitle(IntPtr h)
    {
        try
        {
            var sb = new System.Text.StringBuilder(256);
            GetWindowTextW(h, sb, 256);
            return sb.ToString();
        }
        catch { return ""; }
    }

    // 窗口已经是我们自己的窗体，句柄直接取；没有外部浏览器进程可找了
    static IntPtr FindAerial()
    {
        try
        {
            if (aerialForm != null && !aerialForm.IsDisposed && aerialForm.IsHandleCreated)
            {
                aerialHwnd = aerialForm.Handle;
                return aerialHwnd;
            }
        }
        catch { }
        aerialHwnd = IntPtr.Zero;
        return IntPtr.Zero;
    }

    // 把窗口拉回前台。单纯的 SetForegroundWindow 在"后台进程"身份下经常被系统忽略，
    // 表现就是点了图标、窗口恢复了但还被别的窗口压着（看起来像没反应）。
    // 手段：先恢复，再瞬间置顶/取消置顶把自己抬到最前，最后才申请前台。
    static void RaiseWindow(IntPtr h)
    {
        if (h == IntPtr.Zero) return;
        try
        {
            if (IsIconic(h)) ShowWindow(h, 9);   // SW_RESTORE
            else ShowWindow(h, 5);               // SW_SHOW
            SetWindowPos(h, (IntPtr)(-1), 0, 0, 0, 0, 0x0003);  // HWND_TOPMOST, NOSIZE|NOMOVE
            SetWindowPos(h, (IntPtr)(-2), 0, 0, 0, 0, 0x0003);  // HWND_NOTOPMOST

            // 后台进程调 SetForegroundWindow 常被系统忽略，先挂到前台线程再抢
            IntPtr fg = GetForegroundWindow();
            uint fgPid;
            uint tidFg = GetWindowThreadProcessId(fg, out fgPid);
            uint tidCur = GetCurrentThreadId();
            if (tidFg != 0 && tidFg != tidCur)
            {
                AttachThreadInput(tidCur, tidFg, true);
                BringWindowToTop(h);
                SetForegroundWindow(h);
                AttachThreadInput(tidCur, tidFg, false);
            }
            else
            {
                BringWindowToTop(h);
                SetForegroundWindow(h);
            }
            // 还不行就敲一下 Alt（模拟用户输入，系统会给一次前台许可）
            if (GetForegroundWindow() != h)
            {
                keybd_event(0x12, 0, 0, UIntPtr.Zero);
                keybd_event(0x12, 0, 2, UIntPtr.Zero);
                SetForegroundWindow(h);
                Log("raise: fallback alt");
            }
            Log("raise window done, fg_ok=" + (GetForegroundWindow() == h));
            // 非调试模式下把光标压到角落，全屏里看不到（Windows 模式不动指针）
            if (!IsWindowsMode() && !debugMode) { try { SetCursorPos(homeX, homeY); } catch { } }
        }
        catch (Exception ex) { Log("raise fail: " + ex.Message); }
    }

    // 窗口是我们自己创建的，图标由 Form.Icon 决定，不需要再往别人窗口上贴图标

    // 页面不在浏览器全屏里跑，不存在「按 Esc 退出全屏」那种顶层气泡窗口，这里不再需要隐藏逻辑

    // 窗口是我们自己的，图标不会被任何浏览器改回去，不需要守夜线程
    static void StartIconKeeper() { }

    // 用户点任务栏「关闭窗口」/Alt+F4 关掉 Aerial 之后，后台 node（8787 与 3000）不该继续挂着。
    // 窗口连续 3 次（约 2.4s）找不到就整体退出：进程一退，Job 关闭，
    // KILL_ON_JOB_CLOSE 会把 node 子进程一起带走。
    static void StartWindowWatcher()
    {
        var t = new Thread(delegate()
        {
            Thread.Sleep(6000);          // 启动期窗口还没出来，别把自己判死
            int miss = 0;
            while (true)
            {
                Thread.Sleep(800);
                if (FindAerial() == IntPtr.Zero)
                {
                    miss++;
                    if (miss >= 3)
                    {
                        Log("aerial window closed -> stop services and exit");
                        try { QuitAll(); } catch { }
                        try { Application.Exit(); } catch { }
                        Environment.Exit(0);
                        return;
                    }
                }
                else miss = 0;
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    // 常驻控制口：网页点「Windows 桌面」时 server.js 直接敲这里，
    // 不用再起一个 powershell 进程（那个每次要多花 1 秒多）
    static void StartControlServer()
    {
        var t = new Thread(delegate()
        {
            TcpListener lis;
            try
            {
                lis = new TcpListener(IPAddress.Loopback, 8788);
                lis.Start();
            }
            catch (Exception ex) { Log("control port fail: " + ex.Message); return; }
            Log("control port 8788 listening");
            while (true)
            {
                try
                {
                    using (var c = lis.AcceptTcpClient())
                    {
                        c.ReceiveTimeout = 2000;
                        var s = c.GetStream();
                        var buf = new byte[128];
                        int n = s.Read(buf, 0, buf.Length);
                        string cmd = Encoding.UTF8.GetString(buf, 0, n).Trim().ToLower();
                        string resp = "nowindow";
                        if (cmd == "quit")
                        {
                            // 页面心跳没了，server.js 让我们整体收摊。
                            // 先回包再退，避免对方拿不到响应；退出时 Job 关闭，node 一起走。
                            resp = "quitting";
                            byte[] qb = Encoding.UTF8.GetBytes(resp);
                            s.Write(qb, 0, qb.Length);
                            s.Flush();
                            Log("quit via heartbeat watchdog");
                            ThreadPool.QueueUserWorkItem(delegate(object o)
                            {
                                Thread.Sleep(250);
                                try { QuitAll(); } catch { }
                                Environment.Exit(0);
                            });
                            continue;
                        }
                        IntPtr h = FindAerial();
                        if (h != IntPtr.Zero)
                        {
                            if (cmd == "minimize") { ShowWindow(h, 6); resp = "minimized"; try { var b = Screen.PrimaryScreen.Bounds; SetCursorPos(b.Width / 2, b.Height / 2); } catch { } }
                            else if (cmd == "show") { RaiseWindow(h); resp = "focused"; }
                        }
                        byte[] outb = Encoding.UTF8.GetBytes(resp);
                        s.Write(outb, 0, outb.Length);
                    }
                }
                catch { Thread.Sleep(80); }
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    // AM-TV 运行期间：Ctrl+Alt+Tab（任务视图）全局吞掉；
    // F11、Win 键、鼠标在 Aerial 窗口前台时吞掉
    // Alt+1 切换调试模式：调试模式下放行鼠标与 Win 键
    static bool ctrlHeld = false;
    static bool altHeld = false;
    static volatile bool debugMode = false;

    // 静默位置：主屏右下角（全屏下看不见光标）
    static int homeX = 1919, homeY = 1079;
    static void UpdateHome() { try { var b = Screen.PrimaryScreen.Bounds; homeX = b.Right - 1; homeY = b.Bottom - 1; } catch { } }
    static HookProc2 mouseProc;
    static IntPtr mouseHookId = IntPtr.Zero;

    // 只有"Aerial 窗口可见、没最小化、且确实在前台"才算占用状态。
    // 回 Windows 桌面 / 最小化时一律放行鼠标与 Win 键。
    static bool AerialActive()
    {
        IntPtr h = aerialHwnd;
        if (h == IntPtr.Zero || !IsWindow(h)) h = FindAerial();
        if (h == IntPtr.Zero) return false;
        if (!IsWindowVisible(h)) return false;   // 最小化 / 被隐藏
        if (IsIconic(h)) return false;           // 最小化
        return GetForegroundWindow() == h;
    }

    /* 切模式：写文件 -> 停 node -> 等端口空 -> 起新实例（带 /mode-switch）-> 自己退出。
       不能"先起新实例再退出"：新实例会接住旧实例的 8787/3000，旧实例一退 job 一关，
       新窗口就白页了。 */
    static void SwitchInputMode(string m)
    {
        if (m == inputMode)
        {
            DebugToast(m == "tv" ? "已经是 TV 模式" : "已经是 Windows 模式");
            return;
        }
        inputMode = m;
        SaveInputMode();
        Log("switch input mode -> " + m + " , restarting");
        DebugToast(m == "tv" ? "切换到 TV 模式，正在重启…" : "切换到 Windows 模式，正在重启…");
        ThreadPool.QueueUserWorkItem(delegate
        {
            try
            {
                Thread.Sleep(200);
                KillNodes();
                WaitPortsFree(8000);
                var psi = new ProcessStartInfo(Application.ExecutablePath, "/mode-switch");
                psi.WorkingDirectory = baseDir;
                psi.UseShellExecute = true;
                Process.Start(psi);
                Log("restarted for mode " + m);
            }
            catch (Exception ex) { Log("restart fail: " + ex.Message); }
            Thread.Sleep(150);
            try { Application.Exit(); } catch { }
            Environment.Exit(0);
        });
    }

    static Mutex singleInstance = null;

    /* 给控制口发一条命令（单实例唤醒用），拿不到响应就当没有实例 */
    static string SendControl(string cmd)
    {
        try
        {
            using (var c = new TcpClient())
            {
                c.Connect("127.0.0.1", 8788);
                c.ReceiveTimeout = 1500;
                var s = c.GetStream();
                byte[] b = Encoding.UTF8.GetBytes(cmd);
                s.Write(b, 0, b.Length);
                s.Flush();
                var buf = new byte[64];
                int n = s.Read(buf, 0, buf.Length);
                return Encoding.UTF8.GetString(buf, 0, n).Trim();
            }
        }
        catch { return ""; }
    }

    static void ToggleDebug()
    {
        debugMode = !debugMode;
        Log("debug mode " + (debugMode ? "ON" : "OFF"));
        // 回默认模式时把光标挪到角落再藏起来，Aerial 里看不见
        if (!debugMode && !IsWindowsMode()) { try { SetCursorPos(homeX, homeY); } catch { } HideSystemCursor(); }
        else ShowSystemCursor();
        DebugToast(debugMode ? "调试模式已开 · 鼠标与 Win 键可用" : "调试模式已关 · 鼠标与 Win 键已锁定");
    }

    static void InstallKeyHook()
    {
        hookProc = delegate(int code, IntPtr w, IntPtr l)
        {
            if (code >= 0)
            {
                try
                {
                    KBDLLHOOKSTRUCT k = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(l, typeof(KBDLLHOOKSTRUCT));
                    int vk = (int)k.vkCode;
                    bool isUp = (k.flags & 0x80) != 0;   // LLKHF_KEYUP

                    // 自己跟踪修饰键状态，比 GetAsyncKeyState 更可靠
                    if (vk == 0x11 || vk == 0xA2 || vk == 0xA3) ctrlHeld = !isUp;
                    else if (vk == 0x12 || vk == 0xA4 || vk == 0xA5) altHeld = !isUp;

                    // Ctrl+Alt+Tab：按下和抬起都吞掉，否则系统仍会弹任务视图
                    if (vk == 0x09 && ctrlHeld && altHeld) return (IntPtr)1;

                    // Alt+1：调试模式（保持原样，不参与模式切换）
                    if (vk == 0x31 && altHeld && !isUp) { ToggleDebug(); return (IntPtr)1; }

                    // Alt+2：Windows / TV 互切（同一个键来回切，"切换=重启"）
                    // 只在 Aerial 主界面是前台时响应：可可兔那种独立全屏窗口在前台时不切，
                    // 否则一按就把主窗口重启掉、外部窗口成了孤零零盖在上面的一层。
                    if (altHeld && vk == 0x32 && !isUp)
                    {
                        if (!AerialActive()) return CallNextHookEx(hookId, code, w, l);
                        SwitchInputMode(IsWindowsMode() ? "tv" : "windows");
                        return (IntPtr)1;
                    }

                    // F11 / Win 键：只有 TV 模式才锁（Windows 模式键盘要"恢复原生"）
                    bool interesting = vk == 0x7A || vk == 0x5B || vk == 0x5C;
                    if (interesting && !IsWindowsMode() && !debugMode && AerialActive()) return (IntPtr)1;
                }
                catch { }
            }
            return CallNextHookEx(hookId, code, w, l);
        };
        hookId = SetWindowsHookEx(13, hookProc, GetModuleHandle(null), 0);  // WH_KEYBOARD_LL
        Log("key hook installed, id=" + hookId);
    }

    // 鼠标钩子：非调试模式下，Aerial 前台时吞掉所有鼠标事件（移动/点击/滚轮）
    // 注意 LL 钩子拦不住光标本身的移动，所以移动事件一律把光标拽回左上角
    static void InstallMouseHook()
    {
        mouseProc = delegate(int code, IntPtr w, IntPtr l)
        {
            if (code >= 0)
            {
                try
                {
                    /* Windows 模式：鼠标是主输入，钩子一律放行（不吞事件、也不把指针拽回角落）。
                       正常情况下 Windows 模式根本不会装这个钩子，这里再兜一层。 */
                    if (IsWindowsMode()) return CallNextHookEx(mouseHookId, code, w, l);
                    if (!debugMode && AerialActive())
                    {
                        if ((int)w == 0x0200)   // WM_MOUSEMOVE
                        {
                            MSLLHOOKSTRUCT m = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(l, typeof(MSLLHOOKSTRUCT));
                            if (m.pt.x != homeX || m.pt.y != homeY) SetCursorPos(homeX, homeY);
                        }
                        return (IntPtr)1;
                    }
                }
                catch { }
            }
            return CallNextHookEx(mouseHookId, code, w, l);
        };
        mouseHookId = SetWindowsHookEx(14, mouseProc, GetModuleHandle(null), 0);  // WH_MOUSE_LL
        Log("mouse hook installed, id=" + mouseHookId);
    }

    // 右下角无焦点小提示，1.4s 自动消失（不抢焦点、不进任务栏）
    class ToastForm : Form
    {
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get { var cp = base.CreateParams; cp.ExStyle |= 0x08000000 | 0x00000080; return cp; } // NOACTIVATE | TOOLWINDOW
        }
    }

    static void DebugToast(string text)
    {
        try
        {
            var f = new ToastForm();
            f.FormBorderStyle = FormBorderStyle.None;
            f.StartPosition = FormStartPosition.Manual;
            f.ShowInTaskbar = false;
            f.TopMost = true;
            f.BackColor = Color.FromArgb(18, 18, 20);
            f.Opacity = 0.9;

            var lbl = new Label();
            lbl.Text = text;
            lbl.ForeColor = Color.FromArgb(225, 228, 235);
            lbl.Font = new Font("Microsoft YaHei UI", 11f);
            lbl.AutoSize = true;
            lbl.Padding = new Padding(22, 12, 22, 12);
            f.Controls.Add(lbl);
            f.ClientSize = lbl.PreferredSize;

            var wa = Screen.PrimaryScreen.WorkingArea;
            f.Location = new Point(wa.Right - f.Width - 40, wa.Bottom - f.Height - 40);

            var t = new System.Windows.Forms.Timer();
            t.Interval = 1400;
            t.Tick += delegate { t.Stop(); t.Dispose(); try { f.Close(); } catch { } };
            t.Start();
            f.Show();
        }
        catch { }
    }

    // 启动过渡层：Windows 桌面 -> Aerial 全屏之间的那几秒，中间放个标志图，别让用户看着空屏幕
    class SplashForm : Form
    {
        Image logo;
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= 0x08000000 | 0x00000080 | 0x00000008; // NOACTIVATE | TOOLWINDOW | TOPMOST
                return cp;
            }
        }
        public SplashForm(Image img)
        {
            logo = img;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            Bounds = Screen.PrimaryScreen.Bounds;
            BackColor = Color.FromArgb(11, 21, 32);
            DoubleBuffered = true;
            Opacity = 1; // 不能渐入：此刻消息循环还没跑起来，Timer 不会 tick，会一直全透明
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.HighQuality;
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            using (var b = new SolidBrush(BackColor)) g.FillRectangle(b, ClientRectangle);
            if (logo != null)
            {
                int s = (int)(Math.Min(ClientSize.Width, ClientSize.Height) * 0.24);
                if (s < 120) s = 120;
                var r = new Rectangle((ClientSize.Width - s) / 2, (ClientSize.Height - s) / 2, s, s);
                g.DrawImage(logo, r);
            }
        }
    }

    static SplashForm splash = null;
    static bool splashClosing = false;

    static void ShowSplash()
    {
        try
        {
            Image img = null;
            var asm = System.Reflection.Assembly.GetExecutingAssembly();
            using (var st = asm.GetManifestResourceStream("splash.png"))
            {
                if (st != null) img = Image.FromStream(st);
            }
            splash = new SplashForm(img);
            splash.Show();
            splash.Refresh();
            Application.DoEvents();
            Log("splash shown");
        }
        catch (Exception ex) { Log("splash fail: " + ex.Message); }
    }

    // 主线程淡出并关掉过渡层
    static void FadeOutSplash()
    {
        if (splash == null || splashClosing) return;
        splashClosing = true;
        var t = new System.Windows.Forms.Timer();
        t.Interval = 15;
        t.Tick += delegate
        {
            try
            {
                if (splash == null || splash.IsDisposed) { t.Stop(); t.Dispose(); return; }
                double o = splash.Opacity - 0.09;
                if (o <= 0.02)
                {
                    t.Stop(); t.Dispose();
                    splash.Hide();
                    splash.Dispose();
                    splash = null;
                    Log("splash closed");
                    return;
                }
                splash.Opacity = o;
            }
            catch { t.Stop(); t.Dispose(); }
        };
        t.Start();
    }

    // Aerial 窗口就绪（已显示出来）就撤掉过渡层；最多等 20 秒，超时也撤，别一直挡着
    static void StartSplashWatcher()
    {
        if (splash == null) return;
        var th = new Thread(delegate()
        {
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < 20000 && !pageReady)
                Thread.Sleep(100);
            // 至少要让人看见这个标志，别一闪就没了
            long rest = 1500 - sw.ElapsedMilliseconds;
            if (rest > 0) Thread.Sleep((int)rest);
            Thread.Sleep(300); // 让首帧出来，别一撤就露白屏
            try
            {
                if (splash != null) splash.BeginInvoke((Action)FadeOutSplash);
            }
            catch { }
        });
        th.IsBackground = true;
        th.Start();
    }

    static void QuitAll()
    {
        Log("quit requested");
        try { ShowTaskbar(); } catch { }   /* 别把用户的桌面留成没有任务栏的样子 */
        try
        {
            foreach (var p in Process.GetProcessesByName("AM-TV"))
            {
                if (p.Id == Process.GetCurrentProcess().Id) continue;
                try { p.Kill(); } catch { }
            }
        }
        catch { }
    }

    // 打开 Aerial：不再起浏览器进程，直接显示自己的窗体（WebView2 在里面加载页面）
    static void OpenAerial()
    {
        try
        {
            if (aerialForm == null)
            {
                aerialForm = new AerialForm();
                aerialForm.FormClosed += delegate
                {
                    Log("aerial window closed -> stop services and exit");
                    try { QuitAll(); } catch { }
                    try { Application.Exit(); } catch { }
                    ThreadPool.QueueUserWorkItem(delegate { Thread.Sleep(300); Environment.Exit(0); });
                };
                aerialForm.Show();
                Log("aerial form shown");
            }
            else
            {
                RaiseWindow(aerialForm.Handle);
            }
        }
        catch (Exception ex) { Log("open aerial fail: " + ex.Message); }
    }

    // 上一个版本可能残留 Edge 进程（同一份 profile），启动时清掉，避免两套窗口抢同一目录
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
        UpdateHome();

        foreach (var a in argv)
        {
            string arg = (a ?? "").Trim().ToLower();
            if (arg == "/mode-switch") restartedForMode = true;      /* 切模式重启：起来直接进音乐 */
        }
        LoadInputMode();

        /* /quit、/show 是服务端（server.js 心跳看门狗）和外部叫窗口用的，必须排在
           单实例判断之前：它们本来就是"第二个进程对第一个进程下手" */
        if (argv.Length > 0 && argv[0] == "/quit")
        {
            QuitAll();
            return;
        }
        if (argv.Length > 0 && argv[0] == "/show")
        {
            // 进程已经退出就没有窗口可拉；让服务端的 ps1 兜底，或直接重新启动本程序
            Log("/show: no external window to raise (single-process app)");
            return;
        }

        /* 单实例：8787/3000/8788 一套端口只能有一个实例在管。
           已经有一个在跑，就把它叫到前台，自己安静退出（不弹错误框）。 */
        bool createdNew = false;
        singleInstance = new Mutex(true, "Global\\AMTV-Orange-SingleInstance", out createdNew);
        /* 切模式重启时旧实例还在退出路上（它先杀 node，再起我们，最后自己退），
           这里给最多 6 秒等它把互斥体交出来，别自己把自己判成"第二个实例" */
        if (!createdNew && restartedForMode)
        {
            var swm = Stopwatch.StartNew();
            while (!createdNew && swm.ElapsedMilliseconds < 6000)
            {
                Thread.Sleep(200);
                try { singleInstance.Dispose(); } catch { }
                singleInstance = new Mutex(true, "Global\\AMTV-Orange-SingleInstance", out createdNew);
            }
        }
        if (!createdNew)
        {
            Log("another instance already running -> raise it and exit");
            try { SendControl("show"); } catch { }
            return;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        if (!File.Exists(Path.Combine(baseDir, "node.exe")) || !File.Exists(Path.Combine(baseDir, "server.js")))
        {
            MessageBox.Show("没有找到 node.exe / server.js。\n请把整个 AM-TV 文件夹一起复制，不要只拷 exe。",
                "AM-TV", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        bool webAlready = PortOpen(PortWeb);
        if (webAlready && !PingIsOrange())
        {
            /* 8787 被别的后端占着（多半是旧版 Aerial TV 还在跑）：绝不能蹭，
               否则页面还是旧版、天气接口直接 404。让用户先退掉旧版。 */
            Log("port 8787 held by a non-orange server -> abort");
            MessageBox.Show("8787 端口被别的程序占着（通常是旧版 Aerial TV 还在运行）。\n\n"
                          + "请先退出旧版 Aerial TV，再重新打开 Aerial TV Orange。",
                "Aerial TV Orange", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            try { singleInstance.ReleaseMutex(); } catch { }
            return;
        }
        if (webAlready) Log("web :8787 already running (old instance?), reusing");

        // 整个进程树绑进 job：关掉窗口，node 子进程一起结束
        // 光标在过渡层出现之前就藏掉，不然会看到指针在 Aerial 上停一秒才没
        // （Windows 模式反过来：光标必须是常显的正常指针）
        if (!IsWindowsMode())
        {
            HideSystemCursor();
            StartCursorGuard();
        }
        else
        {
            ShowSystemCursor();
        }
        ShowSplash();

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

        for (int i = 0; i < 300 && !PortOpen(PortWeb); i++) Thread.Sleep(50);

        CloseOldWindow();
        OpenAerial();
        StartSplashWatcher();

        // Win 键 / Ctrl+Alt+Tab 锁死（F11 等浏览器快捷键已由 WebView2 设置关掉）
        StartControlServer();
        InstallKeyHook();
        if (!IsWindowsMode()) InstallMouseHook();   /* Windows 模式不装鼠标钩子：鼠标就是普通鼠标 */

        Application.Run(aerialForm);
        try { ShowTaskbar(); } catch { }   /* 退出前一定把任务栏还回去 */
        Log("launcher exit");
        try { QuitAll(); } catch { }
        Environment.Exit(0);
    }
}
