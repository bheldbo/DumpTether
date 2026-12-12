using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DumpTether.Data.Sqlite.Migrations
{
    /// <inheritdoc />
    public partial class TaskDescriptionsAndChecklistEntries : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "is_checked",
                table: "task_timeline_entries",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "description",
                table: "task_items",
                type: "TEXT",
                nullable: true);

            // Preserve the Basic Task description without modifying historical field values.
            migrationBuilder.Sql("""
                UPDATE task_items AS task
                SET description = json_extract(fv.value, '$')
                FROM field_values AS fv
                JOIN field_definitions AS fd ON fd.id = fv.field_definition_id
                JOIN task_templates AS tpl ON tpl.id = fd.task_template_id
                WHERE task.id = fv.task_item_id AND task.task_template_id = tpl.id
                  AND tpl.built_in_kind = 1 AND fd.scope = 'Header' AND fd.key = 'description'
                  AND fd.deactivated_at IS NULL AND json_type(fv.value) = 'text'
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "is_checked",
                table: "task_timeline_entries");

            migrationBuilder.DropColumn(
                name: "description",
                table: "task_items");
        }
    }
}
