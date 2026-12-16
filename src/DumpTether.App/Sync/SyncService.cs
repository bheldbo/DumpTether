using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using DumpTether.App.Auth;
using DumpTether.App.Tasks;
using DumpTether.App.Templates;
using DumpTether.App.Workspaces;
using DumpTether.Domain;

namespace DumpTether.App.Sync;

internal sealed partial class SyncService : ISyncService
{
    private const string DefaultLocalDesktopDeviceId = "local-desktop";
    private readonly IAuthRepository _authRepository;
    private readonly ICloudSessionProtector _cloudSessionProtector;
    private readonly ICloudSyncClient _cloudSyncClient;
    private readonly IClock _clock;
    private readonly ICurrentUserSessionProvider _currentUserSessionProvider;
    private readonly ISyncRepository _syncRepository;
    private readonly ITaskItemRepository _taskItemRepository;
    private readonly ITaskTemplateRepository _taskTemplateRepository;
    private readonly IWorkspaceRepository _workspaceRepository;
    private readonly IBuiltInTaskTemplateProvisioner _builtInTaskTemplateProvisioner;

    public SyncService(
        IAuthRepository authRepository,
        ICloudSessionProtector cloudSessionProtector,
        ICloudSyncClient cloudSyncClient,
        IClock clock,
        ICurrentUserSessionProvider currentUserSessionProvider,
        ISyncRepository syncRepository,
        ITaskItemRepository taskItemRepository,
        ITaskTemplateRepository taskTemplateRepository,
        IWorkspaceRepository workspaceRepository,
        IBuiltInTaskTemplateProvisioner builtInTaskTemplateProvisioner)
    {
        _authRepository = authRepository;
        _cloudSessionProtector = cloudSessionProtector;
        _cloudSyncClient = cloudSyncClient;
        _clock = clock;
        _currentUserSessionProvider = currentUserSessionProvider;
        _syncRepository = syncRepository;
        _taskItemRepository = taskItemRepository;
        _taskTemplateRepository = taskTemplateRepository;
        _workspaceRepository = workspaceRepository;
        _builtInTaskTemplateProvisioner = builtInTaskTemplateProvisioner;
    }

    public async Task<IReadOnlyList<SyncRootResponse>> ListWorkspaceRootsAsync(
        CancellationToken cancellationToken)
    {
        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        var memberships = await _authRepository.ListWorkspacesForUserAsync(
            currentSession.UserId,
            cancellationToken);
        var workspaceIds = memberships
            .Where(membership => membership.AccessKind == WorkspaceAccessKinds.Membership)
            .Select(membership => membership.Workspace.Id)
            .ToArray();

        if (workspaceIds.Length == 0)
        {
            return [];
        }

        var roots = await _syncRepository.ListRootsForLocalWorkspacesAsync(
            workspaceIds,
            cancellationToken);

        return roots
            .OrderBy(root => root.CreatedAt)
            .Select(MapRoot)
            .ToList();
    }

    public async Task<CloudSyncAccountResponse?> GetCloudAccountAsync(
        CancellationToken cancellationToken)
    {
        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        if (!IsDesktopSession(currentSession))
        {
            throw new UnauthorizedAccessException("Desktop sync session is required.");
        }

        var account = await _syncRepository.GetCloudAccountForUserAsync(
            currentSession.UserId,
            trackChanges: false,
            cancellationToken);

        return account is null ? null : MapCloudAccount(account, _clock.UtcNow);
    }

    public Task<CloudSyncAccountResponse> ConnectCloudAccountAsync(
        ConnectCloudAccountRequest request,
        CancellationToken cancellationToken) =>
        DesktopSyncGate.WithProfileLockAsync(() => ConnectCloudAccountLockedAsync(request, cancellationToken), cancellationToken);

    private async Task<CloudSyncAccountResponse> ConnectCloudAccountLockedAsync(
        ConnectCloudAccountRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        if (!IsDesktopSession(currentSession))
        {
            throw new UnauthorizedAccessException("Desktop sync session is required.");
        }

        if (string.IsNullOrWhiteSpace(request.Email))
        {
            throw new ValidationException("Cloud email is required.");
        }

        if (string.IsNullOrWhiteSpace(request.Password))
        {
            throw new ValidationException("Cloud password is required.");
        }

        var normalizedCloudApiBaseUrl = CloudSyncAccount.NormalizeCloudApiBaseUrl(request.CloudApiBaseUrl);
        var account = await _syncRepository.GetCloudAccountForUserAsync(
            currentSession.UserId,
            trackChanges: true,
            cancellationToken);
        if (account is not null && account.CloudApiBaseUrl != normalizedCloudApiBaseUrl &&
            (await _syncRepository.ListRootsForReconciliationAsync(currentSession.UserId, cancellationToken))
                .Any(root => root.RemoteWorkspaceId.HasValue))
        {
            throw new ValidationException("This desktop profile has boards linked to another cloud server.");
        }

        var login = await _cloudSyncClient.LoginAsync(
            normalizedCloudApiBaseUrl,
            new CloudSyncLoginRequest(
                request.Email,
                request.Password,
                request.DeviceName),
            cancellationToken);
        var now = _clock.UtcNow;
        var protectedToken = _cloudSessionProtector.Protect(login.SessionToken);

        if (account is null)
        {
            account = CloudSyncAccount.Create(
                currentSession.UserId,
                normalizedCloudApiBaseUrl,
                login.User.Id,
                login.User.Email,
                login.User.DisplayName,
                protectedToken,
                login.ExpiresAt,
                now);
            await _syncRepository.AddCloudAccountAsync(account, cancellationToken);
        }
        else
        {
            account.ReplaceConnection(
                normalizedCloudApiBaseUrl,
                login.User.Id,
                login.User.Email,
                login.User.DisplayName,
                protectedToken,
                login.ExpiresAt,
                now);
        }

        // Publish the new session and its reconciled permissions together.
        await ReconcileCloudWorkspacesCoreAsync(
            currentSession.UserId,
            new CloudSyncConnection(normalizedCloudApiBaseUrl, login.SessionToken),
            login.User,
            now,
            cancellationToken);

        return MapCloudAccount(account, now);
    }

    public Task<ReconcileCloudWorkspacesResponse> ReconcileCloudWorkspacesAsync(
        CancellationToken cancellationToken) =>
        DesktopSyncGate.WithProfileLockAsync(() => ReconcileCloudWorkspacesLockedAsync(cancellationToken), cancellationToken);

    private async Task<ReconcileCloudWorkspacesResponse> ReconcileCloudWorkspacesLockedAsync(
        CancellationToken cancellationToken)
    {
        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        if (!IsDesktopSession(currentSession))
        {
            throw new UnauthorizedAccessException("Desktop sync session is required.");
        }

        var preparedConnection = await CreateCloudConnectionAsync(
            new SyncWorkspaceWithCloudRequest(),
            currentSession.UserId,
            cancellationToken);
        var cloudUser = await VerifyCloudSessionAsync(preparedConnection, cancellationToken);
        var now = _clock.UtcNow;
        preparedConnection.Account?.MarkVerified(
            cloudUser.Id,
            cloudUser.Email,
            cloudUser.DisplayName,
            now);

        return await ReconcileCloudWorkspacesCoreAsync(
            currentSession.UserId,
            preparedConnection.Connection,
            cloudUser,
            now,
            cancellationToken);
    }

    public Task<DisconnectCloudAccountResponse> DisconnectCloudAccountAsync(
        CancellationToken cancellationToken) =>
        DesktopSyncGate.WithProfileLockAsync(() => DisconnectCloudAccountLockedAsync(cancellationToken), cancellationToken);

    private async Task<DisconnectCloudAccountResponse> DisconnectCloudAccountLockedAsync(
        CancellationToken cancellationToken)
    {
        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        if (!IsDesktopSession(currentSession))
        {
            throw new UnauthorizedAccessException("Desktop sync session is required.");
        }

        var account = await _syncRepository.GetCloudAccountForUserAsync(
            currentSession.UserId,
            trackChanges: true,
            cancellationToken);

        if (account is null || account.DisconnectedAt.HasValue)
        {
            return new DisconnectCloudAccountResponse(false);
        }

        try
        {
            var sessionToken = _cloudSessionProtector.Unprotect(account.ProtectedSessionToken);
            await _cloudSyncClient.LogoutAsync(
                new CloudSyncConnection(account.CloudApiBaseUrl, sessionToken),
                cancellationToken);
        }
        catch (Exception) when (!cancellationToken.IsCancellationRequested)
        {
            // Disconnect is local-first. The remote session still expires server-side
            // if the cloud endpoint cannot be reached for best-effort revocation.
        }

        account.Disconnect(_clock.UtcNow);
        await _syncRepository.SaveChangesAsync(cancellationToken);

        return new DisconnectCloudAccountResponse(true);
    }

    public async Task<SyncRootResponse> EnsureWorkspaceRootAsync(
        EnsureWorkspaceSyncRootRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        await RequireWorkspaceMembershipAsync(
            request.LocalWorkspaceId,
            currentSession.UserId,
            requireOwner: false,
            cancellationToken);

        var existingRoot = await _syncRepository.GetRootByLocalWorkspaceAsync(
            request.LocalWorkspaceId,
            trackChanges: false,
            cancellationToken);

        if (existingRoot is not null)
        {
            return MapRoot(existingRoot);
        }

        var syncRoot = SyncRoot.CreateLocal(
            request.LocalWorkspaceId,
            request.DeviceId,
            _clock.UtcNow);
        await _syncRepository.AddRootAsync(syncRoot, cancellationToken);
        await _syncRepository.SaveChangesAsync(cancellationToken);

        return MapRoot(syncRoot);
    }

    public Task<SyncRootResponse> LinkWorkspaceRootAsync(
        LinkWorkspaceSyncRootRequest request,
        CancellationToken cancellationToken) =>
        DesktopSyncGate.WithProfileLockAsync(() => LinkWorkspaceRootLockedAsync(request, cancellationToken), cancellationToken);

    private async Task<SyncRootResponse> LinkWorkspaceRootLockedAsync(
        LinkWorkspaceSyncRootRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        await RequireWorkspaceMembershipAsync(
            request.LocalWorkspaceId,
            currentSession.UserId,
            requireOwner: true,
            cancellationToken);

        var existingRemoteRoot = await _syncRepository.GetRootByRemoteWorkspaceAsync(
            request.RemoteWorkspaceId,
            request.CloudUserId,
            trackChanges: false,
            cancellationToken);

        if (existingRemoteRoot is not null &&
            existingRemoteRoot.LocalWorkspaceId != request.LocalWorkspaceId)
        {
            throw new ValidationException("That cloud board is already linked to another local board.");
        }

        var syncRoot = await _syncRepository.GetRootByLocalWorkspaceAsync(
            request.LocalWorkspaceId,
            trackChanges: true,
            cancellationToken);

        if (syncRoot is null)
        {
            syncRoot = SyncRoot.CreateLocal(
                request.LocalWorkspaceId,
                request.DeviceId,
                _clock.UtcNow);
            await _syncRepository.AddRootAsync(syncRoot, cancellationToken);
        }

        syncRoot.LinkRemote(
            request.RemoteWorkspaceId,
            request.CloudUserId,
            _clock.UtcNow);
        await _syncRepository.SaveChangesAsync(cancellationToken);

        return MapRoot(syncRoot);
    }

    public async Task EnsureLocalTaskMappingAsync(
        Guid workspaceId,
        Guid taskItemId,
        CancellationToken cancellationToken)
    {
        var currentSession = await _currentUserSessionProvider.GetCurrentAsync(cancellationToken);
        if (currentSession is null || !IsDesktopSession(currentSession))
        {
            return;
        }

        await RequireWorkspaceMembershipAsync(
            workspaceId,
            currentSession.UserId,
            requireOwner: false,
            cancellationToken);

        var syncRoot = await EnsureLocalRootAsync(
            workspaceId,
            DefaultLocalDesktopDeviceId,
            cancellationToken);

        var existingMapping = await _syncRepository.GetMappingAsync(
            syncRoot.Id,
            SyncEntityType.TaskItem,
            taskItemId,
            trackChanges: false,
            cancellationToken);

        if (existingMapping is not null)
        {
            return;
        }

        await _syncRepository.AddMappingAsync(
            SyncMapping.CreateLocal(
                syncRoot.Id,
                SyncEntityType.TaskItem,
                taskItemId,
                _clock.UtcNow),
            cancellationToken);
        await _syncRepository.SaveChangesAsync(cancellationToken);
    }

    public async Task<IReadOnlyDictionary<Guid, TaskSyncStateResponse>> ListTaskSyncStatesAsync(
        Guid workspaceId,
        IReadOnlyCollection<Guid> taskItemIds,
        CancellationToken cancellationToken)
    {
        if (taskItemIds.Count == 0)
        {
            return new Dictionary<Guid, TaskSyncStateResponse>();
        }

        var currentSession = await _currentUserSessionProvider.GetCurrentAsync(cancellationToken);
        if (currentSession is null || !IsDesktopSession(currentSession))
        {
            return new Dictionary<Guid, TaskSyncStateResponse>();
        }

        var root = await _syncRepository.GetRootByLocalWorkspaceAsync(
            workspaceId,
            trackChanges: false,
            cancellationToken);

        if (root is null)
        {
            return taskItemIds
                .Distinct()
                .ToDictionary(
                    taskItemId => taskItemId,
                    _ => CreateLocalOnlyState());
        }

        var mappings = await _syncRepository.ListMappingsAsync(
            root.Id,
            SyncEntityType.TaskItem,
            taskItemIds,
            cancellationToken);
        var mappedStates = mappings.ToDictionary(
            mapping => mapping.LocalId,
            MapTaskSyncState);

        foreach (var taskItemId in taskItemIds.Distinct())
        {
            mappedStates.TryAdd(taskItemId, CreateLocalOnlyState());
        }

        return mappedStates;
    }

    public async Task<TaskSyncStateResponse> MarkTaskItemSyncedAsync(
        Guid workspaceId,
        Guid taskItemId,
        MarkTaskItemSyncedRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        if (!IsDesktopSession(currentSession))
        {
            throw new UnauthorizedAccessException("Desktop sync session is required.");
        }

        await RequireWorkspaceMembershipAsync(
            workspaceId,
            currentSession.UserId,
            requireOwner: false,
            cancellationToken);

        var mapping = await EnsureLocalTaskMappingForUpdateAsync(
            workspaceId,
            taskItemId,
            cancellationToken);
        mapping.LinkRemote(
            request.RemoteTaskItemId,
            request.RemoteVersion,
            _clock.UtcNow);
        await _syncRepository.SaveChangesAsync(cancellationToken);

        return MapTaskSyncState(mapping);
    }

    public async Task<TaskSyncStateResponse> MarkTaskItemSyncFailedAsync(
        Guid workspaceId,
        Guid taskItemId,
        MarkTaskItemSyncFailedRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        if (!IsDesktopSession(currentSession))
        {
            throw new UnauthorizedAccessException("Desktop sync session is required.");
        }

        await RequireWorkspaceMembershipAsync(
            workspaceId,
            currentSession.UserId,
            requireOwner: false,
            cancellationToken);

        var mapping = await EnsureLocalTaskMappingForUpdateAsync(
            workspaceId,
            taskItemId,
            cancellationToken);
        mapping.MarkSyncFailed(request.Error, _clock.UtcNow);
        await _syncRepository.SaveChangesAsync(cancellationToken);

        return MapTaskSyncState(mapping);
    }

    public async Task<SyncWorkspaceWithCloudResponse> SyncWorkspaceWithCloudAsync(
        Guid workspaceId,
        SyncWorkspaceWithCloudRequest request,
        CancellationToken cancellationToken)
    {
        return await DesktopSyncGate.WithProfileLockAsync(
            () => SyncWorkspaceWithCloudCoreAsync(workspaceId, request, cancellationToken), cancellationToken);
    }

    private async Task<SyncWorkspaceWithCloudResponse> SyncWorkspaceWithCloudCoreAsync(
        Guid workspaceId,
        SyncWorkspaceWithCloudRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var currentSession = await RequireCurrentSessionAsync(cancellationToken);
        if (!IsDesktopSession(currentSession))
        {
            throw new UnauthorizedAccessException("Desktop sync session is required.");
        }

        await RequireWorkspaceMembershipAsync(
            workspaceId,
            currentSession.UserId,
            requireOwner: true,
            cancellationToken);

        var localWorkspace = await _workspaceRepository.GetByIdAsync(workspaceId, cancellationToken) ??
            throw new ValidationException("Workspace was not found.");
        var preparedConnection = await CreateCloudConnectionAsync(
            request,
            currentSession.UserId,
            cancellationToken);
        var connection = preparedConnection.Connection;
        var cloudUser = await VerifyCloudSessionAsync(preparedConnection, cancellationToken);
        var now = _clock.UtcNow;
        preparedConnection.Account?.MarkVerified(
            cloudUser.Id,
            cloudUser.Email,
            cloudUser.DisplayName,
            now);
        var root = await EnsureLocalRootAsync(
            workspaceId,
            DefaultLocalDesktopDeviceId,
            cancellationToken);
        if (root.CloudUserId.HasValue && root.CloudUserId != cloudUser.Id ||
            root.Origin == SyncRootOrigin.CloudImported && preparedConnection.Account is null)
        {
            throw new ValidationException("This board requires its linked cloud account.");
        }

        var workspaceSyncCheckpoint = root.LastSyncedAt ?? root.CreatedAt;
        var remoteWorkspace = await ResolveRemoteWorkspaceAsync(
            connection,
            localWorkspace,
            root,
            request.RemoteWorkspaceId,
            preparedConnection.Account is not null,
            cancellationToken);
        root.LinkRemote(remoteWorkspace.Id, cloudUser.Id, now);
        root.UpdateRemoteAccess(
            remoteWorkspace.AccessKind,
            remoteWorkspace.Role,
            now);

        var localTasks = await ListLocalTasksForSyncAsync(workspaceId, now, cancellationToken);
        var mappings = (await _syncRepository.ListMappingsForRootAsync(
                root.Id,
                SyncEntityType.TaskItem,
                trackChanges: true,
                cancellationToken))
            .ToDictionary(mapping => mapping.LocalId);
        var remoteTasks = (await _cloudSyncClient.ListTasksAsync(
                connection,
                remoteWorkspace.Id,
                cancellationToken))
            .ToDictionary(task => task.Id);
        var remoteIdsAlreadyMapped = mappings.Values
            .Where(mapping => mapping.RemoteId.HasValue)
            .Select(mapping => mapping.RemoteId!.Value)
            .ToHashSet();

        var noteMappings = await _syncRepository.ListMappingsForRootAsync(
            root.Id, SyncEntityType.TaskTimelineEntry, trackChanges: true, cancellationToken);
        var stats = new SyncWorkspaceStats(noteMappings.ToDictionary(item => item.LocalId), request);
        var messages = new List<string>();
        remoteWorkspace = await SyncWorkspaceMetadataAsync(
            connection,
            localWorkspace,
            remoteWorkspace,
            root,
            workspaceSyncCheckpoint,
            request.PushLocalChanges,
            request.PullRemoteChanges,
            stats,
            messages,
            cancellationToken);
        var canPushRemoteChanges = CanPushRemoteChanges(root);
        var excludedIds = GetArchivedTreeIds(localTasks, remoteTasks.Values, mappings.Values);
        if (excludedIds.Count > 0)
        {
            messages.Add("Skipped archived tasks and their subtasks. Archive sync is not implemented yet.");
        }

        if (request.PushLocalChanges && canPushRemoteChanges)
        {
            foreach (var localTask in localTasks
                         .OrderBy(task => task.ParentTaskItemId.HasValue)
                         .ThenBy(task => task.CreatedAt))
            {
                if (excludedIds.Contains(localTask.Id))
                {
                    continue;
                }

                await PushLocalTaskAsync(
                    connection,
                    remoteWorkspace.Id,
                    root,
                    localTask,
                    mappings,
                    remoteTasks,
                    stats,
                    messages,
                    cancellationToken);
            }

            remoteIdsAlreadyMapped = mappings.Values
                .Where(mapping => mapping.RemoteId.HasValue)
                .Select(mapping => mapping.RemoteId!.Value)
                .ToHashSet();
        }
        else if (request.PushLocalChanges)
        {
            messages.Add("Cloud access is read-only; local changes were not pushed.");
        }

        if (request.PullRemoteChanges)
        {
            if (!request.PushLocalChanges || !canPushRemoteChanges)
            {
                foreach (var localTask in localTasks)
                {
                    if (excludedIds.Contains(localTask.Id) ||
                        !mappings.TryGetValue(localTask.Id, out var mapping) ||
                        mapping.RemoteId is not Guid remoteTaskId)
                    {
                        continue;
                    }

                    if (!remoteTasks.TryGetValue(remoteTaskId, out var remoteTask))
                    {
                        mapping.MarkSyncFailed("Mapped cloud task was not found.", _clock.UtcNow);
                        stats.Failed++;
                        continue;
                    }

                    if (remoteTask.ArchivedAt.HasValue)
                    {
                        continue;
                    }

                    await PullMappedRemoteTaskAsync(
                        connection,
                        root,
                        localTask,
                        mapping,
                        remoteTask,
                        stats,
                        messages,
                        cancellationToken);
                }

                remoteIdsAlreadyMapped = mappings.Values
                    .Where(mapping => mapping.RemoteId.HasValue)
                    .Select(mapping => mapping.RemoteId!.Value)
                    .ToHashSet();
            }

            foreach (var remoteTask in remoteTasks.Values
                         .OrderBy(task => task.ParentTaskItemId.HasValue)
                         .ThenBy(task => task.CreatedAt))
            {
                if (excludedIds.Contains(remoteTask.Id) || remoteIdsAlreadyMapped.Contains(remoteTask.Id))
                {
                    continue;
                }

                await PullNewRemoteTaskAsync(
                    connection,
                    root,
                    workspaceId,
                    currentSession.UserId,
                    remoteTask,
                    mappings,
                    stats,
                    messages,
                    cancellationToken);
            }
        }

        if (stats.Conflicts > 0)
        {
            root.MarkConflict(now);
        }
        else if (stats.Failed == 0 && root.RemoteWorkspaceId.HasValue)
        {
            root.MarkSynced(now);
        }

        var duplicateRemoteMapping = mappings.Values
            .Where(mapping => mapping.RemoteId.HasValue)
            .GroupBy(mapping => mapping.RemoteId!.Value)
            .FirstOrDefault(group => group.Count() > 1);
        if (duplicateRemoteMapping is not null)
        {
            throw new InvalidOperationException(
                $"Cloud entity {duplicateRemoteMapping.Key} was mapped to more than one local task: " +
                string.Join(", ", duplicateRemoteMapping.Select(mapping => mapping.LocalId)));
        }

        await _syncRepository.SaveChangesAsync(cancellationToken);

        var taskStates = await ListTaskSyncStatesAsync(
            workspaceId,
            mappings.Keys.ToArray(),
            cancellationToken);

        return new SyncWorkspaceWithCloudResponse(
            MapRoot(root),
            taskStates.Values.ToList(),
            stats.Pushed,
            stats.Pulled,
            stats.UpdatedLocal,
            stats.UpdatedRemote,
            stats.Conflicts,
            stats.Failed,
            messages);
    }

    private async Task<ReconcileCloudWorkspacesResponse> ReconcileCloudWorkspacesCoreAsync(
        Guid localUserId,
        CloudSyncConnection connection,
        CloudSyncUserResponse cloudUser,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var remoteWorkspaces = await _cloudSyncClient.ListWorkspacesAsync(
            connection,
            cancellationToken);
        var localMemberships = await _authRepository.ListWorkspacesForUserAsync(
            localUserId,
            cancellationToken);
        var roots = (await _syncRepository.ListRootsForReconciliationAsync(
            localUserId, cancellationToken)).ToList();
        var rootsByRemoteWorkspaceId = roots
            .Where(root =>
                root.CloudUserId == cloudUser.Id &&
                root.RemoteWorkspaceId.HasValue)
            .ToDictionary(root => root.RemoteWorkspaceId!.Value);
        var rootedLocalWorkspaceIds = roots
            .Select(root => root.LocalWorkspaceId)
            .ToHashSet();
        var imported = 0;
        var linked = 0;

        foreach (var remoteWorkspace in remoteWorkspaces)
        {
            if (rootsByRemoteWorkspaceId.TryGetValue(remoteWorkspace.Id, out var existingRoot))
            {
                existingRoot.UpdateRemoteAccess(
                    remoteWorkspace.AccessKind,
                    remoteWorkspace.Role,
                    now);
                linked++;
                continue;
            }

            // A local owner row cannot model a hosted share or a read-only membership.
            if (!IsOwnedBoard(remoteWorkspace))
            {
                continue;
            }

            var localWorkspace = IsSystemAllTasksWorkspace(remoteWorkspace)
                ? localMemberships
                    .Where(membership =>
                        membership.AccessKind == WorkspaceAccessKinds.Membership &&
                        !rootedLocalWorkspaceIds.Contains(membership.Workspace.Id))
                    .Select(membership => membership.Workspace)
                    .FirstOrDefault(IsSystemAllTasksWorkspace)
                : null;
            var rootOrigin = SyncRootOrigin.LocalEnrolled;

            if (localWorkspace is null)
            {
                var remoteCreatedAt = remoteWorkspace.CreatedAt ?? now;
                var remoteUpdatedAt = remoteWorkspace.UpdatedAt ?? remoteCreatedAt;
                localWorkspace = Workspace.Create(remoteWorkspace.Name, remoteCreatedAt);
                localWorkspace.ApplyRemoteSnapshot(
                    remoteWorkspace.Name,
                    remoteWorkspace.Color,
                    remoteUpdatedAt);
                localWorkspace.AddMembership(
                    localUserId,
                    WorkspaceMembershipRole.Owner,
                    now);
                await _workspaceRepository.AddAsync(localWorkspace, cancellationToken);
                rootOrigin = SyncRootOrigin.CloudImported;
                imported++;
            }

            var root = rootOrigin == SyncRootOrigin.CloudImported
                ? SyncRoot.CreateCloudImported(
                    localWorkspace.Id,
                    DefaultLocalDesktopDeviceId,
                    now)
                : SyncRoot.CreateLocal(
                    localWorkspace.Id,
                    DefaultLocalDesktopDeviceId,
                    now);
            root.LinkRemote(remoteWorkspace.Id, cloudUser.Id, now);
            root.UpdateRemoteAccess(
                remoteWorkspace.AccessKind,
                remoteWorkspace.Role,
                now);
            await _syncRepository.AddRootAsync(root, cancellationToken);
            roots.Add(root);
            rootsByRemoteWorkspaceId[remoteWorkspace.Id] = root;
            rootedLocalWorkspaceIds.Add(localWorkspace.Id);
            linked++;
        }

        var accessibleRemoteWorkspaceIds = remoteWorkspaces
            .Select(workspace => workspace.Id)
            .ToHashSet();
        var accessRevoked = 0;

        foreach (var root in roots.Where(root =>
                     root.CloudUserId == cloudUser.Id &&
                     root.RemoteWorkspaceId.HasValue &&
                     !accessibleRemoteWorkspaceIds.Contains(root.RemoteWorkspaceId.Value)))
        {
            root.MarkAccessRevoked(now);
            accessRevoked++;
        }

        await _syncRepository.SaveChangesAsync(cancellationToken);

        return new ReconcileCloudWorkspacesResponse(
            roots
                .OrderBy(root => root.CreatedAt)
                .Select(MapRoot)
                .ToList(),
            imported,
            linked,
            accessRevoked);
    }

    private async Task<CloudSyncUserResponse> VerifyCloudSessionAsync(
        PreparedCloudConnection prepared, CancellationToken cancellationToken)
    {
        try
        {
            return await _cloudSyncClient.GetCurrentUserAsync(prepared.Connection, cancellationToken);
        }
        catch (CloudSessionRejectedException) when (prepared.Account is not null)
        {
            prepared.Account.Disconnect(_clock.UtcNow);
            await _syncRepository.SaveChangesAsync(CancellationToken.None);
            throw;
        }
    }

    private async Task<PreparedCloudConnection> CreateCloudConnectionAsync(
        SyncWorkspaceWithCloudRequest request,
        Guid userId,
        CancellationToken cancellationToken)
    {
        var hasManualCloudApiBaseUrl = !string.IsNullOrWhiteSpace(request.CloudApiBaseUrl);
        var hasManualSessionToken = !string.IsNullOrWhiteSpace(request.CloudSessionToken);

        var account = await _syncRepository.GetCloudAccountForUserAsync(
            userId,
            trackChanges: true,
            cancellationToken);
        if (hasManualCloudApiBaseUrl || hasManualSessionToken)
        {
            if (account is not null)
            {
                throw new ValidationException("Use the configured cloud account on this desktop profile.");
            }

            return new PreparedCloudConnection(CreateManualCloudConnection(request), Account: null);
        }

        var now = _clock.UtcNow;

        if (account is null || account.DisconnectedAt.HasValue)
        {
            throw new ValidationException("Connect a cloud account before syncing this board.");
        }

        if (!account.HasUsableSession(now))
        {
            throw new ValidationException("Cloud account session expired. Reconnect the cloud account before syncing.");
        }

        string sessionToken;
        try
        {
            sessionToken = _cloudSessionProtector.Unprotect(account.ProtectedSessionToken);
        }
        catch (Exception exception)
        {
            throw new InvalidOperationException(
                "Cloud account session could not be read. Reconnect the cloud account before syncing.",
                exception);
        }

        return new PreparedCloudConnection(
            new CloudSyncConnection(
                account.CloudApiBaseUrl,
                sessionToken),
            account);
    }

    private static bool IsSystemAllTasksWorkspace(CloudSyncWorkspaceResponse workspace)
    {
        return workspace.AccessKind == WorkspaceAccessKinds.Membership &&
            string.Equals(workspace.Name.Trim(), "All Tasks", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsSystemAllTasksWorkspace(Workspace workspace)
    {
        return string.Equals(workspace.Name.Trim(), "All Tasks", StringComparison.OrdinalIgnoreCase);
    }

    private static CloudSyncConnection CreateManualCloudConnection(SyncWorkspaceWithCloudRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.CloudApiBaseUrl))
        {
            throw new ArgumentException("Cloud API base URL is required.", nameof(request));
        }

        if (string.IsNullOrWhiteSpace(request.CloudSessionToken))
        {
            throw new ArgumentException("Cloud session token is required.", nameof(request));
        }

        return new CloudSyncConnection(
            CloudSyncAccount.NormalizeCloudApiBaseUrl(request.CloudApiBaseUrl),
            request.CloudSessionToken.Trim());
    }

    private async Task<CloudSyncWorkspaceResponse> SyncWorkspaceMetadataAsync(
        CloudSyncConnection connection,
        Workspace localWorkspace,
        CloudSyncWorkspaceResponse remoteWorkspace,
        SyncRoot root,
        DateTimeOffset checkpoint,
        bool pushLocalChanges,
        bool pullRemoteChanges,
        SyncWorkspaceStats stats,
        List<string> messages,
        CancellationToken cancellationToken)
    {
        var remoteUpdatedAt = remoteWorkspace.UpdatedAt ??
            remoteWorkspace.CreatedAt ??
            checkpoint;
        var localChanged = localWorkspace.UpdatedAt > checkpoint;
        var remoteChanged = remoteUpdatedAt > checkpoint;
        var valuesDiffer =
            !string.Equals(localWorkspace.Name, remoteWorkspace.Name, StringComparison.Ordinal) ||
            !string.Equals(localWorkspace.Color, remoteWorkspace.Color, StringComparison.OrdinalIgnoreCase);

        if (!valuesDiffer)
        {
            return remoteWorkspace;
        }

        if (localChanged && remoteChanged)
        {
            root.MarkConflict(_clock.UtcNow);
            stats.Conflicts++;
            messages.Add($"Board '{localWorkspace.Name}' changed both locally and in cloud.");
            return remoteWorkspace;
        }

        if (localChanged && pushLocalChanges && CanPushRemoteChanges(root))
        {
            var updatedRemote = await _cloudSyncClient.UpdateWorkspaceAsync(
                connection,
                remoteWorkspace.Id,
                new CloudSyncUpdateWorkspaceRequest(
                    localWorkspace.Name,
                    localWorkspace.Color),
                cancellationToken);
            stats.UpdatedRemote++;
            return updatedRemote;
        }

        if (remoteChanged && pullRemoteChanges)
        {
            localWorkspace.ApplyRemoteSnapshot(
                remoteWorkspace.Name,
                remoteWorkspace.Color,
                remoteUpdatedAt);
            stats.UpdatedLocal++;
        }

        return remoteWorkspace;
    }

    private static bool IsOwnedBoard(CloudSyncWorkspaceResponse board) =>
        board.AccessKind == WorkspaceAccessKinds.Membership && board.Role == WorkspaceMembershipRole.Owner;

    private static bool CanPushRemoteChanges(SyncRoot root)
    {
        return root.RemoteAccessKind != WorkspaceAccessKinds.TaskShare &&
            root.RemoteRole != WorkspaceMembershipRole.ReadOnly;
    }

    private async Task<CloudSyncWorkspaceResponse> ResolveRemoteWorkspaceAsync(
        CloudSyncConnection connection,
        Workspace localWorkspace,
        SyncRoot root,
        Guid? requestedRemoteWorkspaceId,
        bool preparedAccountVerified,
        CancellationToken cancellationToken)
    {
        var remoteWorkspaces = await _cloudSyncClient.ListWorkspacesAsync(
            connection,
            cancellationToken);
        var remoteWorkspaceId = requestedRemoteWorkspaceId ?? root.RemoteWorkspaceId;

        if (remoteWorkspaceId.HasValue)
        {
            var existingRemoteWorkspace = remoteWorkspaces
                .FirstOrDefault(workspace => workspace.Id == remoteWorkspaceId.Value);

            if (existingRemoteWorkspace is null || !IsOwnedBoard(existingRemoteWorkspace))
            {
                if (root.RemoteWorkspaceId == remoteWorkspaceId && preparedAccountVerified)
                {
                    root.MarkAccessRevoked(_clock.UtcNow);
                    await _syncRepository.SaveChangesAsync(cancellationToken);
                }

                throw new ValidationException("Desktop sync requires ownership of the cloud board.");
            }

            return existingRemoteWorkspace;
        }

        var matchingRemoteWorkspace = remoteWorkspaces.FirstOrDefault(workspace =>
            IsOwnedBoard(workspace) && string.Equals(
                workspace.Name,
                localWorkspace.Name,
                StringComparison.OrdinalIgnoreCase));

        if (matchingRemoteWorkspace is not null)
        {
            return matchingRemoteWorkspace;
        }

        return await _cloudSyncClient.CreateWorkspaceAsync(
            connection,
            new CloudSyncCreateWorkspaceRequest(
                localWorkspace.Name,
                localWorkspace.Color),
            cancellationToken);
    }

    private async Task<IReadOnlyList<TaskItem>> ListLocalTasksForSyncAsync(
        Guid workspaceId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        return await _taskItemRepository.ListAsync(
            new TaskItemQuery(
                workspaceId,
                ProjectId: null,
                Status: null,
                Category: null,
                Color: null,
                TaskItemArchiveFilter.All,
                TaskItemFollowUpFilter.None,
                NotViewedSinceDays: null,
                NotTouchedSinceDays: null,
                Text: null,
                SharedWith: null,
                SharedAccessUserId: null,
                SharedAccessNormalizedEmail: null,
                LimitToSharedAccess: false,
                SharedWithMe: false,
                TaskItemSortField.LastTouchedAt,
                SortDescending: true,
                now,
                ParentTaskItemId: null,
                IncludeChildTasks: true),
            cancellationToken);
    }

    private static HashSet<Guid> GetArchivedTreeIds(
        IReadOnlyList<TaskItem> localTasks,
        IReadOnlyCollection<CloudSyncTaskResponse> remoteTasks,
        IReadOnlyCollection<SyncMapping> mappings)
    {
        // New tasks preserve IDs, but existing mappings may link different IDs.
        var ids = localTasks.Where(task => task.ArchivedAt.HasValue).Select(task => task.Id)
            .Concat(remoteTasks.Where(task => task.ArchivedAt.HasValue).Select(task => task.Id))
            .ToHashSet();
        if (ids.Count == 0)
        {
            return ids;
        }

        IncludeMappedCounterparts();
        // Subtasks inherit their parent's archive state even when only one side archived it.
        ids.UnionWith(localTasks.Where(task => task.ParentTaskItemId is Guid id && ids.Contains(id))
            .Select(task => task.Id));
        ids.UnionWith(remoteTasks.Where(task => task.ParentTaskItemId is Guid id && ids.Contains(id))
            .Select(task => task.Id));
        IncludeMappedCounterparts();
        return ids;

        void IncludeMappedCounterparts()
        {
            foreach (var mapping in mappings)
            {
                if (mapping.RemoteId is Guid remoteId && (ids.Contains(mapping.LocalId) || ids.Contains(remoteId)))
                {
                    ids.Add(mapping.LocalId);
                    ids.Add(remoteId);
                }
            }
        }
    }

    private async Task PushLocalTaskAsync(
        CloudSyncConnection connection,
        Guid remoteWorkspaceId,
        SyncRoot root,
        TaskItem localTask,
        Dictionary<Guid, SyncMapping> mappings,
        Dictionary<Guid, CloudSyncTaskResponse> remoteTasks,
        SyncWorkspaceStats stats,
        List<string> messages,
        CancellationToken cancellationToken)
    {
        var mapping = await EnsureMappingForLocalTaskAsync(root, localTask, mappings, cancellationToken);

        try
        {
            if (!mapping.RemoteId.HasValue)
            {
                var remoteTemplate = await EnsureRemoteTaskTemplateAsync(
                    connection,
                    root,
                    localTask,
                    messages,
                    cancellationToken);
                var remoteFieldValues = CloudSyncTemplatePayloadMapper.BuildRemoteFieldValuePayload(
                    localTask,
                    remoteTemplate.LocalToRemoteFieldIds);
                Guid? remoteParentTaskItemId = null;
                if (localTask.ParentTaskItemId.HasValue)
                {
                    if (!mappings.TryGetValue(localTask.ParentTaskItemId.Value, out var parentMapping) ||
                        !parentMapping.RemoteId.HasValue)
                    {
                        throw new InvalidOperationException("The parent task must sync before its subtask.");
                    }

                    remoteParentTaskItemId = parentMapping.RemoteId.Value;
                }
                var createdRemoteTask = remoteTasks.GetValueOrDefault(localTask.Id) ??
                    await _cloudSyncClient.CreateTaskAsync(
                    connection,
                    remoteWorkspaceId,
                    new CloudSyncCreateTaskRequest(
                        localTask.Id,
                        localTask.Title,
                        remoteTemplate.RemoteTemplateId,
                        localTask.Status,
                        localTask.Category,
                        localTask.Color,
                        localTask.FollowUpAt,
                        remoteFieldValues,
                        BuildRemoteTimelineEntryPayload(localTask, remoteTemplate.LocalToRemoteFieldIds),
                        remoteParentTaskItemId,
                        localTask.Description),
                    cancellationToken);

                mapping.LinkRemote(
                    createdRemoteTask.Id,
                    CreateRemoteVersion(createdRemoteTask),
                    _clock.UtcNow);
                remoteTasks[createdRemoteTask.Id] = createdRemoteTask;
                // A lost response can leave the task on both devices without a checkpoint.
                // Compare the returned copy before treating any of its notes as agreed.
                if (createdRemoteTask.ParentTaskItemId != remoteParentTaskItemId ||
                    TaskPayloadDiffers(localTask, createdRemoteTask, remoteTemplate.RemoteTemplateId, remoteFieldValues))
                {
                    mapping.MarkConflict(_clock.UtcNow);
                    stats.Conflicts++;
                    messages.Add($"The existing cloud copy of \"{localTask.Title}\" differs.");
                    return;
                }
                if (!await MergeNotesAsync(connection, root, localTask, createdRemoteTask, remoteTemplate,
                        mapping, stats, messages, cancellationToken))
                {
                    return;
                }
                stats.Pushed++;
                return;
            }

            if (!remoteTasks.TryGetValue(mapping.RemoteId.Value, out var remoteTask))
            {
                mapping.MarkSyncFailed("Mapped cloud task was not found.", _clock.UtcNow);
                stats.Failed++;
                return;
            }

            var lastSyncedAt = mapping.LastSyncedAt;
            var localChanged = !lastSyncedAt.HasValue || localTask.LastTouchedAt > lastSyncedAt.Value;
            var remoteChanged = !lastSyncedAt.HasValue || remoteTask.LastTouchedAt > lastSyncedAt.Value;
            var templateProjection = await EnsureRemoteTaskTemplateAsync(
                connection,
                root,
                localTask,
                messages,
                cancellationToken);
            if (!await MergeNotesAsync(connection, root, localTask, remoteTask, templateProjection,
                    mapping, stats, messages, cancellationToken))
            {
                return;
            }

            var remoteFieldPayload = CloudSyncTemplatePayloadMapper.BuildRemoteFieldValuePayload(
                localTask,
                templateProjection.LocalToRemoteFieldIds);
            var payloadDiffers = TaskPayloadDiffers(
                localTask,
                remoteTask,
                templateProjection.RemoteTemplateId,
                remoteFieldPayload);

            if (localChanged && remoteChanged && payloadDiffers)
            {
                mapping.MarkConflict(_clock.UtcNow);
                stats.Conflicts++;
                messages.Add($"Conflict kept for \"{localTask.Title}\". Both local and cloud changed since last sync.");
                return;
            }

            if (localChanged && payloadDiffers)
            {
                var updatedRemoteTask = await _cloudSyncClient.UpdateTaskAsync(
                    connection,
                    remoteWorkspaceId,
                    remoteTask.Id,
                    new CloudSyncUpdateTaskRequest(
                        localTask.Title,
                        templateProjection.RemoteTemplateId,
                        localTask.Status,
                        localTask.Category,
                        localTask.Color,
                        localTask.FollowUpAt,
                        remoteFieldPayload,
                        localTask.Description ?? string.Empty),
                    cancellationToken);

                mapping.LinkRemote(
                    updatedRemoteTask.Id,
                    CreateRemoteVersion(updatedRemoteTask),
                    _clock.UtcNow);
                remoteTasks[updatedRemoteTask.Id] = updatedRemoteTask;
                stats.UpdatedRemote++;
                return;
            }

            if (remoteChanged)
            {
                var trackedLocalTask = await GetTrackedLocalTaskForSyncAsync(localTask, cancellationToken);
                var changed = ApplyRemoteHeaderToLocal(trackedLocalTask, remoteTask, _clock.UtcNow);
                changed |= ApplyRemoteFieldValuesToMappedLocal(
                    trackedLocalTask,
                    templateProjection,
                    remoteTask,
                    _clock.UtcNow);

                if (changed)
                {
                    stats.UpdatedLocal++;
                }
            }

            mapping.LinkRemote(
                remoteTask.Id,
                CreateRemoteVersion(remoteTask),
                _clock.UtcNow);
        }
        catch (NoteConflictException)
        {
            mapping.MarkConflict(_clock.UtcNow);
            stats.Conflicts++;
            messages.Add("A note changed during sync. Both copies were kept.");
        }
        catch (Exception exception) when (exception is ArgumentException or InvalidOperationException or ValidationException)
        {
            mapping.MarkSyncFailed(exception.Message, _clock.UtcNow);
            stats.Failed++;
        }
    }

    private async Task PullMappedRemoteTaskAsync(
        CloudSyncConnection connection,
        SyncRoot root,
        TaskItem localTask,
        SyncMapping mapping,
        CloudSyncTaskResponse remoteTask,
        SyncWorkspaceStats stats,
        List<string> messages,
        CancellationToken cancellationToken)
    {
        try
        {
            var trackedLocalTask = await GetTrackedLocalTaskForSyncAsync(localTask, cancellationToken);
            var lastSyncedAt = mapping.LastSyncedAt;
            var localChanged = !lastSyncedAt.HasValue || trackedLocalTask.LastTouchedAt > lastSyncedAt.Value;
            var remoteChanged = !lastSyncedAt.HasValue || remoteTask.LastTouchedAt > lastSyncedAt.Value;

            var templateProjection = await ResolveMappedRemoteTaskTemplateProjectionAsync(
                connection, trackedLocalTask, remoteTask, cancellationToken);
            if (!await MergeNotesAsync(connection, root, trackedLocalTask, remoteTask, templateProjection,
                    mapping, stats, messages, cancellationToken) || !remoteChanged)
            {
                return;
            }

            var fields = CloudSyncTemplatePayloadMapper.BuildRemoteFieldValuePayload(
                trackedLocalTask, templateProjection.LocalToRemoteFieldIds);
            if (localChanged && (TaskPayloadDiffers(trackedLocalTask, remoteTask,
                    templateProjection.RemoteTemplateId, fields) ||
                trackedLocalTask.FieldValues.Count != (remoteTask.FieldValues?.Count ?? 0)))
            {
                mapping.MarkConflict(_clock.UtcNow);
                stats.Conflicts++;
                messages.Add($"Conflict kept for \"{trackedLocalTask.Title}\". Local and cloud changed since last sync.");
                return;
            }

            var changed = ApplyRemoteHeaderToLocal(trackedLocalTask, remoteTask, _clock.UtcNow);
            changed |= ApplyRemoteFieldValuesToMappedLocal(
                trackedLocalTask,
                templateProjection,
                remoteTask,
                _clock.UtcNow);

            if (changed)
            {
                stats.UpdatedLocal++;
            }

            mapping.LinkRemote(
                remoteTask.Id,
                CreateRemoteVersion(remoteTask),
                _clock.UtcNow);
        }
        catch (NoteConflictException)
        {
            mapping.MarkConflict(_clock.UtcNow);
            stats.Conflicts++;
            messages.Add("A note changed during sync. Both copies were kept.");
        }
        catch (Exception exception) when (exception is ArgumentException or InvalidOperationException or ValidationException)
        {
            mapping.MarkSyncFailed(exception.Message, _clock.UtcNow);
            stats.Failed++;
        }
    }

    private async Task PullNewRemoteTaskAsync(
        CloudSyncConnection connection,
        SyncRoot root,
        Guid localWorkspaceId,
        Guid ownerUserId,
        CloudSyncTaskResponse remoteTask,
        Dictionary<Guid, SyncMapping> mappings,
        SyncWorkspaceStats stats,
        List<string> messages,
        CancellationToken cancellationToken)
    {
        var localTemplate = await EnsureLocalTaskTemplateAsync(
            connection,
            root,
            ownerUserId,
            remoteTask,
            messages,
            cancellationToken);
        var existingLocalTask = await _taskItemRepository.GetByIdAsync(
            remoteTask.Id,
            localWorkspaceId,
            projectId: null,
            trackChanges: true,
            cancellationToken);
        if (existingLocalTask is not null)
        {
            // A pull-only retry cannot establish which side created the matching ID.
            var pending = await EnsureMappingForLocalTaskAsync(root, existingLocalTask, mappings, cancellationToken);
            pending.MarkConflict(_clock.UtcNow);
            stats.Conflicts++;
            messages.Add($"Existing local copy of \"{remoteTask.Title}\" needs a two-way sync.");
            return;
        }

        var localTask = TaskItem.Create(
                remoteTask.Id,
                localWorkspaceId,
                projectId: null,
                remoteTask.Title,
                _clock.UtcNow,
                localTemplate.LocalTemplateId);
        if (remoteTask.ParentTaskItemId.HasValue)
        {
            var localParentId = mappings.Values
                .Where(mapping => mapping.RemoteId == remoteTask.ParentTaskItemId)
                .Select(mapping => (Guid?)mapping.LocalId)
                .SingleOrDefault();
            if (!localParentId.HasValue)
            {
                throw new InvalidOperationException("The cloud parent task must be imported before its subtask.");
            }

            var localParent = await _taskItemRepository.GetByIdAsync(
                localParentId.Value,
                localWorkspaceId,
                projectId: null,
                trackChanges: true,
                cancellationToken)
                ?? throw new InvalidOperationException("The mapped parent task was not found locally.");
            localTask.MakeSubtaskOf(localParent, _clock.UtcNow);
        }
        ApplyRemoteHeaderToLocal(localTask, remoteTask, _clock.UtcNow);
        ApplyRemoteFieldValuesToLocal(
            localTask,
            localTemplate,
            remoteTask,
            _clock.UtcNow);
        ApplyRemoteTimelineEntriesToLocal(
            localTask,
            localTemplate,
            remoteTask);

        await _taskItemRepository.AddAsync(localTask, cancellationToken);

        var mapping = mappings.TryGetValue(localTask.Id, out var existingMapping)
            ? existingMapping
            : SyncMapping.CreateLocal(
                root.Id,
                SyncEntityType.TaskItem,
                localTask.Id,
                _clock.UtcNow);
        mapping.LinkRemote(
            remoteTask.Id,
            CreateRemoteVersion(remoteTask),
            _clock.UtcNow);
        if (existingMapping is null)
        {
            await _syncRepository.AddMappingAsync(mapping, cancellationToken);
        }

        mappings[localTask.Id] = mapping;
        await RecordInitialNotesAsync(root, remoteTask, stats, cancellationToken);
        // A following cloud subtask resolves its parent through the repository.
        await _taskItemRepository.SaveChangesAsync(cancellationToken);

        stats.Pulled++;
    }

    private static IReadOnlyList<CloudSyncTimelineEntryRequest>? BuildRemoteTimelineEntryPayload(
        TaskItem localTask,
        IReadOnlyDictionary<Guid, Guid> localToRemoteFieldIds)
    {
        var entries = localTask.TimelineEntries
            .Where(entry =>
                entry.Kind == TaskTimelineEntryKind.NoteAdded &&
                entry.DeletedAt is null &&
                (!string.IsNullOrWhiteSpace(entry.Details) || entry.FieldValues.Count > 0))
            .OrderBy(entry => entry.OccurredAt)
            .Select(entry => new CloudSyncTimelineEntryRequest(
                entry.Id,
                string.IsNullOrWhiteSpace(entry.Details) ? null : entry.Details,
                CloudSyncTemplatePayloadMapper.BuildRemoteFieldValuePayload(
                    entry,
                    localToRemoteFieldIds),
                entry.IsChecked))
            .ToList();

        return entries.Count == 0 ? null : entries;
    }

    private static bool ApplyRemoteTimelineEntriesToLocal(
        TaskItem localTask,
        RemoteToLocalTaskTemplateProjection localTemplate,
        CloudSyncTaskResponse remoteTask)
    {
        if (remoteTask.TimelineEntries is null ||
            remoteTask.TimelineEntries.Count == 0)
        {
            return false;
        }

        var definitions = localTemplate.LocalTemplate?.FieldDefinitions
            .Where(field => field.IsActive && field.Scope == FieldDefinitionScope.Entry)
            .ToDictionary(field => field.Id) ??
            new Dictionary<Guid, FieldDefinition>();
        var changed = false;

        foreach (var remoteEntry in remoteTask.TimelineEntries
                     .OrderBy(entry => entry.OccurredAt))
        {
            if (localTask.TimelineEntries.Any(entry => entry.Id == remoteEntry.Id))
            {
                continue;
            }

            var localEntry = localTask.AddNote(
                remoteEntry.Id,
                string.IsNullOrWhiteSpace(remoteEntry.Details) ? null : remoteEntry.Details,
                remoteEntry.OccurredAt);
            if (remoteEntry.IsChecked is bool isChecked)
            {
                localTask.SetNoteChecked(localEntry.Id, isChecked, remoteEntry.OccurredAt);
            }

            changed = true;

            var fieldValues = CloudSyncTemplatePayloadMapper.BuildLocalFieldValuePayload(
                remoteEntry,
                localTemplate.RemoteToLocalFieldIds);

            if (fieldValues is null)
            {
                continue;
            }

            foreach (var (fieldDefinitionId, valueJson) in fieldValues)
            {
                if (!definitions.TryGetValue(fieldDefinitionId, out var definition))
                {
                    continue;
                }

                using var document = JsonDocument.Parse(valueJson);
                localTask.SetTimelineEntryFieldValue(
                    localEntry.Id,
                    definition,
                    document.RootElement.GetRawText(),
                    remoteEntry.OccurredAt);
            }
        }

        return changed;
    }

    private async Task<RemoteToLocalTaskTemplateProjection> EnsureLocalTaskTemplateAsync(
        CloudSyncConnection connection,
        SyncRoot root,
        Guid ownerUserId,
        CloudSyncTaskResponse remoteTask,
        List<string> messages,
        CancellationToken cancellationToken)
    {
        if (!remoteTask.TaskTemplateId.HasValue)
        {
            return RemoteToLocalTaskTemplateProjection.Empty;
        }

        var remoteTemplate = await _cloudSyncClient.GetTaskTemplateAsync(
                connection,
                remoteTask.TaskTemplateId.Value,
                cancellationToken) ??
            throw new ValidationException("Cloud task template was not found.");
        var templateMappings = await _syncRepository.ListMappingsForRootAsync(
            root.Id,
            SyncEntityType.TaskTemplate,
            trackChanges: true,
            cancellationToken);
        var mapping = templateMappings.FirstOrDefault(candidate =>
            candidate.RemoteId == remoteTemplate.Id);

        if (mapping is not null)
        {
            var existingLocalTemplate = await _taskTemplateRepository.GetByIdAsync(
                    mapping.LocalId,
                    ownerUserId,
                    trackChanges: true,
                    includeDeleted: true,
                    cancellationToken) ??
                throw new ValidationException("Mapped local task template was not found.");

            return CloudSyncTemplatePayloadMapper.CreateRemoteToLocalProjection(
                remoteTemplate,
                existingLocalTemplate);
        }

        TaskTemplate localTemplate;
        if (TryParseBuiltInKind(remoteTemplate.BuiltInKind, out var builtInKind))
        {
            await _builtInTaskTemplateProvisioner.EnsureAsync(ownerUserId, cancellationToken);
            localTemplate = (await _taskTemplateRepository.ListAsync(ownerUserId, cancellationToken))
                .Single(template => template.BuiltInKind == builtInKind);
        }
        else
        {
            localTemplate = CloudSyncTemplatePayloadMapper.CreateLocalTemplate(
                remoteTemplate,
                ownerUserId,
                _clock.UtcNow);
            await _taskTemplateRepository.AddAsync(localTemplate, cancellationToken);
        }
        mapping = SyncMapping.CreateLocal(
            root.Id,
            SyncEntityType.TaskTemplate,
            localTemplate.Id,
            _clock.UtcNow);
        mapping.LinkRemote(
            remoteTemplate.Id,
            CreateRemoteVersion(remoteTemplate),
            _clock.UtcNow);
        await _syncRepository.AddMappingAsync(mapping, cancellationToken);
        messages.Add(TryParseBuiltInKind(remoteTemplate.BuiltInKind, out _)
            ? $"Linked built-in cloud template \"{remoteTemplate.Name}\"."
            : $"Imported cloud template \"{remoteTemplate.Name}\".");

        return CloudSyncTemplatePayloadMapper.CreateRemoteToLocalProjection(
            remoteTemplate,
            localTemplate);
    }

    private static bool ApplyRemoteFieldValuesToLocal(
        TaskItem localTask,
        RemoteToLocalTaskTemplateProjection localTemplate,
        CloudSyncTaskResponse remoteTask,
        DateTimeOffset occurredAt)
    {
        if (localTemplate.LocalTemplate is null)
        {
            return false;
        }

        var fieldValues = CloudSyncTemplatePayloadMapper.BuildLocalFieldValuePayload(
            remoteTask,
            localTemplate.RemoteToLocalFieldIds);

        if (fieldValues is null || fieldValues.Count == 0)
        {
            return false;
        }

        var definitions = localTemplate.LocalTemplate.FieldDefinitions
            .Where(field => field.IsActive && field.Scope == FieldDefinitionScope.Header)
            .ToDictionary(field => field.Id);
        var changed = false;

        foreach (var (fieldDefinitionId, valueJson) in fieldValues)
        {
            if (!definitions.TryGetValue(fieldDefinitionId, out var definition))
            {
                continue;
            }

            changed |= localTask.SetFieldValue(definition, valueJson, occurredAt);
        }

        return changed;
    }

    private static bool ApplyRemoteFieldValuesToMappedLocal(
        TaskItem localTask,
        RemoteTaskTemplateProjection templateProjection,
        CloudSyncTaskResponse remoteTask,
        DateTimeOffset occurredAt)
    {
        if (templateProjection.LocalTemplate is null)
        {
            return false;
        }

        var remoteToLocalHeaderFieldIds = templateProjection.LocalToRemoteFieldIds
            .ToDictionary(pair => pair.Value, pair => pair.Key);
        var fieldValues = CloudSyncTemplatePayloadMapper.BuildLocalFieldValuePayload(
            remoteTask,
            remoteToLocalHeaderFieldIds);

        if (fieldValues is null || fieldValues.Count == 0)
        {
            return false;
        }

        var definitions = templateProjection.LocalTemplate.FieldDefinitions
            .Where(field => field.IsActive && field.Scope == FieldDefinitionScope.Header)
            .ToDictionary(field => field.Id);
        var changed = false;

        foreach (var (fieldDefinitionId, valueJson) in fieldValues)
        {
            if (!definitions.TryGetValue(fieldDefinitionId, out var definition))
            {
                continue;
            }

            changed |= localTask.SetFieldValue(definition, valueJson, occurredAt);
        }

        return changed;
    }

    private async Task<SyncMapping> EnsureMappingForLocalTaskAsync(
        SyncRoot root,
        TaskItem localTask,
        Dictionary<Guid, SyncMapping> mappings,
        CancellationToken cancellationToken)
    {
        if (mappings.TryGetValue(localTask.Id, out var existingMapping))
        {
            return existingMapping;
        }

        var mapping = SyncMapping.CreateLocal(
            root.Id,
            SyncEntityType.TaskItem,
            localTask.Id,
            _clock.UtcNow);
        await _syncRepository.AddMappingAsync(mapping, cancellationToken);
        mappings[localTask.Id] = mapping;

        return mapping;
    }

    private async Task<TaskItem> GetTrackedLocalTaskForSyncAsync(
        TaskItem localTask,
        CancellationToken cancellationToken)
    {
        return await _taskItemRepository.GetByIdAsync(
                localTask.Id,
                localTask.WorkspaceId,
                projectId: null,
                trackChanges: true,
                cancellationToken) ??
            throw new ValidationException("Local task was not found.");
    }

    private static bool HeaderDiffers(TaskItem localTask, CloudSyncTaskResponse remoteTask)
    {
        return !string.Equals(localTask.Title, remoteTask.Title, StringComparison.Ordinal) ||
            !string.Equals(localTask.Description, remoteTask.Description, StringComparison.Ordinal) ||
            !string.Equals(localTask.Status, remoteTask.Status, StringComparison.Ordinal) ||
            !string.Equals(localTask.Category, remoteTask.Category, StringComparison.Ordinal) ||
            !string.Equals(localTask.Color, remoteTask.Color, StringComparison.OrdinalIgnoreCase) ||
            localTask.FollowUpAt != remoteTask.FollowUpAt;
    }

    private async Task<RemoteTaskTemplateProjection> EnsureRemoteTaskTemplateAsync(
        CloudSyncConnection connection,
        SyncRoot root,
        TaskItem localTask,
        List<string> messages,
        CancellationToken cancellationToken)
    {
        if (!localTask.TaskTemplateId.HasValue)
        {
            return RemoteTaskTemplateProjection.Empty;
        }

        var localTemplate = await _taskItemRepository.GetTaskTemplateByIdAsync(
                localTask.TaskTemplateId.Value,
                includeDeleted: true,
                cancellationToken) ??
            throw new ValidationException("Local task template was not found.");
        var mapping = await _syncRepository.GetMappingAsync(
            root.Id,
            SyncEntityType.TaskTemplate,
            localTemplate.Id,
            trackChanges: true,
            cancellationToken);
        CloudSyncTaskTemplateResponse? remoteTemplate = null;

        if (mapping?.RemoteId is Guid remoteTemplateId)
        {
            remoteTemplate = await _cloudSyncClient.GetTaskTemplateAsync(
                connection,
                remoteTemplateId,
                cancellationToken);
        }

        if (remoteTemplate is null)
        {
            if (mapping?.RemoteId is not null)
            {
                throw new InvalidOperationException(
                    $"Mapped cloud template \"{localTemplate.Name}\" was not found.");
            }

            if (mapping is null)
            {
                mapping = SyncMapping.CreateLocal(
                    root.Id,
                    SyncEntityType.TaskTemplate,
                    localTemplate.Id,
                    _clock.UtcNow);

                await _syncRepository.AddMappingAsync(mapping, cancellationToken);
            }

            var matchingRemoteTemplate = (await _cloudSyncClient.ListTaskTemplatesAsync(
                    connection,
                    cancellationToken))
                .FirstOrDefault(candidate => TemplatesRepresentSameIdentity(
                    localTemplate,
                    candidate));

            if (matchingRemoteTemplate is not null)
            {
                if (CloudSyncTemplatePayloadMapper.TemplateDiffers(
                        localTemplate,
                        matchingRemoteTemplate))
                {
                    throw new InvalidOperationException(
                        $"Cloud template \"{localTemplate.Name}\" has a different structure. " +
                        "Rename one template before syncing this task.");
                }

                mapping.LinkRemote(
                    matchingRemoteTemplate.Id,
                    CreateRemoteVersion(matchingRemoteTemplate),
                    _clock.UtcNow);
                messages.Add($"Linked existing cloud template \"{localTemplate.Name}\".");

                return CloudSyncTemplatePayloadMapper.CreateProjection(
                    matchingRemoteTemplate,
                    localTemplate);
            }

            if (localTemplate.IsProtected)
            {
                throw new InvalidOperationException(
                    $"The cloud account is missing its built-in {localTemplate.Name} template. " +
                    "Refresh the cloud template library before syncing this task.");
            }

            remoteTemplate = await _cloudSyncClient.CreateTaskTemplateAsync(
                connection,
                CloudSyncTemplatePayloadMapper.CreateRequest(localTemplate),
                cancellationToken);
            mapping.LinkRemote(
                remoteTemplate.Id,
                CreateRemoteVersion(remoteTemplate),
                _clock.UtcNow);
            messages.Add($"Created cloud template \"{localTemplate.Name}\".");

            return CloudSyncTemplatePayloadMapper.CreateProjection(remoteTemplate, localTemplate);
        }

        var lastSyncedAt = mapping?.LastSyncedAt;
        var localChanged = !lastSyncedAt.HasValue || localTemplate.UpdatedAt > lastSyncedAt.Value;
        var remoteChanged = !lastSyncedAt.HasValue || remoteTemplate.UpdatedAt > lastSyncedAt.Value;

        if (localChanged &&
            remoteChanged &&
            CloudSyncTemplatePayloadMapper.TemplateDiffers(localTemplate, remoteTemplate))
        {
            throw new InvalidOperationException(
                $"Template \"{localTemplate.Name}\" changed locally and in the cloud. Resolve template differences before syncing this task.");
        }

        if (localChanged && CloudSyncTemplatePayloadMapper.TemplateDiffers(localTemplate, remoteTemplate))
        {
            remoteTemplate = await _cloudSyncClient.UpdateTaskTemplateAsync(
                connection,
                remoteTemplate.Id,
                CloudSyncTemplatePayloadMapper.UpdateRequest(localTemplate, remoteTemplate),
                cancellationToken);
            mapping!.LinkRemote(
                remoteTemplate.Id,
                CreateRemoteVersion(remoteTemplate),
                _clock.UtcNow);
            messages.Add($"Updated cloud template \"{localTemplate.Name}\".");
        }

        return CloudSyncTemplatePayloadMapper.CreateProjection(remoteTemplate, localTemplate);
    }

    private async Task<RemoteTaskTemplateProjection> ResolveMappedRemoteTaskTemplateProjectionAsync(
        CloudSyncConnection connection,
        TaskItem localTask,
        CloudSyncTaskResponse remoteTask,
        CancellationToken cancellationToken)
    {
        if (!localTask.TaskTemplateId.HasValue || !remoteTask.TaskTemplateId.HasValue)
        {
            return RemoteTaskTemplateProjection.Empty;
        }

        var localTemplate = await _taskItemRepository.GetTaskTemplateByIdAsync(
                localTask.TaskTemplateId.Value,
                includeDeleted: true,
                cancellationToken) ??
            throw new ValidationException("Local task template was not found.");
        var remoteTemplate = await _cloudSyncClient.GetTaskTemplateAsync(
                connection,
                remoteTask.TaskTemplateId.Value,
                cancellationToken) ??
            throw new ValidationException("Cloud task template was not found.");

        return CloudSyncTemplatePayloadMapper.CreateProjection(remoteTemplate, localTemplate);
    }

    private static bool TaskPayloadDiffers(
        TaskItem localTask,
        CloudSyncTaskResponse remoteTask,
        Guid? remoteTemplateId,
        IReadOnlyDictionary<Guid, string>? remoteFieldPayload)
    {
        if (HeaderDiffers(localTask, remoteTask) ||
            remoteTask.TaskTemplateId != remoteTemplateId)
        {
            return true;
        }

        return RemoteFieldValuesDiffer(remoteTask, remoteFieldPayload);
    }

    private static bool RemoteFieldValuesDiffer(
        CloudSyncTaskResponse remoteTask,
        IReadOnlyDictionary<Guid, string>? remoteFieldPayload)
    {
        if (remoteFieldPayload is null || remoteFieldPayload.Count == 0)
        {
            return false;
        }

        var remoteValues = (remoteTask.FieldValues ?? [])
            .ToDictionary(value => value.FieldDefinitionId);

        foreach (var (fieldDefinitionId, valueJson) in remoteFieldPayload)
        {
            if (!remoteValues.TryGetValue(fieldDefinitionId, out var remoteValue) ||
                !string.Equals(remoteValue.ValueJson, valueJson, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    private static bool ApplyRemoteHeaderToLocal(
        TaskItem localTask,
        CloudSyncTaskResponse remoteTask,
        DateTimeOffset occurredAt)
    {
        var originalTouchedAt = localTask.LastTouchedAt;

        localTask.Rename(remoteTask.Title, occurredAt);
        localTask.SetDescription(remoteTask.Description, occurredAt);
        localTask.ChangeStatus(remoteTask.Status, occurredAt);
        localTask.ChangeCategory(remoteTask.Category, occurredAt);
        localTask.ChangeColor(remoteTask.Color, occurredAt);
        localTask.SetFollowUp(remoteTask.FollowUpAt, occurredAt);

        return localTask.LastTouchedAt != originalTouchedAt;
    }

    private static string CreateRemoteVersion(CloudSyncTaskResponse remoteTask)
    {
        return remoteTask.LastTouchedAt.ToString("O");
    }

    private static string CreateRemoteVersion(CloudSyncTaskTemplateResponse remoteTemplate)
    {
        return remoteTemplate.UpdatedAt.ToString("O");
    }

    private static bool TemplatesRepresentSameIdentity(
        TaskTemplate localTemplate,
        CloudSyncTaskTemplateResponse remoteTemplate)
    {
        if (localTemplate.BuiltInKind != TaskTemplateBuiltInKind.None)
        {
            if (TryParseBuiltInKind(remoteTemplate.BuiltInKind, out var remoteKind))
            {
                return remoteKind == localTemplate.BuiltInKind;
            }

            // Older cloud deployments did not expose built-in identity. The
            // subsequent structural comparison keeps this name fallback from
            // linking an unrelated custom template.
            return string.IsNullOrWhiteSpace(remoteTemplate.BuiltInKind) &&
                string.Equals(remoteTemplate.Name, localTemplate.Name, StringComparison.OrdinalIgnoreCase);
        }

        return string.IsNullOrWhiteSpace(remoteTemplate.BuiltInKind) &&
            string.Equals(remoteTemplate.Name, localTemplate.Name, StringComparison.OrdinalIgnoreCase);
    }

    private static bool TryParseBuiltInKind(
        string? value,
        out TaskTemplateBuiltInKind builtInKind)
    {
        return Enum.TryParse(value, ignoreCase: true, out builtInKind) &&
            builtInKind == TaskTemplateBuiltInKind.Basic;
    }

    private async Task<SyncMapping> EnsureLocalTaskMappingForUpdateAsync(
        Guid workspaceId,
        Guid taskItemId,
        CancellationToken cancellationToken)
    {
        var taskItem = await _taskItemRepository.GetByIdAsync(
            taskItemId,
            workspaceId,
            projectId: null,
            trackChanges: false,
            cancellationToken);

        if (taskItem is null)
        {
            throw new ValidationException("Task was not found.");
        }

        var syncRoot = await EnsureLocalRootAsync(
            workspaceId,
            DefaultLocalDesktopDeviceId,
            cancellationToken);

        var existingMapping = await _syncRepository.GetMappingAsync(
            syncRoot.Id,
            SyncEntityType.TaskItem,
            taskItemId,
            trackChanges: true,
            cancellationToken);

        if (existingMapping is not null)
        {
            return existingMapping;
        }

        var mapping = SyncMapping.CreateLocal(
            syncRoot.Id,
            SyncEntityType.TaskItem,
            taskItemId,
            _clock.UtcNow);
        await _syncRepository.AddMappingAsync(mapping, cancellationToken);

        return mapping;
    }

    private async Task<SyncRoot> EnsureLocalRootAsync(
        Guid workspaceId,
        string deviceId,
        CancellationToken cancellationToken)
    {
        var syncRoot = await _syncRepository.GetRootByLocalWorkspaceAsync(
            workspaceId,
            trackChanges: true,
            cancellationToken);

        if (syncRoot is not null)
        {
            return syncRoot;
        }

        syncRoot = SyncRoot.CreateLocal(
            workspaceId,
            deviceId,
            _clock.UtcNow);
        await _syncRepository.AddRootAsync(syncRoot, cancellationToken);

        return syncRoot;
    }

    private async Task RequireWorkspaceMembershipAsync(
        Guid workspaceId,
        Guid userId,
        bool requireOwner,
        CancellationToken cancellationToken)
    {
        if (workspaceId == Guid.Empty)
        {
            throw new ArgumentException("Workspace id is required.", nameof(workspaceId));
        }

        var membership = await _workspaceRepository.GetMembershipAsync(
            workspaceId,
            userId,
            trackChanges: false,
            cancellationToken);

        if (membership is null)
        {
            throw new UnauthorizedAccessException("Workspace membership is required.");
        }

        if (requireOwner && membership.Role != WorkspaceMembershipRole.Owner)
        {
            throw new UnauthorizedAccessException("Workspace owner role is required.");
        }
    }

    private async Task<CurrentUserSession> RequireCurrentSessionAsync(
        CancellationToken cancellationToken)
    {
        return await _currentUserSessionProvider.GetCurrentAsync(cancellationToken) ??
            throw new UnauthorizedAccessException("Authentication is required.");
    }

    private static SyncRootResponse MapRoot(SyncRoot syncRoot)
    {
        return new SyncRootResponse(
            syncRoot.Id,
            syncRoot.LocalWorkspaceId,
            syncRoot.RemoteWorkspaceId,
            syncRoot.CloudUserId,
            syncRoot.DeviceId,
            syncRoot.Status,
            syncRoot.CreatedAt,
            syncRoot.UpdatedAt,
            syncRoot.LastSyncedAt,
            syncRoot.Origin,
            syncRoot.RemoteAccessKind,
            syncRoot.RemoteRole);
    }

    private static CloudSyncAccountResponse MapCloudAccount(
        CloudSyncAccount account,
        DateTimeOffset now)
    {
        return new CloudSyncAccountResponse(
            account.Id,
            account.CloudApiBaseUrl,
            account.CloudUserId,
            account.CloudEmail,
            account.CloudDisplayName,
            account.SessionExpiresAt,
            account.ConnectedAt,
            account.UpdatedAt,
            account.LastVerifiedAt,
            account.HasUsableSession(now));
    }

    private static bool IsDesktopSession(CurrentUserSession currentSession)
    {
        return currentSession.SessionType is UserSessionType.DesktopLocal or UserSessionType.DesktopCloud;
    }

    private static TaskSyncStateResponse CreateLocalOnlyState()
    {
        return new TaskSyncStateResponse(
            SyncMappingStatus.LocalOnly.ToString(),
            RemoteId: null,
            LastRemoteVersion: null,
            LastAttemptedAt: null,
            LastSyncedAt: null,
            LastError: null);
    }

    private static TaskSyncStateResponse MapTaskSyncState(SyncMapping mapping)
    {
        return new TaskSyncStateResponse(
            mapping.Status.ToString(),
            mapping.RemoteId,
            mapping.LastRemoteVersion,
            mapping.LastAttemptedAt,
            mapping.LastSyncedAt,
            mapping.LastError);
    }

    private sealed class SyncWorkspaceStats(
        Dictionary<Guid, SyncMapping> notes, SyncWorkspaceWithCloudRequest request)
    {
        public Dictionary<Guid, SyncMapping> Notes { get; } = notes;
        public SyncWorkspaceWithCloudRequest Request { get; } = request;

        public int Pushed { get; set; }

        public int Pulled { get; set; }

        public int UpdatedLocal { get; set; }

        public int UpdatedRemote { get; set; }

        public int Conflicts { get; set; }

        public int Failed { get; set; }
    }

    private sealed record PreparedCloudConnection(
        CloudSyncConnection Connection,
        CloudSyncAccount? Account);
}
