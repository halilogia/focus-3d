using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace Focus3D
{
    internal static class Program
    {
        private const int DefaultPort = 41735;
        private const string MutexName = "Local\\Focus3D_App_Launcher";

        [STAThread]
        private static int Main(string[] args)
        {
            bool noOpen = false;
            foreach (string a in args)
            {
                if (string.Equals(a, "--no-open", StringComparison.OrdinalIgnoreCase)) noOpen = true;
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    if (!noOpen) AppOpener.OpenApp(AppOpener.ReadPort());
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                string root = AppDomain.CurrentDomain.BaseDirectory;
                string dist = Path.Combine(root, "dist");

                if (!File.Exists(Path.Combine(dist, "index.html")))
                {
                    if (!BuildDist(root) || !File.Exists(Path.Combine(dist, "index.html")))
                    {
                        MessageBox.Show(
                            "Focus 3D derlenemedi. L\u00FCtfen Node.js'in kurulu oldu\u011Fundan emin olun ve proje klas\u00F6r\u00FCnde 'npm install' ard\u0131ndan 'npm run build' komutlar\u0131n\u0131 \u00E7al\u0131\u015Ft\u0131r\u0131n.",
                            "Focus 3D",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                        return 1;
                    }
                }

                StaticServer server;
                try
                {
                    server = new StaticServer(dist, DefaultPort);
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "Yerel sunucu ba\u015Flat\u0131lamad\u0131: " + ex.Message,
                        "Focus 3D",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    return 1;
                }

                server.Start();
                AppOpener.WritePort(server.Port);

                if (!noOpen) AppOpener.OpenApp(server.Port);

                Application.Run(new TrayContext(server));
            }
            return 0;
        }

        private static bool BuildDist(string root)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c npm run build");
                psi.WorkingDirectory = root;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                psi.UseShellExecute = false;
                using (Process p = Process.Start(psi))
                {
                    if (p == null) return false;
                    if (!p.WaitForExit(120000))
                    {
                        try { p.Kill(); } catch { }
                        return false;
                    }
                    return p.ExitCode == 0;
                }
            }
            catch
            {
                return false;
            }
        }
    }

    internal static class AppOpener
    {
        private static string PortFile
        {
            get { return Path.Combine(Path.GetTempPath(), "focus3d-port.txt"); }
        }

        public static int ReadPort()
        {
            try
            {
                int port;
                if (File.Exists(PortFile) && int.TryParse(File.ReadAllText(PortFile).Trim(), out port) && port > 0 && port < 65536)
                    return port;
            }
            catch { }
            return 41735;
        }

        public static void WritePort(int port)
        {
            try { File.WriteAllText(PortFile, port.ToString()); } catch { }
        }

        public static void DeletePortFile()
        {
            try { if (File.Exists(PortFile)) File.Delete(PortFile); } catch { }
        }

        private static string FindBrowser()
        {
            string pf = Environment.GetEnvironmentVariable("ProgramFiles");
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
            string local = Environment.GetEnvironmentVariable("LocalAppData");
            List<string> candidates = new List<string>();
            if (!string.IsNullOrEmpty(pf86)) candidates.Add(Path.Combine(pf86, "Microsoft\\Edge\\Application\\msedge.exe"));
            if (!string.IsNullOrEmpty(pf)) candidates.Add(Path.Combine(pf, "Microsoft\\Edge\\Application\\msedge.exe"));
            if (!string.IsNullOrEmpty(pf)) candidates.Add(Path.Combine(pf, "Google\\Chrome\\Application\\chrome.exe"));
            if (!string.IsNullOrEmpty(pf86)) candidates.Add(Path.Combine(pf86, "Google\\Chrome\\Application\\chrome.exe"));
            if (!string.IsNullOrEmpty(local)) candidates.Add(Path.Combine(local, "Google\\Chrome\\Application\\chrome.exe"));
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
            return null;
        }

        public static void OpenApp(int port)
        {
            string url = "http://127.0.0.1:" + port + "/";
            string browser = FindBrowser();
            if (browser != null)
            {
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo(browser, "--app=" + url + " --window-size=1440,900");
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                    return;
                }
                catch { }
            }
            OpenInBrowser(port);
        }

        public static void OpenInBrowser(int port)
        {
            string url = "http://127.0.0.1:" + port + "/";
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(url);
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            catch { }
        }
    }

    internal sealed class StaticServer
    {
        private readonly string _root;
        private readonly TcpListener _listener;
        private Thread _thread;
        private volatile bool _stopped;

        public int Port { get; private set; }

        private static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".htm", "text/html; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" },
            { ".mjs", "text/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".svg", "image/svg+xml" },
            { ".png", "image/png" },
            { ".jpg", "image/jpeg" },
            { ".jpeg", "image/jpeg" },
            { ".webp", "image/webp" },
            { ".gif", "image/gif" },
            { ".ico", "image/x-icon" },
            { ".json", "application/json; charset=utf-8" },
            { ".map", "application/json; charset=utf-8" },
            { ".txt", "text/plain; charset=utf-8" },
            { ".woff", "font/woff" },
            { ".woff2", "font/woff2" },
            { ".ttf", "font/ttf" },
            { ".wasm", "application/wasm" }
        };

        public StaticServer(string root, int preferredPort)
        {
            _root = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
            TcpListener l = new TcpListener(IPAddress.Loopback, preferredPort);
            try
            {
                l.Start();
            }
            catch (SocketException)
            {
                l = new TcpListener(IPAddress.Loopback, 0);
                l.Start();
            }
            _listener = l;
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
        }

        public void Start()
        {
            _thread = new Thread(AcceptLoop);
            _thread.IsBackground = true;
            _thread.Name = "Focus3D-Http";
            _thread.Start();
        }

        public void Stop()
        {
            _stopped = true;
            try { _listener.Stop(); } catch { }
        }

        private void AcceptLoop()
        {
            while (!_stopped)
            {
                TcpClient client;
                try
                {
                    client = _listener.AcceptTcpClient();
                }
                catch
                {
                    if (_stopped) return;
                    continue;
                }
                ThreadPool.QueueUserWorkItem(delegate(object state) { Handle((TcpClient)state); }, client);
            }
        }

        private void Handle(TcpClient client)
        {
            try
            {
                using (client)
                {
                    client.ReceiveTimeout = 5000;
                    client.SendTimeout = 15000;
                    NetworkStream stream = client.GetStream();

                    string requestLine = ReadRequestLine(stream);
                    if (requestLine == null) return;

                    string[] parts = requestLine.Split(' ');
                    if (parts.Length < 2) { WriteSimple(stream, 400, "Bad Request"); return; }

                    string method = parts[0].ToUpperInvariant();
                    bool head = method == "HEAD";
                    if (method != "GET" && !head) { WriteSimple(stream, 405, "Method Not Allowed"); return; }

                    string target = parts[1];
                    int q = target.IndexOfAny(new char[] { '?', '#' });
                    if (q >= 0) target = target.Substring(0, q);

                    string decoded;
                    try { decoded = Uri.UnescapeDataString(target); }
                    catch { WriteSimple(stream, 400, "Bad Request"); return; }

                    string file = ResolvePath(decoded);
                    if (file == null) { WriteSimple(stream, 404, "Not Found"); return; }

                    string ext = Path.GetExtension(file);
                    string contentType;
                    if (!Mime.TryGetValue(ext, out contentType)) contentType = "application/octet-stream";

                    using (FileStream fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    {
                        StringBuilder sb = new StringBuilder();
                        sb.Append("HTTP/1.1 200 OK\r\n");
                        sb.Append("Content-Type: ").Append(contentType).Append("\r\n");
                        sb.Append("Content-Length: ").Append(fs.Length).Append("\r\n");
                        sb.Append("Cache-Control: no-cache\r\n");
                        sb.Append("X-Content-Type-Options: nosniff\r\n");
                        sb.Append("X-Frame-Options: DENY\r\n");
                        sb.Append("Referrer-Policy: no-referrer\r\n");
                        sb.Append("Connection: close\r\n\r\n");
                        byte[] header = Encoding.ASCII.GetBytes(sb.ToString());
                        stream.Write(header, 0, header.Length);

                        if (!head)
                        {
                            byte[] buf = new byte[65536];
                            int n;
                            while ((n = fs.Read(buf, 0, buf.Length)) > 0)
                            {
                                stream.Write(buf, 0, n);
                            }
                        }
                    }
                    stream.Flush();
                }
            }
            catch
            {
                // client disconnects and timeouts are expected
            }
        }

        private string ResolvePath(string urlPath)
        {
            if (urlPath.IndexOf('\0') >= 0 || urlPath.IndexOf(':') >= 0) return null;

            string rel = urlPath.Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
            string[] segments = rel.Split(new char[] { Path.DirectorySeparatorChar }, StringSplitOptions.RemoveEmptyEntries);
            foreach (string seg in segments)
            {
                if (seg == "..") return null;
            }

            string index = Path.Combine(_root, "index.html");
            if (segments.Length == 0) return File.Exists(index) ? index : null;

            string full;
            try { full = Path.GetFullPath(Path.Combine(_root, string.Join(Path.DirectorySeparatorChar.ToString(), segments))); }
            catch { return null; }

            if (!full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) return null;
            if (File.Exists(full)) return full;

            // SPA fallback only for extension-less routes
            if (string.IsNullOrEmpty(Path.GetExtension(full)) && File.Exists(index)) return index;
            return null;
        }

        private static string ReadRequestLine(NetworkStream stream)
        {
            // Read headers until blank line (max 16 KB); only the request line is used.
            byte[] buf = new byte[16384];
            int total = 0;
            while (total < buf.Length)
            {
                int n = stream.Read(buf, total, buf.Length - total);
                if (n <= 0) break;
                total += n;
                if (total >= 4 && IndexOfHeaderEnd(buf, total) >= 0) break;
            }
            if (total == 0) return null;
            string text = Encoding.ASCII.GetString(buf, 0, total);
            int eol = text.IndexOf("\r\n", StringComparison.Ordinal);
            return eol > 0 ? text.Substring(0, eol) : text.Trim();
        }

        private static int IndexOfHeaderEnd(byte[] buf, int len)
        {
            for (int i = 0; i + 3 < len; i++)
            {
                if (buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10) return i;
            }
            return -1;
        }

        private static void WriteSimple(NetworkStream stream, int code, string text)
        {
            byte[] body = Encoding.UTF8.GetBytes(text);
            string header = "HTTP/1.1 " + code + " " + text + "\r\n" +
                            "Content-Type: text/plain; charset=utf-8\r\n" +
                            "Content-Length: " + body.Length + "\r\n" +
                            "Cache-Control: no-cache\r\n" +
                            "X-Content-Type-Options: nosniff\r\n" +
                            "X-Frame-Options: DENY\r\n" +
                            "Referrer-Policy: no-referrer\r\n" +
                            "Connection: close\r\n\r\n";
            byte[] h = Encoding.ASCII.GetBytes(header);
            stream.Write(h, 0, h.Length);
            stream.Write(body, 0, body.Length);
            stream.Flush();
        }
    }

    internal sealed class TrayContext : ApplicationContext
    {
        private readonly StaticServer _server;
        private readonly NotifyIcon _tray;

        public TrayContext(StaticServer server)
        {
            _server = server;

            Icon icon;
            try { icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { icon = SystemIcons.Application; }

            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem open = new ToolStripMenuItem("Focus 3D'yi A\u00E7");
            open.Click += delegate { AppOpener.OpenApp(_server.Port); };
            ToolStripMenuItem browser = new ToolStripMenuItem("Taray\u0131c\u0131da A\u00E7");
            browser.Click += delegate { AppOpener.OpenInBrowser(_server.Port); };
            ToolStripMenuItem exit = new ToolStripMenuItem("\u00C7\u0131k\u0131\u015F");
            exit.Click += delegate { Quit(); };
            menu.Items.Add(open);
            menu.Items.Add(browser);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exit);

            _tray = new NotifyIcon();
            _tray.Icon = icon;
            _tray.Text = "Focus 3D";
            _tray.ContextMenuStrip = menu;
            _tray.Visible = true;
            _tray.DoubleClick += delegate { AppOpener.OpenApp(_server.Port); };
        }

        private void Quit()
        {
            _server.Stop();
            AppOpener.DeletePortFile();
            _tray.Visible = false;
            _tray.Dispose();
            ExitThread();
        }
    }
}
