using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

// Aerial TV 安装器：单文件 SFX，内嵌 build/payload.zip。
// 双击安装到 %LOCALAPPDATA%\Programs\AM-TV，创建桌面快捷方式并启动。
// 静默测试：AM-TV-Setup.exe /silent /dir=C:\temp\am-test /nolaunch
class SetupForm : Form
{
    readonly string installDir;
    readonly bool launch;
    readonly bool silent;
    readonly bool makeShortcut;
    Label status;
    Label pathLabel;
    ProgressBar bar;

    public SetupForm(string dir, bool doLaunch, bool isSilent, bool shortcut)
    {
        installDir = dir;
        launch = doLaunch;
        silent = isSilent;
        makeShortcut = shortcut;
        Text = "Aerial TV 安装程序";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = false;
        MinimizeBox = false;
        TopMost = true;
        ClientSize = new Size(520, 150);
        BackColor = Color.FromArgb(24, 24, 26);
        ForeColor = Color.White;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        if (silent) { Opacity = 0; ShowInTaskbar = false; }

        status = new Label();
        status.Text = "正在安装 Aerial TV…";
        status.ForeColor = Color.White;
        status.Font = new Font("Microsoft YaHei UI", 11F, FontStyle.Regular);
        status.AutoSize = true;
        status.Location = new Point(24, 24);
        Controls.Add(status);

        pathLabel = new Label();
        pathLabel.Text = installDir;
        pathLabel.ForeColor = Color.FromArgb(170, 170, 175);
        pathLabel.AutoEllipsis = true;
        pathLabel.Location = new Point(24, 54);
        pathLabel.Size = new Size(470, 22);
        Controls.Add(pathLabel);

        bar = new ProgressBar();
        bar.Location = new Point(24, 88);
        bar.Size = new Size(470, 16);
        bar.Style = ProgressBarStyle.Continuous;
        Controls.Add(bar);

        Shown += delegate
        {
            try
            {
                Install();
                if (!silent)
                {
                    status.Text = "安装完成";
                    bar.Value = 100;
                    MessageBox.Show(this,
                        "Aerial TV 已安装完成。\n\n桌面快捷方式：Aerial TV\n安装目录：" + installDir,
                        "安装完成", MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                Close();
            }
            catch (Exception ex)
            {
                if (!silent) MessageBox.Show(this, "安装失败：\n" + ex.Message, "Aerial TV", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Environment.ExitCode = 1;
                Close();
            }
        };
    }

    void SetProgress(int value, string text)
    {
        if (value < 0) value = 0;
        if (value > 100) value = 100;
        bar.Value = value;
        if (text != null) status.Text = text;
        Application.DoEvents();
    }

    void Install()
    {
        Directory.CreateDirectory(installDir);

        Assembly asm = Assembly.GetExecutingAssembly();
        using (Stream payload = asm.GetManifestResourceStream("payload.zip"))
        {
            if (payload == null) throw new Exception("安装包损坏：找不到 payload.zip");
            using (ZipArchive zip = new ZipArchive(payload, ZipArchiveMode.Read))
            {
                int total = zip.Entries.Count;
                int done = 0;
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    string name = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    string target = Path.Combine(installDir, name);
                    if (entry.Name.Length == 0)
                    {
                        Directory.CreateDirectory(target);
                    }
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        using (Stream input = entry.Open())
                        using (FileStream output = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                            input.CopyTo(output);
                    }
                    done++;
                    SetProgress((int)(done * 90L / Math.Max(1, total)), "正在安装 Aerial TV…");
                }
            }
        }

        string exe = Path.Combine(installDir, "AM-TV.exe");
        if (!File.Exists(exe)) throw new Exception("安装包缺少 AM-TV.exe");

        SetProgress(94, "正在创建桌面快捷方式…");
        if (makeShortcut)
            CreateShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Aerial TV.lnk"), exe, installDir);

        SetProgress(100, "安装完成");
        if (launch)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(exe);
                psi.WorkingDirectory = installDir;
                Process.Start(psi);
            }
            catch { }
        }
    }

    static void CreateShortcut(string shortcutPath, string targetPath, string workingDir)
    {
        try
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            dynamic shell = Activator.CreateInstance(shellType);
            dynamic shortcut = shell.CreateShortcut(shortcutPath);
            shortcut.TargetPath = targetPath;
            shortcut.WorkingDirectory = workingDir;
            shortcut.IconLocation = targetPath + ",0";
            shortcut.Description = "Aerial TV";
            shortcut.Save();
        }
        catch { /* 快捷方式失败不阻断安装 */ }
    }

    [STAThread]
    static void Main(string[] args)
    {
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "AM-TV");
        bool launch = true;
        bool silent = false;
        bool shortcut = true;

        foreach (string arg in args)
        {
            if (arg.StartsWith("/dir=", StringComparison.OrdinalIgnoreCase)) dir = arg.Substring(5).Trim('"');
            else if (arg.Equals("/nolaunch", StringComparison.OrdinalIgnoreCase)) launch = false;
            else if (arg.Equals("/silent", StringComparison.OrdinalIgnoreCase)) silent = true;
            else if (arg.Equals("/noshortcut", StringComparison.OrdinalIgnoreCase)) shortcut = false;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupForm(dir, launch, silent, shortcut));
    }
}
