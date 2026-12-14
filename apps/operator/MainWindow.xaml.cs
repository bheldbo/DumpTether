using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

namespace DumpTether.Operator;

public partial class MainWindow : Window
{
    private readonly DispatcherTimer expiry = new() { Interval = TimeSpan.FromMinutes(5) };
    private readonly Connection? connection;
    private CancellationTokenSource? active;
    private Report? snapshot;

    [STAThread]
    public static int Main(string[] args)
    {
        if (args is ["--verify"])
        {
            // Validate the same transport and contract without rendering or printing account data.
            try
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
                var report = Connection.Load().Read(timeout.Token).GetAwaiter().GetResult();
                return report.Stats != null && report.Host.Ready && report.Services.Length > 0 ? 0 : 2;
            }
            catch { return 1; }
        }
        var app = new Application();
        return app.Run(new MainWindow());
    }

    public MainWindow()
    {
        InitializeComponent();
        expiry.Tick += (_, _) => Reset("Snapshot expired. Refresh to reconnect.");
        StateChanged += (_, _) => {
            if (WindowState == WindowState.Minimized && (active != null || snapshot != null))
                Reset("Snapshot cleared while minimized.");
        };
        Closed += (_, _) => Reset("");
        try
        {
            connection = Connection.Load();
            Target.Text = $"{connection.User}@{connection.Host}    /    SSH";
            Preview.Text = $"Host   {connection.User}@{connection.Host}\nKey    ~/.ssh/{connection.IdentityFile}\n\n{Connection.Command}";
            Reset("Ready to connect. Review the SSH request before connecting.");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Text.Json.JsonException or InvalidDataException)
        {
            Status.Text = "Check connection.local.json next to this app, then reopen. See the operator README.";
            Refresh.IsEnabled = false;
        }
    }

    private void Disconnect(object sender, RoutedEventArgs e) => Reset("Snapshot cleared.");

    private void Reset(string message)
    {
        expiry.Stop();
        active?.Cancel();
        active = null;
        snapshot = null;
        Services.ItemsSource = Users.ItemsSource = null;
        Search.Clear();
        Search.IsEnabled = false;
        Clear.IsEnabled = false;
        Refresh.IsEnabled = connection != null;
        Refresh.Content = "Connect via SSH";
        Metrics.Children.Clear();
        Machine.Children.Clear();
        Count.Text = ContainerStatus.Text = Readiness.Text = "";
        Status.Text = message;
        Tabs.SelectedIndex = 0;
    }

    private async void Connect(object sender, RoutedEventArgs e)
    {
        if (active != null || connection == null) return;
        var tab = Tabs.SelectedIndex;
        Reset("Requesting a fresh snapshot over SSH…");
        using var request = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        active = request;
        Clear.IsEnabled = true;
        Refresh.IsEnabled = false;
        try
        {
            var report = await connection.Read(request.Token);
            if (active != request) return;
            request.Token.ThrowIfCancellationRequested();
            ShowReport(report);
            Tabs.SelectedIndex = tab == 3 ? 0 : tab;
            expiry.Start();
            Refresh.Content = "Refresh";
            Refresh.IsEnabled = true;
            active = null;
        }
        catch (Exception error)
        {
            if (active != request) return;
            Reset(request.IsCancellationRequested ? "SSH request timed out." : error switch {
                UnauthorizedAccessException => "SSH refused the request. Check the trusted host key, connection and loaded SSH identity.",
                FileNotFoundException => "SSH identity file missing. Check the configured key in your .ssh folder.",
                InvalidDataException or System.Text.Json.JsonException => "Report format not recognized. Check the installed report version.",
                System.ComponentModel.Win32Exception => "Windows OpenSSH could not start.",
                _ => "No report available. Check the connection and the server report installation."
            });
        }
    }

    private static void Tile(Panel panel, string label, object value, string background)
    {
        var stack = new StackPanel();
        stack.Children.Add(new TextBlock { Text = label, FontSize = 13, TextWrapping = TextWrapping.Wrap });
        stack.Children.Add(new TextBlock { Text = value.ToString(), FontSize = 22, FontWeight = FontWeights.SemiBold });
        panel.Children.Add(new Border {
            Child = stack, Padding = new Thickness(12), Margin = new Thickness(0,0,9,10),
            Background = (Brush)new BrushConverter().ConvertFromString(background)!,
            BorderBrush = Brushes.MidnightBlue, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(5)
        });
    }

    internal void ShowReport(Report report)
    {
        snapshot = report;
        var s = report.Stats;
        var h = report.Host;
        Status.Text = s == null
            ? "Account statistics unavailable. Check the API container and CLI installation."
            : $"{h.Name}    •    Snapshot from {s.GeneratedAt.LocalDateTime:g}    •    {(h.Ready ? "API ready" : "Readiness check failed")}";
        if (s != null)
        {
            Tile(Metrics, "Registered users", s.RegisteredUserCount, "#FFED76");
            Tile(Metrics, "Active accounts", s.ActiveUserCount, "#A1F2C2");
            Tile(Metrics, "Confirmed emails", s.ConfirmedUserCount, "#D0EBFF");
            Tile(Metrics, "Boards", s.BoardCount, "#FFDCB6");
            Tile(Metrics, "Active sessions", s.ActiveSessionCount, "#F4F7FF");
            Tile(Metrics, "Recent sessions", s.RecentlySeenSessionCount, "#F4F7FF");
            Tile(Metrics, "Active tasks", s.ActiveTaskCount, "#F4F7FF");
            Tile(Metrics, "Archived tasks", s.ArchivedTaskCount, "#F4F7FF");
        }
        Tile(Machine, $"1 min load · {h.Cores} cores", $"{h.Load1:N2}", "#F4F7FF");
        Tile(Machine, $"RAM free · {h.MemoryTotalMiB/1024:N1} GiB total", $"{h.MemoryFreeMiB/1024:N1} GiB", "#F4F7FF");
        Tile(Machine, $"Disk free · {h.DiskTotalGiB:N0} GiB total", $"{h.DiskFreeGiB:N1} GiB", "#F4F7FF");
        Tile(Machine, "Uptime", $"{h.UptimeSeconds/86400:N1} days", "#F4F7FF");
        Readiness.Text = $"{h.Name}    /    {(h.Ready ? "API ready" : "API readiness unavailable or unhealthy")}    /    " +
            (report.Services.Length == 0 ? "Docker status unavailable" :
            $"{report.Services.Count(x => x.State == "running")} of {report.Services.Length} containers running");
        ContainerStatus.Text = report.Services.Length == 0 ? "No Docker status returned." : "A dash means no Docker health check was reported.";
        Services.ItemsSource = report.Services;
        Search.IsEnabled = s != null;
        Filter(null, null);
    }

    private void Filter(object? sender, TextChangedEventArgs? e)
    {
        if (snapshot == null) return;
        var rows = snapshot.Users.Where(x => x.Email.Contains(Search.Text.Trim(), StringComparison.OrdinalIgnoreCase)).ToArray();
        Users.ItemsSource = rows;
        Count.Text = snapshot.Stats == null ? "Unavailable" : $"{rows.Length} of {snapshot.Users.Length} loaded" +
            (snapshot.Stats.RegisteredUserCount > snapshot.Users.Length ? $" ({snapshot.Stats.RegisteredUserCount} total)" : "");
    }
}
