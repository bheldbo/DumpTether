namespace DumpTether.App.Sync;

public sealed class CloudSessionRejectedException()
    : InvalidOperationException("The cloud session was rejected. Reconnect your account.");
