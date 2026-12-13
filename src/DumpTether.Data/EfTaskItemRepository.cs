using DumpTether.App.Tasks;
using DumpTether.Domain;
using Microsoft.EntityFrameworkCore;

namespace DumpTether.Data;

internal sealed class EfTaskItemRepository : ITaskItemRepository
{
    private readonly DumpTetherDbContext _dbContext;

    public EfTaskItemRepository(DumpTetherDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task AddAsync(TaskItem taskItem, CancellationToken cancellationToken)
    {
        await _dbContext.TaskItems.AddAsync(taskItem, cancellationToken);
    }

    public async Task<IReadOnlyList<TaskItem>> ListAsync(
        Guid workspaceId,
        Guid projectId,
        TaskItemListScope scope,
        CancellationToken cancellationToken)
    {
        return await ListAsync(
            new TaskItemQuery(
                workspaceId,
                projectId,
                Status: null,
                Category: null,
                Color: null,
                MapScope(scope),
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
                DateTimeOffset.UtcNow),
            cancellationToken);
    }

    public async Task<IReadOnlyList<TaskItem>> ListAsync(
        TaskItemQuery query,
        CancellationToken cancellationToken)
    {
        var candidates = await _dbContext.TaskItems
            .AsNoTracking()
            .Include("_fieldValues")
            .Include(taskItem => taskItem.Shares)
            .Include("_timelineEntries")
            .Include("_timelineEntries.FieldValues")
            .AsSplitQuery()
            .Where(taskItem => taskItem.WorkspaceId == query.WorkspaceId)
            .ToListAsync(cancellationToken);

        var roots = candidates.Where(task => !task.ParentTaskItemId.HasValue).ToDictionary(task => task.Id);
        return SortTaskItems(candidates.Where(taskItem => MatchesQuery(taskItem, query, roots)), query)
            .ThenBy(taskItem => taskItem.Title)
            .ToList();
    }

    public async Task<IReadOnlyDictionary<Guid, int>> CountByQueriesAsync(
        IReadOnlyDictionary<Guid, TaskItemQuery> queries,
        CancellationToken cancellationToken)
    {
        if (queries.Count == 0)
        {
            return new Dictionary<Guid, int>();
        }

        var counts = new Dictionary<Guid, int>();

        foreach (var workspaceGroup in queries.GroupBy(query => query.Value.WorkspaceId))
        {
            var candidates = await _dbContext.TaskItems
                .AsNoTracking()
                .Include("_fieldValues")
                .Include(taskItem => taskItem.Shares)
                .Include("_timelineEntries")
                .Include("_timelineEntries.FieldValues")
                .AsSplitQuery()
                .Where(taskItem => taskItem.WorkspaceId == workspaceGroup.Key)
                .ToListAsync(cancellationToken);

            var roots = candidates.Where(task => !task.ParentTaskItemId.HasValue).ToDictionary(task => task.Id);
            foreach (var item in workspaceGroup)
            {
                counts[item.Key] = candidates.Count(taskItem => MatchesQuery(taskItem, item.Value, roots));
            }
        }

        return counts;
    }

    public async Task<IReadOnlyDictionary<Guid, int>> CountChildrenByParentIdsAsync(
        Guid workspaceId,
        IReadOnlyCollection<Guid> parentTaskItemIds,
        CancellationToken cancellationToken)
    {
        var parentIds = parentTaskItemIds
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToArray();

        if (parentIds.Length == 0)
        {
            return new Dictionary<Guid, int>();
        }

        return await _dbContext.TaskItems
            .AsNoTracking()
            .Where(taskItem =>
                taskItem.WorkspaceId == workspaceId &&
                taskItem.ParentTaskItemId.HasValue &&
                parentIds.Contains(taskItem.ParentTaskItemId.Value))
            .GroupBy(taskItem => taskItem.ParentTaskItemId!.Value)
            .ToDictionaryAsync(group => group.Key, group => group.Count(), cancellationToken);
    }

    public async Task<IReadOnlyList<TaskItem>> ListChildrenByParentIdsAsync(
        Guid workspaceId,
        IReadOnlyCollection<Guid> parentTaskItemIds,
        bool trackChanges,
        CancellationToken cancellationToken)
    {
        var parentIds = parentTaskItemIds
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToArray();

        if (parentIds.Length == 0)
        {
            return [];
        }

        var query = _dbContext.TaskItems
            .Include("_fieldValues")
            .Include(taskItem => taskItem.Shares)
            .Include("_timelineEntries")
            .Include("_timelineEntries.FieldValues")
            .AsSplitQuery()
            .Where(taskItem =>
                taskItem.WorkspaceId == workspaceId &&
                taskItem.ParentTaskItemId.HasValue &&
                parentIds.Contains(taskItem.ParentTaskItemId.Value));

        if (!trackChanges)
        {
            query = query.AsNoTracking();
        }

        return await query.ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TaskItem>> ListByProjectAsync(
        Guid workspaceId,
        Guid projectId,
        bool includeArchived,
        CancellationToken cancellationToken)
    {
        var query = _dbContext.TaskItems
            .Include("_timelineEntries")
            .AsSplitQuery()
            .Where(taskItem =>
                taskItem.WorkspaceId == workspaceId &&
                taskItem.ProjectId == projectId);

        if (!includeArchived)
        {
            query = query.Where(taskItem => taskItem.ArchivedAt == null);
        }

        return await query.ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TaskItem>> ListByCategoryAsync(
        Guid workspaceId,
        string category,
        bool includeArchived,
        CancellationToken cancellationToken)
    {
        var normalizedCategory = category.Trim();
        if (string.IsNullOrWhiteSpace(normalizedCategory))
        {
            return [];
        }

        var query = _dbContext.TaskItems
            .Include("_timelineEntries")
            .AsSplitQuery()
            .Where(taskItem =>
                taskItem.WorkspaceId == workspaceId &&
                taskItem.Category != null);

        if (!includeArchived)
        {
            query = query.Where(taskItem => taskItem.ArchivedAt == null);
        }

        var candidates = await query.ToListAsync(cancellationToken);

        return candidates
            .Where(taskItem => CategoryListContains(taskItem.Category, normalizedCategory))
            .ToList();
    }

    public async Task<int> CountAsync(
        Guid workspaceId,
        bool includeArchived,
        CancellationToken cancellationToken)
    {
        var query = _dbContext.TaskItems
            .AsNoTracking()
            .Where(taskItem => taskItem.WorkspaceId == workspaceId);

        if (!includeArchived)
        {
            query = query.Where(taskItem => taskItem.ArchivedAt == null);
        }

        return await query.CountAsync(cancellationToken);
    }

    public async Task<TaskItem?> GetByIdAsync(
        Guid id,
        Guid workspaceId,
        Guid? projectId,
        bool trackChanges,
        CancellationToken cancellationToken)
    {
        var query = _dbContext.TaskItems
            .Include("_fieldValues")
            .Include(taskItem => taskItem.Shares)
            .Include("_timelineEntries")
            .Include("_timelineEntries.FieldValues")
            .AsSplitQuery()
            .Where(taskItem =>
                taskItem.Id == id &&
                taskItem.WorkspaceId == workspaceId &&
                (!projectId.HasValue || taskItem.ProjectId == projectId.Value));

        if (!trackChanges)
        {
            query = query.AsNoTracking();
        }

        return await query.SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyDictionary<Guid, FieldDefinition>> GetFieldDefinitionsAsync(
        IEnumerable<Guid> fieldDefinitionIds,
        CancellationToken cancellationToken)
    {
        var ids = fieldDefinitionIds
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToArray();

        if (ids.Length == 0)
        {
            return new Dictionary<Guid, FieldDefinition>();
        }

        return await _dbContext.FieldDefinitions
            .Where(fieldDefinition => ids.Contains(fieldDefinition.Id))
            .ToDictionaryAsync(
                fieldDefinition => fieldDefinition.Id,
                cancellationToken);
    }

    public async Task<TaskTemplate?> GetTaskTemplateByIdAsync(
        Guid id,
        bool includeDeleted,
        CancellationToken cancellationToken)
    {
        var query = _dbContext.TaskTemplates
            .Include("_fieldDefinitions")
            .AsSplitQuery()
            .AsNoTracking()
            .Where(template => template.Id == id);

        if (!includeDeleted)
        {
            query = query.Where(template => template.DeletedAt == null);
        }

        return await query.SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<TaskItem?> GetByShareIdAsync(
        Guid shareId,
        Guid userId,
        string normalizedEmail,
        bool trackChanges,
        CancellationToken cancellationToken)
    {
        var share = await _dbContext.TaskItemShares
            .AsNoTracking()
            .SingleOrDefaultAsync(
                candidate =>
                    candidate.Id == shareId &&
                    candidate.RevokedAt == null &&
                    (candidate.SharedWithUserId == userId ||
                        candidate.NormalizedEmail == normalizedEmail),
                cancellationToken);

        if (share is null)
        {
            return null;
        }

        var query = _dbContext.TaskItems
            .Include("_fieldValues")
            .Include(taskItem => taskItem.Shares)
            .Include("_timelineEntries")
            .Include("_timelineEntries.FieldValues")
            .AsSplitQuery()
            .Where(taskItem =>
                taskItem.Id == share.TaskItemId &&
                taskItem.WorkspaceId == share.WorkspaceId);

        if (!trackChanges)
        {
            query = query.AsNoTracking();
        }

        return await query.SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TaskItem>> ListByWorkspaceSharesForUserAsync(
        Guid workspaceId,
        Guid userId,
        string normalizedEmail,
        bool trackChanges,
        CancellationToken cancellationToken)
    {
        var taskIds = await _dbContext.TaskItemShares
            .AsNoTracking()
            .Where(share =>
                share.WorkspaceId == workspaceId &&
                share.RevokedAt == null &&
                (share.SharedWithUserId == userId ||
                    share.NormalizedEmail == normalizedEmail))
            .Select(share => share.TaskItemId)
            .Distinct()
            .ToListAsync(cancellationToken);

        if (taskIds.Count == 0)
        {
            return [];
        }

        var query = _dbContext.TaskItems
            .Include("_fieldValues")
            .Include(taskItem => taskItem.Shares)
            .Include("_timelineEntries")
            .Include("_timelineEntries.FieldValues")
            .AsSplitQuery()
            .Where(taskItem =>
                taskItem.WorkspaceId == workspaceId &&
                taskIds.Contains(taskItem.Id));

        if (!trackChanges)
        {
            query = query.AsNoTracking();
        }

        return await query.ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TaskItem>> ListByIdsAsync(
        Guid workspaceId,
        IReadOnlyList<Guid> ids,
        bool trackChanges,
        CancellationToken cancellationToken)
    {
        var filteredIds = ids
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToArray();

        if (filteredIds.Length == 0)
        {
            return [];
        }

        var query = _dbContext.TaskItems
            .Include("_fieldValues")
            .Include(taskItem => taskItem.Shares)
            .Include("_timelineEntries")
            .Include("_timelineEntries.FieldValues")
            .AsSplitQuery()
            .Where(taskItem =>
                taskItem.WorkspaceId == workspaceId &&
                filteredIds.Contains(taskItem.Id));

        if (!trackChanges)
        {
            query = query.AsNoTracking();
        }

        return await query.ToListAsync(cancellationToken);
    }

    public async Task<int> DeleteArchivedAsync(
        Guid workspaceId,
        IReadOnlyList<Guid> ids,
        CancellationToken cancellationToken)
    {
        var filteredIds = ids
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToArray();

        if (filteredIds.Length == 0)
        {
            return 0;
        }

        var taskIds = await _dbContext.TaskItems
            .Where(taskItem =>
                taskItem.WorkspaceId == workspaceId &&
                taskItem.ArchivedAt != null &&
                filteredIds.Contains(taskItem.Id))
            .Select(taskItem => taskItem.Id)
            .ToListAsync(cancellationToken);

        if (taskIds.Count == 0)
        {
            return 0;
        }

        var timelineEntryIds = await _dbContext.TaskTimelineEntries
            .Where(entry => taskIds.Contains(entry.TaskItemId))
            .Select(entry => entry.Id)
            .ToListAsync(cancellationToken);

        _dbContext.FieldValues.RemoveRange(
            await _dbContext.FieldValues
                .Where(fieldValue => taskIds.Contains(fieldValue.TaskItemId))
                .ToListAsync(cancellationToken));

        if (timelineEntryIds.Count > 0)
        {
            _dbContext.TaskTimelineEntryFieldValues.RemoveRange(
                await _dbContext.TaskTimelineEntryFieldValues
                    .Where(fieldValue => timelineEntryIds.Contains(fieldValue.TaskTimelineEntryId))
                    .ToListAsync(cancellationToken));
        }

        _dbContext.TaskTimelineEntries.RemoveRange(
            await _dbContext.TaskTimelineEntries
                .Where(entry => taskIds.Contains(entry.TaskItemId))
                .ToListAsync(cancellationToken));

        _dbContext.TaskItemShares.RemoveRange(
            await _dbContext.TaskItemShares
                .Where(share => taskIds.Contains(share.TaskItemId))
                .ToListAsync(cancellationToken));

        var taskItems = await _dbContext.TaskItems
            .Where(taskItem => taskIds.Contains(taskItem.Id))
            .ToListAsync(cancellationToken);
        _dbContext.TaskItems.RemoveRange(
            taskItems.OrderByDescending(taskItem => taskItem.ParentTaskItemId.HasValue));

        return taskIds.Count;
    }

    public async Task<bool> DeleteSubtaskAsync(
        Guid workspaceId,
        Guid parentTaskItemId,
        Guid subtaskId,
        CancellationToken cancellationToken)
    {
        var exists = await _dbContext.TaskItems.AnyAsync(taskItem =>
            taskItem.Id == subtaskId &&
            taskItem.WorkspaceId == workspaceId &&
            taskItem.ParentTaskItemId == parentTaskItemId,
            cancellationToken);
        if (!exists)
        {
            return false;
        }

        var timelineEntryIds = await _dbContext.TaskTimelineEntries
            .Where(entry => entry.TaskItemId == subtaskId)
            .Select(entry => entry.Id)
            .ToListAsync(cancellationToken);

        _dbContext.FieldValues.RemoveRange(await _dbContext.FieldValues
            .Where(value => value.TaskItemId == subtaskId)
            .ToListAsync(cancellationToken));
        _dbContext.TaskTimelineEntryFieldValues.RemoveRange(
            await _dbContext.TaskTimelineEntryFieldValues
                .Where(value => timelineEntryIds.Contains(value.TaskTimelineEntryId))
                .ToListAsync(cancellationToken));
        _dbContext.TaskTimelineEntries.RemoveRange(await _dbContext.TaskTimelineEntries
            .Where(entry => entry.TaskItemId == subtaskId)
            .ToListAsync(cancellationToken));
        _dbContext.TaskItemShares.RemoveRange(await _dbContext.TaskItemShares
            .Where(share => share.TaskItemId == subtaskId)
            .ToListAsync(cancellationToken));
        _dbContext.TaskItems.Remove(await _dbContext.TaskItems.SingleAsync(
            taskItem => taskItem.Id == subtaskId,
            cancellationToken));
        return true;
    }
    public async Task<IReadOnlyList<TaskItem>> ListByShareTokenHashAsync(
        string tokenHash,
        bool trackChanges,
        CancellationToken cancellationToken)
    {
        var shareTaskIds = await _dbContext.TaskItemShares
            .AsNoTracking()
            .Where(share => share.TokenHash == tokenHash)
            .Select(share => share.TaskItemId)
            .Distinct()
            .ToListAsync(cancellationToken);

        if (shareTaskIds.Count == 0)
        {
            return [];
        }

        var query = _dbContext.TaskItems
            .Include("_fieldValues")
            .Include(taskItem => taskItem.Shares)
            .Include("_timelineEntries")
            .Include("_timelineEntries.FieldValues")
            .AsSplitQuery()
            .Where(taskItem => shareTaskIds.Contains(taskItem.Id));

        if (!trackChanges)
        {
            query = query.AsNoTracking();
        }

        return await query.ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TaskShareInboxItem>> ListIncomingSharesAsync(
        Guid userId,
        string normalizedEmail,
        CancellationToken cancellationToken)
    {
        var items = await _dbContext.TaskItemShares
            .AsNoTracking()
            .Where(share =>
                share.RevokedAt == null &&
                share.AcceptedAt == null &&
                share.TokenHash != null &&
                (share.SharedWithUserId == userId ||
                    share.NormalizedEmail == normalizedEmail))
            .Join(
                _dbContext.TaskItems.AsNoTracking(),
                share => share.TaskItemId,
                taskItem => taskItem.Id,
                (share, taskItem) => new { share, taskItem })
            .Join(
                _dbContext.Workspaces.AsNoTracking(),
                item => item.share.WorkspaceId,
                workspace => workspace.Id,
                (item, workspace) => new { item.share, item.taskItem, workspace })
            .Join(
                _dbContext.AppUsers.AsNoTracking(),
                item => item.share.SharedByUserId,
                user => user.Id,
                (item, user) => new TaskShareInboxItem(
                    item.share,
                    item.taskItem,
                    item.workspace,
                    user))
            .ToListAsync(cancellationToken);

        return items
            .OrderByDescending(item => item.Share.CreatedAt)
            .ToList();
    }

    public async Task<TaskTemplate?> GetDefaultTaskTemplateAsync(
        Guid? ownerUserId,
        CancellationToken cancellationToken)
    {
        return await _dbContext.TaskTemplates
            .Include("_fieldDefinitions")
            .AsSplitQuery()
            .AsNoTracking()
            .Where(template =>
                template.OwnerUserId == ownerUserId &&
                template.DeletedAt == null &&
                template.BuiltInKind == TaskTemplateBuiltInKind.Basic)
            .OrderBy(template => template.Id)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task SaveChangesAsync(CancellationToken cancellationToken)
    {
        await _dbContext.SaveChangesAsync(cancellationToken);
    }

    private static TaskItemArchiveFilter MapScope(TaskItemListScope scope)
    {
        return scope switch
        {
            TaskItemListScope.Archive => TaskItemArchiveFilter.Archived,
            TaskItemListScope.All => TaskItemArchiveFilter.All,
            _ => TaskItemArchiveFilter.Active
        };
    }

    private static bool MatchesQuery(TaskItem taskItem, TaskItemQuery query, IReadOnlyDictionary<Guid, TaskItem> roots)
    {
        var shareRoot = taskItem.ParentTaskItemId is Guid parentId ? roots.GetValueOrDefault(parentId) : taskItem;
        return MatchesHierarchy(taskItem, query) &&
            MatchesProject(taskItem, query.ProjectId) &&
            shareRoot is not null &&
            MatchesSharedAccess(shareRoot, query) &&
            MatchesArchive(taskItem.ArchivedAt ?? shareRoot.ArchivedAt, query.ArchiveFilter) &&
            MatchesStatus(taskItem, query.Status) &&
            MatchesCategory(taskItem, query.Category) &&
            MatchesColor(taskItem, query.Color) &&
            MatchesSharedWith(shareRoot, query) &&
            MatchesFollowUp(taskItem, query.FollowUpFilter, query.Now) &&
            MatchesNotViewedSince(taskItem, query.NotViewedSinceDays, query.Now) &&
            MatchesNotTouchedSince(taskItem, query.NotTouchedSinceDays, query.Now) &&
            MatchesText(taskItem, query.Text);
    }

    private static bool MatchesHierarchy(TaskItem taskItem, TaskItemQuery query)
    {
        return query.IncludeChildTasks || taskItem.ParentTaskItemId == query.ParentTaskItemId;
    }

    private static bool MatchesProject(TaskItem taskItem, Guid? projectId)
    {
        return !projectId.HasValue || taskItem.ProjectId == projectId.Value;
    }

    private static bool MatchesArchive(DateTimeOffset? archivedAt, TaskItemArchiveFilter archiveFilter)
    {
        return archiveFilter switch
        {
            TaskItemArchiveFilter.Archived => archivedAt.HasValue,
            TaskItemArchiveFilter.All => true,
            _ => !archivedAt.HasValue
        };
    }

    private static bool MatchesStatus(TaskItem taskItem, string? status)
    {
        if (status is null)
        {
            return true;
        }

        if (status.Length == 0)
        {
            return string.IsNullOrWhiteSpace(taskItem.Status);
        }

        return string.Equals(taskItem.Status, status, StringComparison.OrdinalIgnoreCase);
    }

    private static bool MatchesCategory(TaskItem taskItem, string? category)
    {
        if (category is null)
        {
            return true;
        }

        if (category.Length == 0)
        {
            return string.IsNullOrWhiteSpace(taskItem.Category);
        }

        return CategoryListContains(taskItem.Category, category);
    }

    private static bool CategoryListContains(string? categories, string category)
    {
        if (string.IsNullOrWhiteSpace(categories))
        {
            return false;
        }

        return categories
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Any(value => string.Equals(value, category.Trim(), StringComparison.OrdinalIgnoreCase));
    }

    private static bool MatchesColor(TaskItem taskItem, string? color)
    {
        if (color is null)
        {
            return true;
        }

        if (color.Length == 0)
        {
            return string.IsNullOrWhiteSpace(taskItem.Color);
        }

        return string.Equals(taskItem.Color, color, StringComparison.OrdinalIgnoreCase);
    }

    private static bool MatchesSharedAccess(TaskItem taskItem, TaskItemQuery query)
    {
        if (!query.LimitToSharedAccess)
        {
            return true;
        }

        if (!query.SharedAccessUserId.HasValue || string.IsNullOrWhiteSpace(query.SharedAccessNormalizedEmail))
        {
            return false;
        }

        return taskItem.Shares.Any(share =>
            share.MatchesUser(
                query.SharedAccessUserId.Value,
                query.SharedAccessNormalizedEmail));
    }

    private static bool MatchesSharedWith(TaskItem taskItem, TaskItemQuery query)
    {
        if (query.SharedWithMe)
        {
            if (!query.SharedAccessUserId.HasValue ||
                string.IsNullOrWhiteSpace(query.SharedAccessNormalizedEmail))
            {
                return false;
            }

            return taskItem.Shares.Any(share =>
                share.MatchesUser(
                    query.SharedAccessUserId.Value,
                    query.SharedAccessNormalizedEmail));
        }

        if (string.IsNullOrWhiteSpace(query.SharedWith))
        {
            return true;
        }

        return taskItem.Shares.Any(share =>
            share.IsActive &&
            ContainsText(share.Email, query.SharedWith));
    }

    private static bool MatchesFollowUp(
        TaskItem taskItem,
        TaskItemFollowUpFilter followUpFilter,
        DateTimeOffset now)
    {
        var today = new DateTimeOffset(now.Date, now.Offset);

        return followUpFilter switch
        {
            TaskItemFollowUpFilter.Any => taskItem.FollowUpAt.HasValue,
            TaskItemFollowUpFilter.Overdue => taskItem.FollowUpAt.HasValue &&
                taskItem.FollowUpAt.Value < now,
            TaskItemFollowUpFilter.Today => taskItem.FollowUpAt.HasValue &&
                taskItem.FollowUpAt.Value.Date == now.Date,
            TaskItemFollowUpFilter.ThisWeek => taskItem.FollowUpAt.HasValue &&
                taskItem.FollowUpAt.Value >= today &&
                taskItem.FollowUpAt.Value < today.AddDays(7),
            _ => true
        };
    }

    private static bool MatchesNotViewedSince(
        TaskItem taskItem,
        int? notViewedSinceDays,
        DateTimeOffset now)
    {
        if (!notViewedSinceDays.HasValue)
        {
            return true;
        }

        var threshold = now.AddDays(-notViewedSinceDays.Value);
        return !taskItem.LastViewedAt.HasValue || taskItem.LastViewedAt.Value <= threshold;
    }

    private static bool MatchesNotTouchedSince(
        TaskItem taskItem,
        int? notTouchedSinceDays,
        DateTimeOffset now)
    {
        if (!notTouchedSinceDays.HasValue)
        {
            return true;
        }

        return taskItem.LastTouchedAt <= now.AddDays(-notTouchedSinceDays.Value);
    }

    private static bool MatchesText(TaskItem taskItem, string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return true;
        }

        return ContainsText(taskItem.Title, text) ||
            ContainsText(taskItem.Description, text) ||
            ContainsText(taskItem.Status, text) ||
            ContainsText(taskItem.Category, text) ||
            ContainsText(taskItem.Color, text) ||
            taskItem.FieldValues.Any(value => ContainsText(value.ValueJson, text)) ||
            taskItem.TimelineEntries.Any(entry =>
                entry.DeletedAt == null &&
                (ContainsText(entry.Summary, text) ||
                 ContainsText(entry.Details, text)));
    }

    private static bool ContainsText(string? value, string text)
    {
        return value?.Contains(text, StringComparison.OrdinalIgnoreCase) ?? false;
    }

    private static IOrderedEnumerable<TaskItem> SortTaskItems(
        IEnumerable<TaskItem> taskItems,
        TaskItemQuery query)
    {
        return query.SortField switch
        {
            TaskItemSortField.CreatedAt => query.SortDescending
                ? taskItems.OrderByDescending(taskItem => taskItem.CreatedAt)
                : taskItems.OrderBy(taskItem => taskItem.CreatedAt),
            TaskItemSortField.FollowUpAt => query.SortDescending
                ? taskItems.OrderByDescending(taskItem => taskItem.FollowUpAt ?? DateTimeOffset.MinValue)
                : taskItems.OrderBy(taskItem => taskItem.FollowUpAt ?? DateTimeOffset.MaxValue),
            TaskItemSortField.Title => query.SortDescending
                ? taskItems.OrderByDescending(taskItem => taskItem.Title)
                : taskItems.OrderBy(taskItem => taskItem.Title),
            TaskItemSortField.Status => query.SortDescending
                ? taskItems.OrderByDescending(taskItem => taskItem.Status ?? string.Empty)
                : taskItems.OrderBy(taskItem => taskItem.Status ?? string.Empty),
            _ => query.SortDescending
                ? taskItems.OrderByDescending(taskItem => taskItem.LastTouchedAt)
                : taskItems.OrderBy(taskItem => taskItem.LastTouchedAt)
        };
    }
}
