using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace OgaLandLord.Infrastructure.Persistence;

/// <summary>
/// Applies EF Core migrations, adopting databases that were originally created with <c>EnsureCreated</c>.
/// <list type="number">
/// <item>Fresh database â†’ <c>Migrate()</c> creates the full schema from the migrations.</item>
/// <item>Legacy database (tables exist, no migration history) â†’ the baseline migration is recorded as already
/// applied (its schema is already present), then any newer migrations are applied normally.</item>
/// <item>Migrated database â†’ only pending migrations are applied.</item>
/// </list>
/// A PostgreSQL advisory lock serialises concurrent starters (e.g. several instances or a release job).
/// </summary>
public static class MigrationRunner
{
    public const string BaselineMigrationId = "20261130212013_InitialBaseline";
    private const long AdvisoryLockKey = 0x0661_4C4C_4D49_4752; // "OgaLLMIGR"

    public static async Task MigrateWithBaselineAsync(OgaLandLordDbContext db, CancellationToken ct = default)
    {
        if (!db.Database.IsRelational())
        {
            await db.Database.EnsureCreatedAsync(ct);
            return;
        }

        await db.Database.OpenConnectionAsync(ct);
        try
        {
            await db.Database.ExecuteSqlRawAsync($"SELECT pg_advisory_lock({AdvisoryLockKey});", ct);

            bool historyExists = await ScalarBoolAsync(db,
                "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'audit' AND table_name = '__EFMigrationsHistory')", ct);
            bool legacySchemaExists = await ScalarBoolAsync(db,
                "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'identity' AND table_name = 'Users')", ct);

            if (legacySchemaExists && !historyExists)
            {
                string productVersion = typeof(DbContext).Assembly.GetName().Version?.ToString(3) ?? "10.0.0";
                await db.Database.ExecuteSqlRawAsync(@"
                    CREATE SCHEMA IF NOT EXISTS audit;
                    CREATE TABLE IF NOT EXISTS audit.""__EFMigrationsHistory"" (
                        ""MigrationId"" character varying(150) NOT NULL,
                        ""ProductVersion"" character varying(32) NOT NULL,
                        CONSTRAINT ""PK___EFMigrationsHistory"" PRIMARY KEY (""MigrationId"")
                    );", ct);
                await db.Database.ExecuteSqlRawAsync(
                    @"INSERT INTO audit.""__EFMigrationsHistory"" (""MigrationId"", ""ProductVersion"") VALUES ({0}, {1}) ON CONFLICT DO NOTHING;",
                    [BaselineMigrationId, productVersion], ct);
            }

            await db.GetService<IMigrator>().MigrateAsync(cancellationToken: ct);
        }
        finally
        {
            try { await db.Database.ExecuteSqlRawAsync($"SELECT pg_advisory_unlock({AdvisoryLockKey});", CancellationToken.None); } catch { /* connection closing */ }
            await db.Database.CloseConnectionAsync();
        }
    }

    private static async Task<bool> ScalarBoolAsync(OgaLandLordDbContext db, string sql, CancellationToken ct)
    {
        var conn = db.Database.GetDbConnection();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        var result = await cmd.ExecuteScalarAsync(ct);
        return result is bool b && b;
    }
}
