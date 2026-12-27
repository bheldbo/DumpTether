using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Serialization;
using DumpTether.Domain;

namespace DumpTether.App.Tasks;

public sealed record TaskItemListRequest(
    Guid? ViewId = null,
    TaskItemListScope Scope = TaskItemListScope.Active,
    Guid? ProjectId = null,
    string? Status = null,
    string? Category = null,
    string? Color = null,
    string? Archive = null,
    string? FollowUp = null,
    int? NotViewedSinceDays = null,
    int? NotTouchedSinceDays = null,
    string? Text = null,
    string? SharedWith = null,
    bool SharedWithMe = false,
    string? Sort = null,
    string? Direction = null,
    bool IncludeChildTasks = false);

public sealed record CreateTaskItemRequest(
    [Required]
    [MaxLength(500)]
    string Title,
    Guid? TaskTemplateId = null,
    Dictionary<Guid, JsonElement>? FieldValues = null,
    Guid? ProjectId = null,
    [MaxLength(120)] string? Category = null,
    Guid? ClientGeneratedId = null,
    Guid? ParentTaskItemId = null,
    [MaxLength(4000)] string? Description = null,
    [MaxLength(120)] string? Status = null,
    [MaxLength(7)] string? Color = null,
    DateTimeOffset? FollowUpAt = null);

public sealed record UpdateTaskItemRequest(
    [MaxLength(500)] string? Title = null,
    [MaxLength(120)] string? Status = null,
    [MaxLength(120)] string? Category = null,
    [MaxLength(7)] string? Color = null,
    DateTimeOffset? FollowUpAt = null,
    Dictionary<Guid, JsonElement>? FieldValues = null,
    Guid? ProjectId = null,
    [MaxLength(4000)] string? Description = null,
    bool ClearFollowUp = false,
    DateTimeOffset? ExpectedLastTouchedAt = null);

public sealed record AddTaskTimelineEntryRequest(
    [MaxLength(4000)]
    string? Note,
    Dictionary<Guid, JsonElement>? FieldValues = null,
    Guid? ClientGeneratedId = null,
    bool? IsChecked = null);

public sealed record SyncNoteRequest(
    DateTimeOffset ExpectedUpdatedAt,
    [MaxLength(4000)] string? Note,
    bool? IsChecked,
    bool Delete);

public sealed record UpdateTaskTimelineEntryRequest(
    [MaxLength(4000)]
    string? Note,
    Dictionary<Guid, JsonElement>? FieldValues = null,
    bool? IsChecked = null);

public sealed record ReopenTaskItemRequest(
    [MaxLength(4000)] string? Note = null);

public sealed record ReopenTaskItemsRequest(
    [Required]
    IReadOnlyList<Guid> TaskItemIds,
    [MaxLength(4000)] string? Note = null);

public sealed record DeleteTaskItemsRequest(
    [Required]
    IReadOnlyList<Guid> TaskItemIds);

public sealed record CreateTaskShareRequest(
    [Required]
    [MaxLength(320)]
    string Email,
    [property: JsonConverter(typeof(JsonStringEnumConverter))]
    TaskItemShareRole Role = TaskItemShareRole.Editor);

public sealed record CreateTaskShareLinkRequest(
    [Required]
    [MaxLength(320)]
    string Email,
    IReadOnlyList<Guid>? TaskItemIds = null,
    [property: JsonConverter(typeof(JsonStringEnumConverter))]
    TaskItemShareRole Role = TaskItemShareRole.Editor);

public sealed record UpdateTaskShareRequest(
    [property: JsonConverter(typeof(JsonStringEnumConverter))]
    TaskItemShareRole Role);

public sealed record AcceptShareLinkRequest(
    [Required]
    string Token);

public sealed record CopyTaskItemsRequest(
    [Required]
    IReadOnlyList<Guid> TaskItemIds,
    [Required]
    Guid DestinationWorkspaceId,
    bool IncludeTimeline = false);
