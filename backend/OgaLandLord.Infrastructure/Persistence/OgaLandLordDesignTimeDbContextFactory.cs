using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace OgaLandLord.Infrastructure.Persistence;

/// <summary>
/// Design-time factory for <c>dotnet ef migrations</c>. Uses <c>OGL_MIGRATIONS_CONNECTION</c> when set, otherwise a
/// local placeholder (adding migrations does not connect to the database).
/// </summary>
public sealed class OgaLandLordDesignTimeDbContextFactory : IDesignTimeDbContextFactory<OgaLandLordDbContext>
{
    public OgaLandLordDbContext CreateDbContext(string[] args)
    {
        string conn = Environment.GetEnvironmentVariable("OGL_MIGRATIONS_CONNECTION")
                      ?? "Host=localhost;Port=5432;Database=ogalandlord;Username=postgres";

        var options = new DbContextOptionsBuilder<OgaLandLordDbContext>()
            .UseNpgsql(conn, npgsql => npgsql.MigrationsHistoryTable("__EFMigrationsHistory", "audit"))
            .Options;

        return new OgaLandLordDbContext(options);
    }
}
