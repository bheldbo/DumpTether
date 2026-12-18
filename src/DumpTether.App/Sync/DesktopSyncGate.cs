using System.ComponentModel.DataAnnotations;
using DumpTether.App.Auth;
using DumpTether.Domain;

namespace DumpTether.App.Sync;

internal static class DesktopSyncGate
{
    // Each sidecar hosts one profile. Hold the lock through persistence, including
    // the first sync when the remote board ID may still be uncommitted.
    private static readonly SemaphoreSlim ProfileLock = new(1, 1);

    public static async Task<T> WithProfileLockAsync<T>(Func<Task<T>> operation, CancellationToken token)
    {
        await ProfileLock.WaitAsync(token);
        try
        {
            return await operation();
        }
        finally
        {
            ProfileLock.Release();
        }
    }

    public static async Task<T> WithDeletionLockAsync<T>(
        ICurrentUserSessionProvider sessions, Func<Task<T>> operation, CancellationToken token)
    {
        var session = await sessions.GetCurrentAsync(token);
        return session?.SessionType is UserSessionType.DesktopLocal or UserSessionType.DesktopCloud
            ? await WithProfileLockAsync(operation, token)
            : await operation();
    }

    public static async Task EnsureDeletionAllowedAsync(
        ISyncRepository repository, Guid workspaceId, CancellationToken token)
    {
        var root = await repository.GetRootByLocalWorkspaceAsync(workspaceId, trackChanges: false, token);
        if (root?.RemoteWorkspaceId is not null)
        {
            throw new ValidationException(
                "Permanent deletion is paused on linked desktop boards until deletions can sync safely.");
        }
    }
}
