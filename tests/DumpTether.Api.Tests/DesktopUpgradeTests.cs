using DumpTether.Data;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Xunit;

namespace DumpTether.Api.Tests;

public sealed class DesktopUpgradeTests
{
    [Theory]
    [InlineData("Legacy template", null)]
    [InlineData("Basic Task", "Kept text")]
    public async Task DesktopPreview013UpgradePreservesArchivedTaskNotesAndCustomFields(
        string templateName, string? expectedDescription)
    {
        await using var connection = new SqliteConnection("Data Source=:memory:;Foreign Keys=True");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<DumpTetherDbContext>()
            .UseSqlite(connection, sqlite => sqlite.MigrationsAssembly("DumpTether.Data.Sqlite"))
            .Options;
        await using var db = new DumpTetherDbContext(options);
        await db.GetService<IMigrator>().MigrateAsync("20260806164549_AddOperatorAuditEvents");

        // Seed the released schema directly so the current EF model cannot mask an upgrade failure.
        var workspace = Guid.NewGuid();
        var resolution = Guid.NewGuid();
        var template = Guid.NewGuid();
        var field = Guid.NewGuid();
        var item = Guid.NewGuid();
        var note = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO workspaces (id, name, created_at) VALUES ({workspace}, 'Home', {now});
            INSERT INTO archive_resolutions (id, workspace_id, name, requires_explanation, is_active, created_at)
                VALUES ({resolution}, {workspace}, 'Done', 0, 1, {now});
            INSERT INTO task_templates (id, name, header_layout_json, entry_layout_json, created_at, updated_at)
                VALUES ({template}, {templateName}, '[]', '[]', {now}, {now});
            INSERT INTO field_definitions (id, task_template_id, key, label, type, scope, is_required, sort_order,
                layout_row, layout_column, layout_row_span, layout_column_span, layout_weight)
                VALUES ({field}, {template}, 'context', 'Context', 'LongText', 'Header', 0, 0, 1, 1, 1, 1, 1);
            INSERT INTO task_items (id, workspace_id, title, created_at, last_touched_at, archived_at,
                archive_resolution_id, task_template_id)
                VALUES ({item}, {workspace}, 'First task', {now}, {now}, {now}, {resolution}, {template});
            INSERT INTO field_values (id, task_item_id, field_definition_id, value, updated_at)
                VALUES ({Guid.NewGuid()}, {item}, {field}, '"Kept text"', {now});
            INSERT INTO task_timeline_entries (id, task_item_id, kind, summary, details, occurred_at, updated_at)
                VALUES ({note}, {item}, 'NoteAdded', 'Note', 'Original note', {now}, {now});
            """);

        await db.Database.MigrateAsync();
        await db.Database.MigrateAsync();

        var task = await db.TaskItems.SingleAsync(t => t.Id == item);
        Assert.Equal(now, task.ArchivedAt);
        Assert.Equal(template, task.TaskTemplateId);
        Assert.Null(task.ParentTaskItemId);
        Assert.Equal(expectedDescription, task.Description);
        var entry = await db.TaskTimelineEntries.SingleAsync(e => e.Id == note);
        Assert.Equal(item, entry.TaskItemId);
        Assert.Equal("Original note", entry.Details);
        Assert.Null(entry.IsChecked);
        var value = await db.FieldValues.SingleAsync(v => v.TaskItemId == item);
        Assert.Equal(field, value.FieldDefinitionId);
        Assert.Equal("\"Kept text\"", value.ValueJson);
        await using var check = connection.CreateCommand();
        check.CommandText = "PRAGMA foreign_key_check";
        Assert.Null(await check.ExecuteScalarAsync());
    }
}
