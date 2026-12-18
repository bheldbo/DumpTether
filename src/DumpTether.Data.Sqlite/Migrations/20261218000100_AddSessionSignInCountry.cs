using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DumpTether.Data.Sqlite.Migrations;

[DbContext(typeof(DumpTetherDbContext))]
[Migration("20261218000100_AddSessionSignInCountry")]
public sealed class AddSessionSignInCountry : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "sign_in_country",
            table: "user_sessions",
            type: "TEXT",
            maxLength: 2,
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "sign_in_country", table: "user_sessions");
    }
}
