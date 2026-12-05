using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

/* Aerial TV Orange 安装器
   与 TV 版（Aerial TV / AerialTV）完全独立：独立安装目录、独立快捷方式、独立卸载登记，
   可以和 TV 版并存安装（只是不能同时运行，端口和单实例互斥）。
   编译（.NET Framework 4 csc，需先由 tools/pack-setup.ps1 生成 build/payload.gz）：
   csc /codepage:65001 /target:winexe /out:build\AerialTV-Orange-Setup.exe /win32icon:app.ico
       /resource:build\payload.gz,payload.gz
       /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:System.dll
       build\setup-orange.cs */
class SetupForm : Form
{
    const string AppName = "Aerial TV Orange";
    const string Ver = "1.1.0";
    const string ResName = "payload.gz";
    const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\AerialTV-Orange";

    TextBox txtPath;
    Button btnBrowse;
    Button btnGo;
    ProgressBar bar;
    Label lblState;
    bool busy = false;

    public SetupForm()
    {
        Text = AppName + " 安装程序";
        ClientSize = new Size(600, 340);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        Font = new Font("Microsoft YaHei UI", 9f);
        BackColor = Color.FromArgb(250, 250, 252);

        var lblTitle = new Label();
        lblTitle.Text = AppName;
        lblTitle.Font = new Font("Microsoft YaHei UI", 20f, FontStyle.Bold);
        lblTitle.ForeColor = Color.FromArgb(20, 20, 24);
        lblTitle.SetBounds(28, 22, 460, 44);
        Controls.Add(lblTitle);

        var lblSub = new Label();
        lblSub.Text = "装好后桌面会出现「Aerial TV Orange」图标，双击直接进全屏 Aerial 桌面。\r\n"
                    + "不需要单独装 Node.js，不需要命令行，双击装完就能用。\r\n"
                    + "和原来的 Aerial TV 互不影响，可以同时安装（不能同时运行）。";
        lblSub.ForeColor = Color.FromArgb(95, 98, 108);
        lblSub.SetBounds(30, 70, 540, 62);
        Controls.Add(lblSub);

        var lblWhere = new Label();
        lblWhere.Text = "安装位置";
        lblWhere.ForeColor = Color.FromArgb(70, 73, 82);
        lblWhere.SetBounds(30, 146, 80, 22);
        Controls.Add(lblWhere);

        txtPath = new TextBox();
        txtPath.Text = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AerialTV-Orange");
        txtPath.SetBounds(30, 170, 440, 26);
        Controls.Add(txtPath);

        btnBrowse = new Button();
        btnBrowse.Text = "浏览…";
        btnBrowse.SetBounds(480, 169, 90, 28);
        btnBrowse.Click += OnBrowse;
        Controls.Add(btnBrowse);

        bar = new ProgressBar();
        bar.SetBounds(30, 216, 540, 18);
        bar.Minimum = 0;
        bar.Maximum = 100;
        Controls.Add(bar);

        lblState = new Label();
        lblState.Text = "准备就绪，点「安装」开始。";
        lblState.ForeColor = Color.FromArgb(95, 98, 108);
        lblState.SetBounds(30, 240, 540, 22);
        Controls.Add(lblState);

        btnGo = new Button();
        btnGo.Text = "安装";
        btnGo.SetBounds(410, 278, 160, 40);
        btnGo.Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
        btnGo.BackColor = Color.FromArgb(28, 32, 48);
        btnGo.ForeColor = Color.White;
        btnGo.FlatStyle = FlatStyle.Flat;
        btnGo.FlatAppearance.BorderSize = 0;
        btnGo.Click += OnInstall;
        Controls.Add(btnGo);

        var lblFoot = new Label();
        lblFoot.Text = "版本 " + Ver + " · 只装到当前用户，不需要管理员权限";
        lblFoot.ForeColor = Color.FromArgb(150, 152, 160);
        lblFoot.SetBounds(30, 290, 360, 20);
        Controls.Add(lblFoot);
    }

    void OnBrowse(object s, EventArgs e)
    {
        if (busy) return;
        using (var d = new FolderBrowserDialog())
        {
            d.Description = "选一个文件夹装 " + AppName;
            d.SelectedPath = txtPath.Text;
            if (d.ShowDialog(this) == DialogResult.OK) txtPath.Text = d.SelectedPath;
        }
    }

    void OnInstall(object s, EventArgs e)
    {
        if (busy) return;
        string dir = txtPath.Text.Trim();
        if (dir.Length < 4 || dir.IndexOf(':') != 1)
        {
            MessageBox.Show(this, "安装位置不对，选一个完整的路径。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        // 目标目录里旧版还在跑就先让用户关掉，不然覆盖会失败
        foreach (var pn in new string[] { "AM-TV", "node" })
        {
            try
            {
                foreach (var pr in Process.GetProcessesByName(pn))
                {
                    try
                    {
                        if (pr.MainModule != null && pr.MainModule.FileName.StartsWith(dir, StringComparison.OrdinalIgnoreCase))
                        {
                            MessageBox.Show(this, AppName + " 还在运行，先从开始菜单「退出 Aerial TV Orange」退出，再点安装。", AppName,
                                MessageBoxButtons.OK, MessageBoxIcon.Warning);
                            return;
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }
        busy = true;
        btnGo.Enabled = false;
        btnBrowse.Enabled = false;
        txtPath.Enabled = false;
        btnGo.Text = "安装中…";
        ThreadPool.QueueUserWorkItem(delegate
        {
            string err = null;
            try { DoInstall(dir); }
            catch (Exception ex) { err = ex.Message; }
            BeginInvoke((MethodInvoker)delegate
            {
                busy = false;
                if (err != null)
                {
                    btnGo.Enabled = true;
                    btnBrowse.Enabled = true;
                    txtPath.Enabled = true;
                    btnGo.Text = "重试";
                    lblState.Text = "安装失败：" + err;
                    MessageBox.Show(this, "安装失败：\r\n" + err, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                lblState.Text = "安装完成，正在启动…";
                bar.Value = 100;
                var r = MessageBox.Show(this, AppName + " 已经装好，桌面有图标了。\r\n现在启动吗？", AppName,
                    MessageBoxButtons.YesNo, MessageBoxIcon.Information);
                if (r == DialogResult.Yes)
                {
                    try { Process.Start(Path.Combine(dir, "AM-TV.exe")); } catch { }
                }
                Close();
            });
        });
    }

    void SetState(string t)
    {
        try { if (IsHandleCreated) BeginInvoke((MethodInvoker)delegate { lblState.Text = t; }); }
        catch { }
    }

    void SetBar(int v)
    {
        try
        {
            if (!IsHandleCreated) return;
            BeginInvoke((MethodInvoker)delegate
            {
                if (v < 0) v = 0;
                if (v > 100) v = 100;
                bar.Value = v;
            });
        }
        catch { }
    }

    /// <summary>静默安装：给自动化测试和批量部署用，装完自己退出</summary>
    public void SilentInstall(string dir)
    {
        ThreadPool.QueueUserWorkItem(delegate
        {
            int code = 0;
            try { DoInstall(dir); }
            catch (Exception ex) { try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "amor-setup-err.txt"), ex.ToString()); } catch { } code = 1; }
            try { BeginInvoke((MethodInvoker)delegate { Environment.ExitCode = code; Close(); }); }
            catch { Environment.Exit(code); }
        });
    }

    void DoInstall(string dir)
    {
        SetState("正在准备…");
        Directory.CreateDirectory(dir);

        // 1) 资源解压到临时文件
        string tmp = Path.Combine(Path.GetTempPath(), "amor_payload_" + Guid.NewGuid().ToString("N") + ".bin");
        try
        {
            SetState("正在解包…");
            using (Stream res = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResName))
            {
                if (res == null) throw new Exception("安装包内容缺失");
                using (var gz = new GZipStream(res, CompressionMode.Decompress))
                using (var outFs = File.Create(tmp))
                {
                    byte[] buf = new byte[81920];
                    int n;
                    long done = 0, total = res.Length;
                    while ((n = gz.Read(buf, 0, buf.Length)) > 0)
                    {
                        outFs.Write(buf, 0, n);
                        done += n;
                        if (total > 0 && (done % (1024 * 1024)) < 81920)
                            SetBar((int)(done * 40 / Math.Max(total, 1)));
                    }
                }
            }

            // 2) 按索引写文件
            SetState("正在写入文件…");
            long grandTotal = new FileInfo(tmp).Length;
            long read = 0;
            using (var fs = new FileStream(tmp, FileMode.Open, FileAccess.Read))
            {
                var br = new BinaryReader(fs);
                int idxLen = br.ReadInt32();
                string idx = Encoding.UTF8.GetString(br.ReadBytes(idxLen));
                read = 4 + idxLen;
                string[] lines = idx.Split(new char[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);
                int i = 0;
                foreach (string line in lines)
                {
                    string t = line.TrimEnd('\r');
                    if (t.Length == 0) continue;
                    int cut = t.LastIndexOf('|');
                    string rel = t.Substring(0, cut);
                    long size = long.Parse(t.Substring(cut + 1));
                    string full = Path.Combine(dir, rel.Replace('/', Path.DirectorySeparatorChar));
                    Directory.CreateDirectory(Path.GetDirectoryName(full));
                    using (var ofs = new FileStream(full, FileMode.Create, FileAccess.Write))
                    {
                        long left = size;
                        byte[] buf = new byte[81920];
                        while (left > 0)
                        {
                            int want = (int)Math.Min(buf.Length, left);
                            int got = fs.Read(buf, 0, want);
                            if (got <= 0) throw new Exception("安装包数据不完整");
                            ofs.Write(buf, 0, got);
                            left -= got;
                            read += got;
                        }
                    }
                    i++;
                    if ((i % 40) == 0 || i == lines.Length)
                    {
                        SetBar(40 + (int)(read * 55 / Math.Max(grandTotal, 1)));
                        SetState("正在写入文件… " + i + " / " + lines.Length);
                    }
                }
            }

            // 3) 图标 + 快捷方式 + 卸载登记
            SetState("正在创建桌面图标…");
            string exe = Path.Combine(dir, "AM-TV.exe");
            string ico = Path.Combine(dir, "app.ico");
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            CreateShortcut(Path.Combine(desktop, AppName + ".lnk"), exe, dir, ico, "全屏 Aerial 桌面（Windows 交互模式）");
            string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            string smDir = Path.Combine(programs, AppName);
            Directory.CreateDirectory(smDir);
            CreateShortcut(Path.Combine(smDir, AppName + ".lnk"), exe, dir, ico, "全屏 Aerial 桌面（Windows 交互模式）");
            CreateShortcut(Path.Combine(smDir, "退出 " + AppName + ".lnk"), exe, dir, ico, "停止服务并退出 " + AppName, "/quit");
            CreateShortcut(Path.Combine(smDir, "卸载.lnk"), Path.Combine(dir, "卸载.bat"), dir, ico, "卸载 " + AppName);

            WriteUninstaller(dir);
            RegisterUninstall(dir, exe);

            SetBar(99);
            SetState("收尾…");
        }
        finally
        {
            try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
        }
    }

    static void CreateShortcut(string lnkPath, string target, string workDir, string iconPath, string desc)
    {
        CreateShortcut(lnkPath, target, workDir, iconPath, desc, null);
    }

    static void CreateShortcut(string lnkPath, string target, string workDir, string iconPath, string desc, string arguments)
    {
        Type t = Type.GetTypeFromProgID("WScript.Shell");
        object sh = Activator.CreateInstance(t);
        object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnkPath });
        Type lt = lnk.GetType();
        lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { target });
        lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { workDir });
        lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { iconPath + ",0" });
        lt.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { desc });
        if (!string.IsNullOrEmpty(arguments))
            lt.InvokeMember("Arguments", BindingFlags.SetProperty, null, lnk, new object[] { arguments });
        lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
    }

    static void WriteUninstaller(string dir)
    {
        var sb = new StringBuilder();
        sb.AppendLine("@echo off");
        sb.AppendLine("chcp 65001 >nul");
        sb.AppendLine("cd /d \"%~dp0\"");
        sb.AppendLine("echo 正在退出 Aerial TV Orange…");
        sb.AppendLine("taskkill /f /im AM-TV.exe >nul 2>&1");
        sb.AppendLine("powershell -NoProfile -Command \"Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '%~dp0*' } | Stop-Process -Force\" >nul 2>&1");
        sb.AppendLine("timeout /t 2 >nul");
        sb.AppendLine("reg delete \"HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AerialTV-Orange\" /f >nul 2>&1");
        sb.AppendLine("del /f /q \"%USERPROFILE%\\Desktop\\Aerial TV Orange.lnk\" >nul 2>&1");
        sb.AppendLine("rd /s /q \"%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Aerial TV Orange\" >nul 2>&1");
        sb.AppendLine("echo 已卸载，按任意键关闭。");
        sb.AppendLine("pause >nul");
        sb.AppendLine("cd /d \"%TEMP%\"");
        sb.AppendLine("rd /s /q \"%~dp0\" >nul 2>&1");
        string path = Path.Combine(dir, "卸载.bat");
        File.WriteAllText(path, sb.ToString(), new UTF8Encoding(false));
    }

    static void RegisterUninstall(string dir, string exe)
    {
        try
        {
            using (var k = Registry.CurrentUser.CreateSubKey(RegKey))
            {
                if (k == null) return;
                k.SetValue("DisplayName", AppName);
                k.SetValue("DisplayVersion", Ver);
                k.SetValue("Publisher", "Aerial TV");
                k.SetValue("DisplayIcon", exe + ",0");
                k.SetValue("InstallLocation", dir);
                k.SetValue("UninstallString", "\"" + Path.Combine(dir, "卸载.bat") + "\"");
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                try
                {
                    long kb = 0;
                    foreach (var f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                    {
                        try { kb += new FileInfo(f).Length / 1024; } catch { }
                    }
                    k.SetValue("EstimatedSize", (int)kb, RegistryValueKind.DWord);
                }
                catch { }
            }
        }
        catch { }
    }

    [STAThread]
    static void Main(string[] args)
    {
        // 带 /uninstall 时当作卸载器用（安装目录里那份 卸载.bat 才是主入口）
        if (args.Length > 0 && args[0] == "/uninstall")
        {
            MessageBox.Show("请到「设置 → 应用」里卸载 " + AppName + "，或运行安装目录里的 卸载.bat。", AppName);
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        if (args.Length >= 2 && args[0] == "/S")
        {
            var sf = new SetupForm();
            sf.Opacity = 0;
            sf.ShowInTaskbar = false;
            sf.Shown += delegate { sf.SilentInstall(args[1]); };
            Application.Run(sf);
            return;
        }

        Application.Run(new SetupForm());
    }
}
