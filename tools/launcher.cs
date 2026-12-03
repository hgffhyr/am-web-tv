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
    // ================= 任务栏图标 + 全屏锁定（F11 / Win 键） =================
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc2 cb, IntPtr p);
    delegate bool EnumProc2(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr h, string n, uint t, int cx, int cy, uint f);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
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

    // app 模式的窗口标题就是页面 title（Aerial 桌面 · Web 复刻）；
    // 普通 Edge 标签页会带 " - 个人 - Microsoft Edge"，用这个区分开
    static IntPtr FindAerial()
    {
        // 用局部变量：图标线程和控制口线程会同时找窗口，写共享字段会互相踩。
        // 收进任务栏/被隐藏时窗口不可见，所以再留一个"不可见也算"的兜底，
        // 否则从桌面点图标回来会认不出已经存在的窗口。
        IntPtr vis = IntPtr.Zero, any = IntPtr.Zero;
        EnumProc2 cb = delegate(IntPtr h, IntPtr p)
        {
            string t = WindowTitle(h);
            if (t.Length == 0) return true;
            if (t.IndexOf("Aerial") >= 0 && t.IndexOf("Microsoft") < 0)
            {
                if (IsWindowVisible(h)) { vis = h; return false; }
                if (any == IntPtr.Zero) any = h;
            }
            return true;
        };
        EnumWindows(cb, IntPtr.Zero);
        IntPtr found = vis != IntPtr.Zero ? vis : any;
        if (found != IntPtr.Zero) aerialHwnd = found;
        return found;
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
            // 非调试模式下把光标压到左上角，全屏里看不到
            if (!debugMode) { try { SetCursorPos(homeX, homeY); } catch { } }
        }
        catch (Exception ex) { Log("raise fail: " + ex.Message); }
    }

    static void ApplyAerialIcon(IntPtr h)
    {
        try
        {
            string ico = Path.Combine(baseDir, "app.ico");
            if (h == IntPtr.Zero || !File.Exists(ico)) return;
            IntPtr big = LoadImage(IntPtr.Zero, ico, 1, 64, 64, 0x10);
            IntPtr small = LoadImage(IntPtr.Zero, ico, 1, 16, 16, 0x10);
            if (big != IntPtr.Zero) SendMessage(h, 0x0080, (IntPtr)1, big);   // WM_SETICON ICON_BIG
            if (small != IntPtr.Zero) SendMessage(h, 0x0080, (IntPtr)0, small); // ICON_SMALL
            Log("aerial icon applied");
        }
        catch (Exception ex) { Log("icon fail: " + ex.Message); }
    }

    // 去掉标题栏和边框，把窗口铺满整屏。
    // 这一步是为了不再出现 Edge 的「若要退出全屏，请移动鼠标到顶部或长按 Esc」气泡：
    // 那种气泡只在浏览器自己的全屏（--start-fullscreen）下出现。
    static void MakeBorderless(IntPtr h)
    {
        try
        {
            if (h == IntPtr.Zero) return;
            const int GWL_STYLE = -16;
            const int WS_CAPTION = 0x00C00000;
            const int WS_THICKFRAME = 0x00040000;
            const int WS_SYSMENU = 0x00080000;
            int st = GetWindowLong(h, GWL_STYLE);
            int want = st & ~(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU);
            if (want != st) SetWindowLong(h, GWL_STYLE, want);
            var r = Screen.PrimaryScreen.Bounds;
            SetWindowPos(h, IntPtr.Zero, r.X, r.Y, r.Width, r.Height, 0x0020 | 0x0040); // FRAMECHANGED | SHOWWINDOW
        }
        catch (Exception ex) { Log("borderless fail: " + ex.Message); }
    }

    // Edge 进全屏时会弹一个「若要退出全屏，请将鼠标移动到屏幕顶部或长按 Esc」的浮层。
    // 查过：它是 Edge 自己的顶层小窗口（Chrome_WidgetWin_1，约 470x57），页面里管不到，
    // 只能在这一层把它藏起来。返回藏掉的个数。
    static int HideEdgeBubbles()
    {
        IntPtr main = FindAerial();
        int hid = 0;
        EnumProc2 cb = delegate(IntPtr h, IntPtr p)
        {
            if (h == main) return true;
            if (!IsWindowVisible(h)) return true;
            var cls = new System.Text.StringBuilder(64);
            GetClassNameW(h, cls, 64);
            string c = cls.ToString();
            // 气泡/浮层都是 Chrome_WidgetWin_0 或 _1 的小窗口，class 前缀判定比固定 _1 稳
            if (c.IndexOf("Chrome_WidgetWin", StringComparison.Ordinal) != 0) return true;
            RECT r;
            if (!GetWindowRect(h, out r)) return true;
            int w = r.Right - r.Left, ht = r.Bottom - r.Top;
            if (w <= 0 || ht <= 0) return true;
            if (w > 1200 || ht > 240) return true;      // 主窗口远大于这个尺寸
            // 主窗口刚创建时是 160x28 的隐藏壳子（位于 -32000,-32000），标题还没设，
            // 光看尺寸会被误判成气泡挪走并最小化 —— 已经在屏幕外的一律不动。
            if (r.Left < -1000 || r.Top < -1000) return true;
            if (w < 380) return true;                   // 退出全屏气泡实测约 468 宽
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            try { if (Process.GetProcessById((int)pid).ProcessName.ToLower() != "msedge") return true; }
            catch { return true; }
            // 先藏再挪走：Chromium 会隔一会儿自己 ShowWindow 把它弹回来，挪到屏幕外更保险
            ShowWindow(h, 0);
            SetWindowPos(h, IntPtr.Zero, -12000, -12000, 0, 0, 0x0001 | 0x0004 | 0x0010);
            hid++;
            Log("hid edge bubble " + w + "x" + ht + " at " + r.Left + "," + r.Top);
            return true;
        };
        EnumWindows(cb, IntPtr.Zero);
        return hid;
    }

    // 启动后头 5 秒盯着：气泡大约 0.6s 冒出来，4s 自己消失，这期间每 180ms 扫一次；
    // 后面再隔几档补任务栏图标（Edge 会自己刷回去）
    static void StartIconKeeper()
    {
        var t = new Thread(delegate()
        {
            // 启动后 18 秒内持续盯着：Edge 的气泡消失后还可能再弹，只扫 5 秒会漏
            for (int i = 0; i < 40; i++)
            {
                Thread.Sleep(150);
                try { HideEdgeBubbles(); } catch { }
            }
            for (int i = 0; i < 30; i++)
            {
                Thread.Sleep(400);
                try { HideEdgeBubbles(); } catch { }
            }
            int[] waits = new int[] { 0, 900, 1800, 4000, 8000 };
            foreach (int w in waits)
            {
                Thread.Sleep(w);
                try
                {
                    HideEdgeBubbles();
                    IntPtr h = FindAerial();
                    if (h != IntPtr.Zero) ApplyAerialIcon(h);
                }
                catch { }
            }
            // 之后慢慢补：Edge 会周期性把自己的图标刷回任务栏，低频兜住 5 分钟
            for (int i = 0; i < 20; i++)
            {
                Thread.Sleep(15000);
                try
                {
                    IntPtr h = FindAerial();
                    if (h != IntPtr.Zero) ApplyAerialIcon(h);
                }
                catch { }
            }
        });
        t.IsBackground = true;
        t.Start();
    }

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

    static void ToggleDebug()
    {
        debugMode = !debugMode;
        Log("debug mode " + (debugMode ? "ON" : "OFF"));
        // 回默认模式时把光标挪到左上角，Aerial 里看不见
        if (!debugMode) { try { SetCursorPos(homeX, homeY); } catch { } }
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

                    // Alt+1：切换调试模式（按下即触发）
                    if (vk == 0x31 && altHeld && !isUp) { ToggleDebug(); return (IntPtr)1; }

                    bool interesting = vk == 0x7A || vk == 0x5B || vk == 0x5C;
                    if (interesting && !debugMode && AerialActive()) return (IntPtr)1;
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
            IntPtr h = IntPtr.Zero;
            while (sw.ElapsedMilliseconds < 20000)
            {
                h = FindAerial();
                if (h != IntPtr.Zero && IsWindowVisible(h) && !IsIconic(h)) break;
                Thread.Sleep(120);
            }
            // 至少要让人看见这个标志，别一闪就没了
            long rest = 1500 - sw.ElapsedMilliseconds;
            if (rest > 0) Thread.Sleep((int)rest);
            Thread.Sleep(300); // 让页面首帧出来，别一撤就露白屏
            try
            {
                if (h != IntPtr.Zero) RaiseWindow(h);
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
        // app 模式：窗口图标才改得动（kiosk 下任务栏永远是 Edge 的 e）。
        // F11 / Win 键由下面的低级键盘钩子吞掉，效果等同锁死全屏。
        psi.Arguments = "--app=http://127.0.0.1:8787/"
            + " --user-data-dir=\"" + ProfileDir() + "\""
            + " --window-position=0,0 --window-size=1920,1080 --start-fullscreen"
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
        UpdateHome();

        if (argv.Length > 0 && argv[0] == "/quit")
        {
            QuitAll();
            return;
        }
        if (argv.Length > 0 && argv[0] == "/show")
        {
            IntPtr h = FindAerial();
            if (h == IntPtr.Zero) OpenAerial();
            else ApplyAerialIcon(h);
            return;
        }


        if (!File.Exists(Path.Combine(baseDir, "node.exe")) || !File.Exists(Path.Combine(baseDir, "server.js")))
        {
            MessageBox.Show("没有找到 node.exe / server.js。\n请把整个 AM-TV 文件夹一起复制，不要只拷 exe。",
                "AM-TV", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        bool webAlready = PortOpen(PortWeb);

        // 快路径：服务在跑 + 窗口还在（比如刚从 Windows 桌面回来、或者窗口被盖住了）
        // 直接把它拉到前台，秒开；不起服务、不重开窗口、不重建浏览器环境
        if (webAlready)
        {
            IntPtr exist = FindAerial();
            if (exist != IntPtr.Zero)
            {
                RaiseWindow(exist);
                ApplyAerialIcon(exist);
                Log("fast path: focused existing window");
                return;
            }
        }

        // 整个进程树绑进 job：关掉托盘退出，node 子进程一起结束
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

        // 任务栏换成 aerial 图标 + 锁死 F11 / Win 键（只在本进程活着的时候挂，退出即释放）
        StartControlServer();
        StartIconKeeper();
        InstallKeyHook();
        InstallMouseHook();
        StartWindowWatcher();

        if (webAlready)
        {
            Log("second instance, page opened, exit");
            Application.Run();
            return;
        }

        Application.Run();
        Log("launcher exit");
    }
}
