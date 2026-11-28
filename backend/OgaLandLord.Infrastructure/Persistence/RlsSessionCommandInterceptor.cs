using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;
using OgaLandLord.Application.Common;

namespace OgaLandLord.Infrastructure.Persistence;

/// <summary>
/// Sets PostgreSQL transaction-scoped session variable `app.current_organisation_id` via `set_config(..., true)` (equivalent to SET LOCAL)
/// for defence-in-depth multi-tenant Row-Level Security (SRS §7.4).
/// </summary>
public class RlsSessionCommandInterceptor : DbTransactionInterceptor
{
    private readonly ICurrentUserContext _currentUser;

    public RlsSessionCommandInterceptor(ICurrentUserContext currentUser)
    {
        _currentUser = currentUser;
    }

    public override async ValueTask<DbTransaction> TransactionStartedAsync(
        DbConnection connection,
        TransactionEndEventData eventData,
        DbTransaction result,
        CancellationToken cancellationToken = default)
    {
        if (connection.GetType().Name.Contains("Npgsql", StringComparison.OrdinalIgnoreCase))
        {
            using var cmd = connection.CreateCommand();
            cmd.Transaction = result;
            string orgVal = _currentUser.ActiveOrganisationId?.ToString() ?? string.Empty;
            string adminFlag = _currentUser.IsPlatformAdmin ? "true" : "false";

            var pOrg = cmd.CreateParameter();
            pOrg.ParameterName = "orgVal";
            pOrg.Value = orgVal;
            cmd.Parameters.Add(pOrg);

            var pAdmin = cmd.CreateParameter();
            pAdmin.ParameterName = "adminFlag";
            pAdmin.Value = adminFlag;
            cmd.Parameters.Add(pAdmin);

            cmd.CommandText = "SELECT set_config('app.current_organisation_id', @orgVal, true), set_config('app.is_platform_admin', @adminFlag, true);";
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return await base.TransactionStartedAsync(connection, eventData, result, cancellationToken);
    }
}
