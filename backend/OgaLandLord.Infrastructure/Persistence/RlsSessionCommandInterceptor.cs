using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;
using OgaLandLord.Application.Common;

namespace OgaLandLord.Infrastructure.Persistence;

/// <summary>
/// Sets PostgreSQL transaction/connection-scoped session variables `app.current_organisation_id` and `app.is_platform_admin`
/// strictly from server-verified organisation membership (`VerifiedOrganisationId`), never raw client headers.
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
            // SECURITY: Only inject VerifiedOrganisationId (populated after DB membership check), never raw X-Organisation-Id header!
            string orgVal = _currentUser.VerifiedOrganisationId?.ToString() ?? string.Empty;
            string userVal = _currentUser.UserId?.ToString() ?? string.Empty;
            string adminFlag = _currentUser.IsPlatformAdmin ? "true" : "false";

            var pOrg = cmd.CreateParameter();
            pOrg.ParameterName = "orgVal";
            pOrg.Value = orgVal;
            cmd.Parameters.Add(pOrg);

            var pUser = cmd.CreateParameter();
            pUser.ParameterName = "userVal";
            pUser.Value = userVal;
            cmd.Parameters.Add(pUser);

            var pAdmin = cmd.CreateParameter();
            pAdmin.ParameterName = "adminFlag";
            pAdmin.Value = adminFlag;
            cmd.Parameters.Add(pAdmin);

            cmd.CommandText = "SELECT set_config('app.current_organisation_id', @orgVal, true), set_config('app.current_user_id', @userVal, true), set_config('app.is_platform_admin', @adminFlag, true);";
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }

        return await base.TransactionStartedAsync(connection, eventData, result, cancellationToken);
    }
}
