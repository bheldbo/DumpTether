using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DumpTether.Data.Migrations;

[DbContext(typeof(DumpTetherDbContext))]
[Migration("20261218000100_AddSessionSignInCountry")]
public sealed class AddSessionSignInCountry : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "sign_in_country",
            table: "user_sessions",
            type: "character varying(2)",
            maxLength: 2,
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "sign_in_country", table: "user_sessions");
    }
}
