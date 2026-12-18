using DumpTether.App.Auth;
using DumpTether.Domain;
using Microsoft.EntityFrameworkCore;

namespace DumpTether.Data;

internal static class DesktopWorkspaceAccess
{
    // A local owner row is storage plumbing for an import, never proof of current cloud access.
    public static async Task<Guid[]> HiddenImportsAsync(
        this DumpTetherDbContext db, Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (db.Database.ProviderName != "Microsoft.EntityFrameworkCore.Sqlite")
        {
            return [];
        }

        // Compare expiry in memory because SQLite cannot order DateTimeOffset values.
        var session = await db.CloudSyncAccounts.AsNoTracking()
            .Where(account => account.UserId == userId && account.DisconnectedAt == null)
            .Select(account => new { account.CloudUserId, account.SessionExpiresAt })
            .SingleOrDefaultAsync(cancellationToken);
        Guid? connectedUser = session?.SessionExpiresAt > now ? session.CloudUserId : null;

        return await db.SyncRoots.AsNoTracking()
            .Where(root => root.Origin == SyncRootOrigin.CloudImported &&
                (connectedUser == null || root.CloudUserId != connectedUser ||
                 root.Status == SyncRootStatus.AccessRevoked ||
                 root.RemoteAccessKind != WorkspaceAccessKinds.Membership ||
                 root.RemoteRole != WorkspaceMembershipRole.Owner))
            .Select(root => root.LocalWorkspaceId)
            .ToArrayAsync(cancellationToken);
    }
}
