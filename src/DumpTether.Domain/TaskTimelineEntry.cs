namespace DumpTether.Domain;

public sealed class TaskTimelineEntry
{
    private readonly List<TaskTimelineEntryFieldValue> _fieldValues = [];

    private TaskTimelineEntry()
    {
    }

    private TaskTimelineEntry(
        Guid id,
        Guid taskItemId,
        TaskTimelineEntryKind kind,
        string summary,
        string? details,
        DateTimeOffset occurredAt)
    {
        Id = id;
        TaskItemId = taskItemId;
        Kind = kind;
        Summary = summary;
        Details = details;
        OccurredAt = occurredAt;
        UpdatedAt = occurredAt;
    }

    public Guid Id { get; private set; }

    public Guid TaskItemId { get; private set; }

    public TaskTimelineEntryKind Kind { get; private set; }

    public string Summary { get; private set; } = string.Empty;

    public string? Details { get; private set; }

    public bool? IsChecked { get; private set; }

    public DateTimeOffset OccurredAt { get; private set; }

    public DateTimeOffset UpdatedAt { get; private set; }

    public DateTimeOffset? DeletedAt { get; private set; }

    public IReadOnlyCollection<TaskTimelineEntryFieldValue> FieldValues => _fieldValues.AsReadOnly();

    public static TaskTimelineEntry Create(
        Guid taskItemId,
        TaskTimelineEntryKind kind,
        string summary,
        DateTimeOffset occurredAt,
        string? details = null)
    {
        return Create(
            Guid.NewGuid(),
            taskItemId,
            kind,
            summary,
            occurredAt,
            details);
    }

    public static TaskTimelineEntry Create(
        Guid id,
        Guid taskItemId,
        TaskTimelineEntryKind kind,
        string summary,
        DateTimeOffset occurredAt,
        string? details = null)
    {
        DomainGuards.NotEmpty(id, nameof(id));
        DomainGuards.NotEmpty(taskItemId, nameof(taskItemId));

        return new TaskTimelineEntry(
            id,
            taskItemId,
            kind,
            DomainGuards.NotBlank(summary, nameof(summary)),
            DomainGuards.OptionalTrimmed(details),
            occurredAt);
    }

    public void EditNote(string note, DateTimeOffset updatedAt)
    {
        if (Kind != TaskTimelineEntryKind.NoteAdded)
        {
            throw new InvalidOperationException("Only notes can be edited.");
        }

        if (DeletedAt.HasValue)
        {
            throw new InvalidOperationException("Deleted notes cannot be edited.");
        }

        Details = DomainGuards.NotBlank(note, nameof(note));
        UpdatedAt = updatedAt;
    }

    internal void SetChecked(bool isChecked, DateTimeOffset updatedAt)
    {
        if (Kind != TaskTimelineEntryKind.NoteAdded || DeletedAt.HasValue || string.IsNullOrWhiteSpace(Details))
        {
            throw new InvalidOperationException("Only a current note with text can have a checkbox.");
        }

        IsChecked = isChecked;
        UpdatedAt = updatedAt;
    }

    public bool SetFieldValue(
        FieldDefinition fieldDefinition,
        string valueJson,
        DateTimeOffset updatedAt)
    {
        ArgumentNullException.ThrowIfNull(fieldDefinition);

        if (fieldDefinition.Scope != FieldDefinitionScope.Entry)
        {
            throw new InvalidOperationException("Only entry fields can be set on timeline entries.");
        }

        var normalizedValueJson = DomainGuards.NotBlank(valueJson, nameof(valueJson));
        var existingValue = _fieldValues.FirstOrDefault(value =>
            value.FieldDefinitionId == fieldDefinition.Id);

        if (existingValue is not null)
        {
            if (existingValue.ValueJson == normalizedValueJson)
            {
                return false;
            }

            existingValue.UpdateValue(normalizedValueJson, updatedAt);
            UpdatedAt = updatedAt;
            return true;
        }

        _fieldValues.Add(TaskTimelineEntryFieldValue.Create(
            Id,
            fieldDefinition.Id,
            normalizedValueJson,
            updatedAt));
        UpdatedAt = updatedAt;

        return true;
    }

    public void SoftDeleteNote(DateTimeOffset deletedAt)
    {
        if (Kind != TaskTimelineEntryKind.NoteAdded)
        {
            throw new InvalidOperationException("Only notes can be deleted.");
        }

        if (DeletedAt.HasValue)
        {
            return;
        }

        DeletedAt = deletedAt;
        UpdatedAt = deletedAt;
    }
}
