using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DumpTether.Data.Sqlite.Migrations;

[DbContext(typeof(DumpTetherDbContext))]
[Migration("20261216000100_PreservePreviewBasicTaskContext")]
public sealed class PreservePreviewBasicTaskContext : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // Preview 0.1.3 stored Basic Task text in Context. Provisioning replaces this
        // single field on first launch, after schema migration. Leave newer templates
        // alone so a deliberately cleared description stays empty.
        migrationBuilder.Sql("""
            UPDATE task_items AS task
            SET description = json_extract(fv.value, '$')
            FROM field_values AS fv
            JOIN field_definitions AS fd ON fd.id = fv.field_definition_id
            JOIN task_templates AS tpl ON tpl.id = fd.task_template_id
            WHERE task.id = fv.task_item_id AND task.task_template_id = tpl.id
              AND task.description IS NULL
              AND tpl.built_in_kind = 0 AND tpl.name = 'Basic Task'
              AND fd.scope = 'Header' AND fd.key = 'context' AND fd.label = 'Context'
              AND fd.type = 'LongText' AND fd.deactivated_at IS NULL
              AND CASE WHEN json_valid(fv.value) THEN json_type(fv.value) = 'text' ELSE 0 END
              AND NOT EXISTS (
                  SELECT 1 FROM field_definitions AS other
                  WHERE other.task_template_id = tpl.id AND other.id <> fd.id
                    AND other.deactivated_at IS NULL
              )
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // The original field is intact. Removing a copied description could erase later edits.
    }
}
