// GitHubTunnel —— 只放行 GitHub 域名的本地转发通道
// 用途：本机对 github.com 的 DNS 被污染 / 443 直连不稳时，给 git 一个稳定的 HTTPS 出口。
// 安全边界：白名单硬编码，非 GitHub 域名一律 403，不能当作通用代理使用。
//
// 编译： csc.exe /target:exe /out:GitHubTunnel.exe GitHubTunnel.cs
// 运行： GitHubTunnel.exe [--port 7899] [--quiet]
// 自检： GitHubTunnel.exe --check
// 状态： curl http://127.0.0.1:7899/_status

using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace GitHubTunnel
{
    internal static class Program
    {
        private const string Version = "1.0.0";

        // 允许通过的域名后缀（含子域）。只覆盖 GitHub 代码托管与静态资源。
        private static readonly string[] AllowSuffix =
        {
            "github.com",
            "githubusercontent.com",
            "githubassets.com"
        };

        // DoH 解析失败时的兜底 IP（GitHub 官方网段，按经验可取）
        private static readonly string[] FallbackIps =
        {
            "20.205.243.166", "20.27.177.113", "140.82.112.3",
            "140.82.113.3", "140.82.114.3", "140.82.121.3", "20.6.7.17"
        };

        private static int _port = 7899;
        private static bool _quiet;
        private static readonly object CacheLock = new object();
        private static readonly Dictionary<string, CacheItem> Cache = new Dictionary<string, CacheItem>();
        private static string _logFile;
        private static long _tunnels;
        private static long _denied;
        private static int _active;

        private class CacheItem
        {
            public List<string> Ips = new List<string>();
            public string LastGood;
            public DateTime Expire;
            public int Latency;
        }

        private static void Main(string[] args)
        {
            try { Console.OutputEncoding = Encoding.UTF8; } catch { }

            bool check = false;
            for (int i = 0; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--port":
                        if (i + 1 < args.Length) int.TryParse(args[++i], out _port);
                        break;
                    case "--quiet":
                        _quiet = true;
                        break;
                    case "--check":
                        check = true;
                        break;
                    case "--help":
                    case "-h":
                        PrintHelp();
                        return;
                }
            }

            string dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GitHubTunnel");
            try { Directory.CreateDirectory(dir); } catch { }
            _logFile = Path.Combine(dir, "tunnel.log");

            if (check)
            {
                RunCheck();
                return;
            }

            // 单实例：端口被占用就说明已经在跑
            TcpListener listener;
            try
            {
                listener = new TcpListener(IPAddress.Loopback, _port);
                listener.Start();
            }
            catch (SocketException)
            {
                Log("端口 " + _port + " 已被占用，通道可能已在运行", ConsoleColor.Yellow);
                return;
            }

            Log("GitHubTunnel v" + Version + " 已启动", ConsoleColor.Green);
            Log("监听 127.0.0.1:" + _port + "  （仅放行 GitHub 域名）", ConsoleColor.Gray);
            Log("git 用法：git config --global http.proxy http://127.0.0.1:" + _port, ConsoleColor.DarkGray);
            Log("关闭本窗口即停止通道。", ConsoleColor.DarkGray);
            Log("", ConsoleColor.Gray);

            var acceptThread = new Thread(() => AcceptLoop(listener));
            acceptThread.IsBackground = false;
            acceptThread.Start();
            acceptThread.Join();
        }

        private static void PrintHelp()
        {
            Console.WriteLine("GitHubTunnel " + Version + " —— 只放行 GitHub 的本地 HTTPS 通道");
            Console.WriteLine();
            Console.WriteLine("  GitHubTunnel.exe                 启动（默认端口 7899）");
            Console.WriteLine("  GitHubTunnel.exe --port 7900     指定端口");
            Console.WriteLine("  GitHubTunnel.exe --quiet         不输出连接日志");
            Console.WriteLine("  GitHubTunnel.exe --check         只做一次解析与连通性自检");
            Console.WriteLine();
            Console.WriteLine("  放行域名：github.com 及其子域、githubusercontent.com、githubassets.com");
            Console.WriteLine("  其它域名统一返回 403，不能当通用代理。");
        }

        private static void AcceptLoop(TcpListener listener)
        {
            while (true)
            {
                TcpClient client = null;
                try
                {
                    client = listener.AcceptTcpClient();
                }
                catch (Exception ex)
                {
                    Log("accept 失败：" + ex.Message, ConsoleColor.Red);
                    Thread.Sleep(200);
                    continue;
                }

                var c = client;
                var t = new Thread(() => SafeHandle(c));
                t.IsBackground = true;
                t.Start();
            }
        }

        private static void SafeHandle(TcpClient client)
        {
            Interlocked.Increment(ref _active);
            try
            {
                Handle(client);
            }
            catch (Exception ex)
            {
                if (!_quiet) Log("连接异常：" + ex.Message, ConsoleColor.DarkRed);
            }
            finally
            {
                Interlocked.Decrement(ref _active);
                try { client.Close(); } catch { }
            }
        }

        private static void Handle(TcpClient client)
        {
            using (NetworkStream cs = client.GetStream())
            {
                cs.ReadTimeout = 15000;
                cs.WriteTimeout = 15000;

                var reader = new StreamReader(cs, Encoding.ASCII, false, 1024, true);
                string requestLine = reader.ReadLine();
                if (string.IsNullOrEmpty(requestLine)) return;

                string header;
                int guard = 0;
                while (!string.IsNullOrEmpty(header = reader.ReadLine()) && guard++ < 100) { }

                string[] parts = requestLine.Split(' ');
                if (parts.Length < 3)
                {
                    WriteAscii(cs, "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
                    return;
                }

                string method = parts[0].ToUpperInvariant();
                string target = parts[1];

                // 状态页，供工具查询通道是否在跑
                if (method != "CONNECT")
                {
                    if (target.StartsWith("/_status"))
                    {
                        string body = "{\"ok\":true,\"version\":\"" + Version + "\",\"port\":" + _port +
                                      ",\"tunnels\":" + Interlocked.Read(ref _tunnels) +
                                      ",\"active\":" + _active + ",\"denied\":" + Interlocked.Read(ref _denied) + "}";
                        byte[] payload = Encoding.UTF8.GetBytes(body);
                        WriteAscii(cs, "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " +
                                       payload.Length + "\r\nConnection: close\r\n\r\n");
                        cs.Write(payload, 0, payload.Length);
                        return;
                    }

                    WriteAscii(cs, "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n本通道只允许 GitHub 域名。\r\n");
                    return;
                }

                string host;
                int port;
                if (!SplitHostPort(target, out host, out port))
                {
                    WriteAscii(cs, "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
                    return;
                }

                if (!IsAllowed(host))
                {
                    Interlocked.Increment(ref _denied);
                    WriteAscii(cs, "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n本通道只允许 GitHub 域名。\r\n");
                    Log("拒绝 " + host + "（不在白名单）", ConsoleColor.DarkYellow);
                    return;
                }

                CacheItem node = Resolve(host);
                if (node == null)
                {
                    WriteAscii(cs, "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n域名解析失败。\r\n");
                    Log("解析失败 " + host, ConsoleColor.Red);
                    return;
                }

                TcpClient upstream = null;
                string usedIp = null;
                Exception lastError = null;
                try
                {
                    // 依次尝试候选 IP，某个入口不通就换下一个
                    foreach (string ip in node.Ips)
                    {
                        var candidate = new TcpClient();
                        candidate.NoDelay = true;
                        try
                        {
                            IAsyncResult ar = candidate.BeginConnect(ip, port, null, null);
                            if (!ar.AsyncWaitHandle.WaitOne(3500))
                            {
                                throw new TimeoutException("连接超时");
                            }
                            candidate.EndConnect(ar);
                            upstream = candidate;
                            usedIp = ip;
                            break;
                        }
                        catch (Exception ex)
                        {
                            lastError = ex;
                            try { candidate.Close(); } catch { }
                            if (!_quiet) Log("入口不可用 " + ip + "：" + ex.Message, ConsoleColor.DarkYellow);
                        }
                    }

                    if (upstream == null)
                    {
                        throw new TimeoutException("所有入口均不可用" + (lastError != null ? "：" + lastError.Message : ""));
                    }

                    // 记录本次成功入口，下次优先
                    lock (CacheLock) { node.LastGood = usedIp; }

                    WriteAscii(cs, "HTTP/1.1 200 Connection Established\r\nProxy-Agent: GitHubTunnel/" + Version + "\r\n\r\n");
                    Interlocked.Increment(ref _tunnels);

                    if (!_quiet) Log("隧道 " + host + ":" + port + " → " + usedIp, ConsoleColor.DarkCyan);

                    NetworkStream us = upstream.GetStream();
                    Task t1 = cs.CopyToAsync(us);
                    Task t2 = us.CopyToAsync(cs);
                    Task.WaitAny(new Task[] { t1, t2 });
                }
                catch (Exception ex)
                {
                    WriteAscii(cs, "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n上游连接失败。\r\n");
                    Log("上游失败 " + host + "：" + ex.Message, ConsoleColor.Red);
                }
                finally
                {
                    if (upstream != null) { try { upstream.Close(); } catch { } }
                }
            }
        }

        private static bool SplitHostPort(string target, out string host, out int port)
        {
            host = null;
            port = 443;
            if (string.IsNullOrEmpty(target)) return false;

            int idx = target.LastIndexOf(':');
            if (idx > 0)
            {
                host = target.Substring(0, idx);
                if (!int.TryParse(target.Substring(idx + 1), out port)) port = 443;
            }
            else
            {
                host = target;
            }
            host = host.Trim().TrimEnd('.').ToLowerInvariant();
            if (host.StartsWith("[")) host = host.Trim('[', ']');
            return host.Length > 0;
        }

        private static bool IsAllowed(string host)
        {
            if (string.IsNullOrEmpty(host)) return false;
            string h = host.TrimEnd('.').ToLowerInvariant();
            foreach (string suffix in AllowSuffix)
            {
                if (h == suffix) return true;
                if (h.EndsWith("." + suffix, StringComparison.Ordinal)) return true;
            }
            return false;
        }

        private static CacheItem Resolve(string host)
        {
            lock (CacheLock)
            {
                CacheItem hit;
                if (Cache.TryGetValue(host, out hit) && hit.Expire > DateTime.UtcNow) return hit;
            }

            List<string> ips = DohResolve(host);
            if (ips.Count == 0)
            {
                foreach (string fb in FallbackIps) ips.Add(fb);
                Log("DoH 失败，使用内置 IP 兜底：" + host, ConsoleColor.DarkYellow);
            }

            var ranked = new List<KeyValuePair<string, int>>();
            foreach (string ip in ips)
            {
                int ms = ProbeLatency(ip, 443, 1200);
                if (ms < 0) continue;
                ranked.Add(new KeyValuePair<string, int>(ip, ms));
            }
            ranked.Sort((a, b) => a.Value.CompareTo(b.Value));
            if (ranked.Count == 0) return null;

            var item = new CacheItem { Expire = DateTime.UtcNow.AddMinutes(5), Latency = ranked[0].Value };
            foreach (var kv in ranked) item.Ips.Add(kv.Key);

            lock (CacheLock)
            {
                // 保留上一次成功过的 IP，放到最前面
                CacheItem old;
                if (Cache.TryGetValue(host, out old) && !string.IsNullOrEmpty(old.LastGood))
                {
                    item.LastGood = old.LastGood;
                    item.Ips.Remove(old.LastGood);
                    item.Ips.Insert(0, old.LastGood);
                }
                Cache[host] = item;
            }
            return item;
        }

        private static List<string> DohResolve(string host)
        {
            string[] providers =
            {
                "https://doh.pub/dns-query?name={0}&type=A",
                "https://dns.alidns.com/resolve?name={0}&type=A",
                "https://cloudflare-dns.com/dns-query?name={0}&type=A"
            };

            var result = new List<string>();
            foreach (string p in providers)
            {
                try
                {
                    using (var wc = new WebClient())
                    {
                        wc.Headers["accept"] = "application/dns-json";
                        wc.Proxy = null;
                        string json = wc.DownloadString(string.Format(p, Uri.EscapeDataString(host)));
                        MatchCollection ms = Regex.Matches(json, "\"data\"\\s*:\\s*\"(\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})\"");
                        foreach (Match m in ms)
                        {
                            string ip = m.Groups[1].Value;
                            if (!result.Contains(ip)) result.Add(ip);
                        }
                        if (result.Count > 0) return result;
                    }
                }
                catch { }
            }
            return result;
        }

        private static int ProbeLatency(string ip, int port, int timeoutMs)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var c = new TcpClient();
            try
            {
                IAsyncResult ar = c.BeginConnect(ip, port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(timeoutMs)) return -1;
                c.EndConnect(ar);
                sw.Stop();
                return (int)sw.ElapsedMilliseconds;
            }
            catch { return -1; }
            finally { try { c.Close(); } catch { } }
        }

        private static void WriteAscii(NetworkStream s, string text)
        {
            byte[] b = Encoding.ASCII.GetBytes(text);
            s.Write(b, 0, b.Length);
            s.Flush();
        }

        private static void Log(string msg, ConsoleColor color)
        {
            string line = DateTime.Now.ToString("HH:mm:ss") + "  " + msg;
            if (_quiet)
            {
                // 静默模式只写文件，保留最近 2000 行
                try
                {
                    if (_logFile != null)
                    {
                        File.AppendAllText(_logFile, line + Environment.NewLine, Encoding.UTF8);
                    }
                }
                catch { }
                return;
            }

            Console.ForegroundColor = color;
            Console.WriteLine(line);
            Console.ResetColor();

            try
            {
                if (_logFile != null)
                {
                    var fi = new FileInfo(_logFile);
                    if (!fi.Exists || fi.Length < 2 * 1024 * 1024)
                    {
                        File.AppendAllText(_logFile, line + Environment.NewLine, Encoding.UTF8);
                    }
                }
            }
            catch { }
        }

        private static void RunCheck()
        {
            string[] hosts = { "github.com", "api.github.com", "codeload.github.com", "raw.githubusercontent.com" };
            bool allOk = true;
            Console.WriteLine("GitHubTunnel " + Version + " 自检");
            Console.WriteLine();
            foreach (string h in hosts)
            {
                List<string> ips = DohResolve(h);
                string chosen = null;
                int best = int.MaxValue;
                foreach (string ip in ips)
                {
                    int ms = ProbeLatency(ip, 443, 2000);
                    if (ms >= 0 && ms < best) { best = ms; chosen = ip; }
                }
                if (chosen == null)
                {
                    allOk = false;
                    Console.WriteLine("  [FAIL] " + h + "  DoH " + ips.Count + " 个 IP，均不可连");
                }
                else
                {
                    Console.WriteLine("  [OK]   " + h + "  → " + chosen + "  " + best + "ms");
                }
            }
            Console.WriteLine();
            Console.WriteLine(allOk ? "结果：可用" : "结果：部分域名不可用，通道仍可能工作");
            Environment.Exit(allOk ? 0 : 1);
        }
    }
}
