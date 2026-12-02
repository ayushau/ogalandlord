using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OgaLandLord.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddBrandSettingsJson : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "BrandSettingsJson",
                schema: "lookup",
                table: "PlatformRuntimeSettings",
                type: "text",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "BrandSettingsJson",
                schema: "lookup",
                table: "PlatformRuntimeSettings");
        }
    }
}
