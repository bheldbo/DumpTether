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
        if (args is ["--verify" or "--verify-health"])
        {
            // Validate the same transport and contract without rendering or printing account data.
            try
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
                var report = Connection.Load().Read(timeout.Token).GetAwaiter().GetResult();
                if (args[0] == "--verify-health")
                    return Monitoring.ServerWarnings(report).Any() || Monitoring.BackupWarnings(report.Backup).Any() ? 2 : 0;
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
            if (connection.EnableActions) Preview.Text += $"\n\nConfirmed account actions only\n{Connection.ActionCommand}\nAccount ID, email, selected action and reason travel over SSH standard input.";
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
        if (active != null && !Tabs.IsEnabled && message.Length > 0)
            message = "Action outcome unknown. Check the audit log before retrying.";
        active?.Cancel();
        active = null;
        snapshot = null;
        Services.ItemsSource = Users.ItemsSource = null;
        ClearDetails();
        Search.Clear();
        Search.IsEnabled = false;
        Clear.IsEnabled = false;
        Refresh.IsEnabled = connection != null;
        Refresh.Content = "Connect via SSH";
        Metrics.Children.Clear();
        Machine.Children.Clear();
        Backups.Children.Clear();
        Schedule.Text = Warnings.Text = "";
        Warnings.Visibility = Visibility.Collapsed;
        Overview.ScrollToTop();
        Count.Text = ContainerStatus.Text = Readiness.Text = "";
        Status.Text = message;
        Tabs.IsEnabled = true;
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
        stack.Children.Add(new TextBlock { Text = value.ToString(), FontSize = 22, FontWeight = FontWeights.SemiBold,
            TextWrapping = TextWrapping.Wrap });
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
        var backupWarnings = Monitoring.BackupWarnings(report.Backup).ToArray();
        var warnings = backupWarnings.Concat(Monitoring.ServerWarnings(report)).ToArray();
        var summary = warnings.Length == 0 ? "Local checks passed" : $"Review Overview ({warnings.Length})";
        Status.Text = $"{h.Name}    •    {(s == null ? "Partial snapshot" : $"Snapshot from {s.GeneratedAt.LocalDateTime:g}")}    •    {summary}";
        if (warnings.Length > 0)
        {
            Warnings.Text = string.Join("\n", warnings.Select(message => "•  " + message));
            Warnings.Visibility = Visibility.Visible;
        }
        if (report.Backup is { } backup)
        {
            var passed = backupWarnings.Length == 0;
            Tile(Backups, "Local checks", passed ? "Passed" : "Review", passed ? "#A1F2C2" : "#FFDCB6");
            Tile(Backups, "Latest dump age", backup.Age, "#F4F7FF");
            Tile(Backups, "Latest dump size", backup.Size, "#F4F7FF");
            Tile(Backups, "Retained dumps", backup.Count, "#F4F7FF");
            static string Local(DateTimeOffset? date) => date?.LocalDateTime.ToString("dd MMM yyyy HH:mm") ?? "Unknown";
            Schedule.Text = $"Latest dump · {Local(backup.LatestUtc)}      Restore verified · {Local(backup.RestoreVerifiedUtc)}\n" +
                $"Next run · {Local(backup.NextUtc)}      Timer · {(backup.TimerActive ? "active" : "inactive")}, " +
                $"{(backup.TimerEnabled ? "enabled" : "disabled")}      Last result · {backup.LastResult ?? "unknown"}";
        }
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

    private void ClearDetails()
    {
        Details.Visibility = Visibility.Collapsed;
        AccountTitle.Text = LoginTime.Text = Device.Text = Country.Text = Eligibility.Text = "";
        Reason.Clear();
    }

    private void SelectAccount(object sender, SelectionChangedEventArgs e)
    {
        ClearDetails();
        if (Users.SelectedItem is not Account row) return;
        Details.Visibility = Visibility.Visible;
        AccountTitle.Text = row.Email;
        LoginTime.Text = row.LastLogin;
        Device.Text = row.Device;
        Country.Text = row.Country;
        var enabled = connection?.EnableActions == true && row.Id.HasValue && row.Id != Guid.Empty;
        Actions.Visibility = enabled ? Visibility.Visible : Visibility.Collapsed;
        Eligibility.Text = enabled
            ? (CanReset(row) ? "A reset link goes only to the confirmed email." :
                "Reset requires an active, confirmed password account.") + " Enter an audit reason below. Do not include passwords."
            : "Read-only access. Account actions require an updated server and EnableActions in your connection settings.";
        UpdateActions();
    }

    private static bool CanReset(Account row) => row.IsActive && row.Confirmed && row.HasPassword == true;
    private void ReasonChanged(object sender, TextChangedEventArgs e) => UpdateActions();

    private void UpdateActions()
    {
        if (Users?.SelectedItem is not Account row) return;
        var ready = active == null && !string.IsNullOrWhiteSpace(Reason.Text);
        SendReset.IsEnabled = ready && CanReset(row);
        Revoke.IsEnabled = ready && row.ActiveSessionCount > 0;
    }

    private async void SendLink(object sender, RoutedEventArgs e) => await ApplyAction(true);
    private async void RevokeAll(object sender, RoutedEventArgs e) => await ApplyAction(false);

    private async Task ApplyAction(bool reset)
    {
        if (active != null || connection?.EnableActions != true ||
            Users.SelectedItem is not Account row || snapshot == null) return;
        var reason = Reason.Text.Trim();
        if (reason.Length == 0 || (reset ? !CanReset(row) : row.ActiveSessionCount == 0)) return;
        var question = reset ? "Email a password reset link to this account?" :
            "Revoke every active session for this account? The user will need to sign in again.";
        if (MessageBox.Show(this, $"{question}\n\n{row.Email}\n{connection.Host}\n\nAudit reason\n{reason}",
                "Confirm account action", MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No)
            != MessageBoxResult.Yes || snapshot == null || !ReferenceEquals(Users.SelectedItem, row) || active != null) return;

        using var request = new CancellationTokenSource(TimeSpan.FromSeconds(55));
        active = request;
        Refresh.IsEnabled = Tabs.IsEnabled = false;
        Status.Text = "Waiting for the server to confirm the action…";
        try
        {
            var result = await connection.Apply(row, reset ? "send-password-reset" : "revoke-sessions",
                reason, request.Token);
            if (active != request) return;
            var message = result switch {
                { Ok: true, Code: "reset-sent" } => "The email provider accepted the reset request. Check the recipient's inbox.",
                { Ok: true, Code: "sessions-revoked" } => $"Revoked {result.RevokedCount} sessions. Refresh to see updated activity.",
                { Code: "delivery-failed" } => "Email delivery was not confirmed. Check the server mail provider before retrying.",
                { Code: "account-unavailable" } => "Account changed or is no longer eligible. Refresh and check its status.",
                { Code: "invalid-request" } => "Request rejected. Check the reason and refresh the report.",
                _ => "The server could not confirm the action. Review the audit log before retrying."
            };
            Reset(message);
            Tabs.SelectedIndex = 2;
        }
        catch (Exception)
        {
            if (active == request) Reset("Action outcome unknown. Check SSH permissions and the audit log before retrying.");
        }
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
