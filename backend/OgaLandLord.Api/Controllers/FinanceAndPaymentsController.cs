using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.Finance;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.Subscriptions;
using OgaLandLord.Infrastructure.Services;

namespace OgaLandLord.Api.Controllers;

[ApiController]
[Route("api/v1")]
public class FinanceAndPaymentsController : ControllerBase
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;
    private readonly RentalFinanceService _finance;
    private readonly HouseHuntingDiscoveryService _houseHunting;
    private readonly IPaymentGatewayService _gateway;
    private readonly IAuditService _audit;

    public FinanceAndPaymentsController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        RentalFinanceService finance,
        HouseHuntingDiscoveryService houseHunting,
        IPaymentGatewayService gateway,
        IAuditService audit)
    {
        _db = db;
        _currentUser = currentUser;
        _finance = finance;
        _houseHunting = houseHunting;
        _gateway = gateway;
        _audit = audit;
    }

    [Authorize]
    [HttpGet("landlord/dashboard")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetLandlordDashboard(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        int totalProps = await _db.Properties.CountAsync(p => p.OrganisationId == orgId && !p.IsDeleted, ct);
        int totalUnits = await _db.Units.CountAsync(u => u.OrganisationId == orgId && !u.IsDeleted, ct);
        int occupiedUnits = await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => t.UnitId)
            .Distinct()
            .CountAsync(ct);

        decimal rentCollected = await _db.Payments.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && p.Purpose == PaymentPurpose.RentalPayment && p.Status == PaymentStatus.Verified && !p.IsReversed)
            .SumAsync(p => (decimal?)p.Amount, ct) ?? 0m;

        decimal outstanding = await _db.RentObligations.AsNoTracking()
            .Where(o => o.OrganisationId == orgId && o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .SumAsync(o => (decimal?)o.BalanceAmount, ct) ?? 0m;

        decimal expensesTotal = await _db.Expenses.AsNoTracking()
            .Where(e => e.OrganisationId == orgId)
            .SumAsync(e => (decimal?)e.Amount, ct) ?? 0m;

        int openMaintenance = await _db.MaintenanceRequests.CountAsync(
            m => m.OrganisationId == orgId && m.Status != MaintenanceStatus.TenantConfirmation && m.Status != MaintenanceStatus.Resolved, ct);

        int expiringTenancies = await _db.Tenancies.CountAsync(
            t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.EndDateUtc <= now.AddDays(60), ct);

        // 6-Month Collection Series
        var recentPayments = await _db.Payments.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && p.Purpose == PaymentPurpose.RentalPayment && p.Status == PaymentStatus.Verified && !p.IsReversed && p.PaidAtUtc >= now.AddMonths(-6))
            .Select(p => new { p.PaidAtUtc, p.Amount })
            .ToListAsync(ct);

        var sixMonths = Enumerable.Range(0, 6).Select(offset =>
        {
            var dt = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(-5 + offset);
            decimal monthSum = recentPayments
                .Where(p => p.PaidAtUtc.Year == dt.Year && p.PaidAtUtc.Month == dt.Month)
                .Sum(p => p.Amount);
            return new { Month = dt.ToString("MMM yyyy"), Amount = monthSum };
        }).ToList();

        var rawLogs = await (
            from a in _db.AuditLogs.AsNoTracking()
            join u in _db.Users.AsNoTracking() on a.ActorUserId equals u.Id into ujoin
            from usr in ujoin.DefaultIfEmpty()
            join up in _db.UserProfiles.AsNoTracking() on a.ActorUserId equals up.UserId into pjoin
            from prof in pjoin.DefaultIfEmpty()
            where a.OrganisationId == orgId
            orderby a.CreatedAtUtc descending
            select new
            {
                a.Id,
                a.Action,
                a.EntityType,
                a.MetadataJson,
                ActorName = prof != null ? $"{prof.FirstName} {prof.LastName}" : (usr != null ? usr.Email : "System"),
                a.CreatedAtUtc
            })
            .Take(12)
            .ToListAsync(ct);

        var recentLogs = rawLogs.Select(a =>
        {
            var (cat, summary) = AuditLogHumaniser.Humanise(a.Action, a.EntityType, a.MetadataJson);
            return new
            {
                a.Id,
                Category = cat,
                Summary = summary,
                a.ActorName,
                a.CreatedAtUtc
            };
        }).ToList();

        decimal contractedRentRoll = await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.EndDateUtc >= now)
            .SumAsync(t => (decimal?)t.RentAmount, ct) ?? 0m;

        return Ok(new ApiEnvelope<object>(true, new
        {
            TotalProperties = totalProps,
            TotalUnits = totalUnits,
            OccupiedUnits = occupiedUnits,
            VacantUnits = Math.Max(0, totalUnits - occupiedUnits),
            OccupancyRatePercent = totalUnits > 0 ? decimal.Round((decimal)occupiedUnits / totalUnits * 100m, 1) : 0m,
            ContractedAnnualRentRoll = contractedRentRoll,
            RentCollected = rentCollected,
            OutstandingArrears = outstanding,
            TotalExpenses = expensesTotal,
            NetOperatingCashflow = rentCollected - expensesTotal,
            OpenMaintenanceCount = openMaintenance,
            ExpiringTenanciesCount = expiringTenancies,
            RentCollectionLast6Months = sixMonths,
            RecentActivities = recentLogs
        }));
    }

    [Authorize]
    [HttpGet("landlord/activity-trail")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetReadableActivityTrail(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] string? module = null,
        [FromQuery] string? user = null,
        [FromQuery] DateTime? fromUtc = null,
        [FromQuery] DateTime? toUtc = null,
        CancellationToken ct = default)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);

        DateTime? normalizedFrom = fromUtc.HasValue
            ? DateTime.SpecifyKind(fromUtc.Value, DateTimeKind.Utc)
            : null;
        DateTime? normalizedTo = toUtc.HasValue
            ? (toUtc.Value.TimeOfDay == TimeSpan.Zero
                ? DateTime.SpecifyKind(toUtc.Value.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc)
                : DateTime.SpecifyKind(toUtc.Value, DateTimeKind.Utc))
            : null;

        var baseQuery = _db.AuditLogs.AsNoTracking().Where(a => a.OrganisationId == orgId);
        if (normalizedFrom.HasValue)
            baseQuery = baseQuery.Where(a => a.CreatedAtUtc >= normalizedFrom.Value);
        if (normalizedTo.HasValue)
            baseQuery = baseQuery.Where(a => a.CreatedAtUtc <= normalizedTo.Value);
        if (!string.IsNullOrWhiteSpace(user) && Guid.TryParse(user.Trim(), out var actorFilterGuid))
            baseQuery = baseQuery.Where(a => a.ActorUserId == actorFilterGuid);

        int sqlFetchCap = Math.Clamp(page * pageSize * 5, 250, 2500);
        var rawRows = await (
            from a in baseQuery
            join u in _db.Users.AsNoTracking() on a.ActorUserId equals u.Id into ujoin
            from usr in ujoin.DefaultIfEmpty()
            join up in _db.UserProfiles.AsNoTracking() on a.ActorUserId equals up.UserId into pjoin
            from prof in pjoin.DefaultIfEmpty()
            orderby a.CreatedAtUtc descending
            select new
            {
                a.Id,
                a.Action,
                a.EntityType,
                a.MetadataJson,
                a.ActorUserId,
                ActorEmail = usr != null ? usr.Email : string.Empty,
                ActorName = prof != null && (prof.FirstName != "" || prof.LastName != "")
                    ? $"{prof.FirstName} {prof.LastName}".Trim()
                    : (usr != null ? usr.Email : "System"),
                a.CreatedAtUtc
            }).Take(sqlFetchCap).ToListAsync(ct);

        var projected = rawRows.Select(r =>
        {
            string mod = AuditLogHumaniser.ResolveModule(r.Action, r.EntityType);
            var (cat, summary) = AuditLogHumaniser.Humanise(r.Action, r.EntityType, r.MetadataJson);
            string actorKey = r.ActorUserId.HasValue && r.ActorUserId.Value != Guid.Empty
                ? r.ActorUserId.Value.ToString()
                : "system";
            string actorDisplay = !string.IsNullOrWhiteSpace(r.ActorEmail) && !string.Equals(r.ActorName, r.ActorEmail, StringComparison.OrdinalIgnoreCase)
                ? $"{r.ActorName} ({r.ActorEmail})"
                : r.ActorName;

            return new
            {
                r.Id,
                Module = mod,
                Category = cat,
                Summary = summary,
                r.Action,
                r.ActorUserId,
                ActorKey = actorKey,
                r.ActorName,
                r.ActorEmail,
                ActorDisplay = actorDisplay,
                r.CreatedAtUtc
            };
        }).ToList();

        var availableModules = projected
            .Select(x => x.Module)
            .Concat(new[]
            {
                "Properties",
                "Apartments",
                "Tenancies",
                "Agreements",
                "Finance & Payments",
                "Maintenance",
                "Marketplace & House-Hunting",
                "Organisations & Team",
                "Storage & Documents"
            })
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(x => x, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var availableUsers = projected
            .GroupBy(x => x.ActorKey, StringComparer.OrdinalIgnoreCase)
            .Select(g =>
            {
                var first = g.First();
                return new
                {
                    Key = first.ActorKey,
                    Name = first.ActorName,
                    Email = first.ActorEmail,
                    Label = first.ActorDisplay
                };
            })
            .OrderBy(x => x.Label, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var filtered = projected.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(module))
        {
            string mTrim = module.Trim();
            filtered = filtered.Where(x => string.Equals(x.Module, mTrim, StringComparison.OrdinalIgnoreCase));
        }
        if (!string.IsNullOrWhiteSpace(user))
        {
            string uTrim = user.Trim();
            filtered = filtered.Where(x =>
                string.Equals(x.ActorKey, uTrim, StringComparison.OrdinalIgnoreCase) ||
                x.ActorDisplay.Contains(uTrim, StringComparison.OrdinalIgnoreCase) ||
                x.ActorEmail.Contains(uTrim, StringComparison.OrdinalIgnoreCase));
        }

        var filteredList = filtered.ToList();
        int total = filteredList.Count;
        var pageItems = filteredList.Skip((page - 1) * pageSize).Take(pageSize).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = pageItems,
            AvailableModules = availableModules,
            AvailableUsers = availableUsers,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))
        }));
    }

    [Authorize]
    [HttpGet("rent-obligations")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetRentObligations(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var list = await (
            from o in _db.RentObligations.AsNoTracking()
            join t in _db.Tenants.AsNoTracking() on o.TenantId equals t.Id
            join p in _db.Properties.AsNoTracking() on o.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on o.UnitId equals u.Id
            where o.OrganisationId == orgId && (access.CanAccessAllProperties || access.AllowedPropertyIds!.Contains(o.PropertyId))
            orderby o.DueDateUtc descending
            select new
            {
                o.Id,
                o.TenancyId,
                TenantName = t.FullName,
                PropertyName = p.Name,
                u.UnitNumber,
                ObligationType = o.ObligationType.ToString(),
                o.Title,
                o.DueDateUtc,
                o.TotalAmount,
                o.AmountPaid,
                o.BalanceAmount,
                Status = o.Status.ToString()
            }).Take(500).ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpPost("rent-obligations")]
    public Task<ActionResult<ApiEnvelope<object>>> CreateObligation([FromBody] CreateRentObligationRequest req, CancellationToken ct)
    {
        throw new InvalidOperationException(
            "Rent, service charge, and other tenancy charges are not billed or paid on OgaLandLord. Ensure rent and all charges are settled off-platform before creating a tenancy. Only subscription payments are processed on the portal.");
    }

    [Authorize]
    [HttpGet("payments")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPayments(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var list = await _db.Payments.AsNoTracking()
            .Where(p => p.OrganisationId == orgId)
            .OrderByDescending(p => p.PaidAtUtc)
            .Take(500)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpPost("payments")]
    public Task<ActionResult<ApiEnvelope<object>>> RecordManualPayment([FromBody] RecordManualPaymentRequest req, CancellationToken ct)
    {
        throw new InvalidOperationException(
            "Rent, service charge, and other tenancy payments are not processed on OgaLandLord. Only subscription payments are permitted on the portal.");
    }

    [Authorize]
    [HttpPost("payments/{id:guid}/reverse")]
    public async Task<ActionResult<ApiEnvelope<object>>> ReversePayment(Guid id, [FromBody] ReversePaymentRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var reversal = await _finance.ReverseRentalPaymentAsync(orgId, id, _currentUser.UserId!.Value, req.Reason, ct);
        return Ok(new ApiEnvelope<object>(true, reversal, "Payment reversed via auditable adjustment ledger."));
    }

    [Authorize]
    [HttpGet("receipts")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetReceipts(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var list = await _db.Receipts.AsNoTracking()
            .Where(r => r.OrganisationId == orgId && (access.CanAccessAllProperties || access.AllowedPropertyIds!.Contains(r.PropertyId)))
            .OrderByDescending(r => r.PaymentDateUtc)
            .Take(500)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpGet("receipts/{id:guid}/download")]
    public async Task<IActionResult> DownloadReceipt(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var r = await _db.Receipts.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw new KeyNotFoundException("Receipt not found.");

        bool isTenant = await _db.Tenants.AsNoTracking()
            .AnyAsync(t => t.Id == r.TenantId && t.UserId == uid && t.IsEnabled && t.PortalConsentAccepted, ct);
        bool isStaff = await _db.UserOrganisationMemberships.AsNoTracking()
            .AnyAsync(m => m.OrganisationId == r.OrganisationId && m.UserId == uid && m.IsActive &&
                           (m.Role == SystemRole.OrganisationOwner || m.Role == SystemRole.OrganisationAdministrator ||
                            m.Role == SystemRole.FinanceOfficer || m.Role == SystemRole.PropertyManager), ct);
        if (!isTenant && !isStaff && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Not authorised to download this receipt.");

        var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == r.TenantId, ct);
        var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == r.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == r.UnitId, ct);

        string encReceiptNo = WebUtility.HtmlEncode(r.ReceiptNumber);
        string encTenantName = WebUtility.HtmlEncode(tenant?.FullName ?? "Tenant");
        string encPropName = WebUtility.HtmlEncode(prop?.Name ?? "");
        string encUnitNo = WebUtility.HtmlEncode(unit?.UnitNumber ?? "");
        string encNeighbourhood = WebUtility.HtmlEncode(prop?.Neighbourhood ?? "");
        string encState = WebUtility.HtmlEncode(prop?.State ?? "");
        string encCurrency = WebUtility.HtmlEncode(r.Currency);
        string encMethod = WebUtility.HtmlEncode(r.PaymentMethod);
        string encRef = WebUtility.HtmlEncode(r.PaymentReference);
        string encSource = WebUtility.HtmlEncode(r.VerificationSource.ToString());

        string htmlReceipt = $@"<!DOCTYPE html>
<html><head><meta charset='utf-8'><meta http-equiv='Content-Security-Policy' content=""default-src 'none'; style-src 'unsafe-inline';""><title>Receipt {encReceiptNo}</title>
<style>body{{font-family:Inter,Arial,sans-serif;padding:32px;color:#17211D;max-width:680px;margin:auto;}}
.hdr{{background:#123D32;color:#fff;padding:24px;border-radius:12px;display:flex;justify-content:space-between;}}
.tbl{{width:100%;border-collapse:collapse;margin-top:24px;}}
.tbl td{{padding:12px 8px;border-bottom:1px solid #e5e7eb;}}
.badge{{display:inline-block;padding:4px 10px;border-radius:999px;background:#D9F2E4;color:#16845B;font-weight:600;font-size:12px;}}
</style></head><body>
<div class='hdr'><div><h2 style='margin:0;'>OgaLandLord® Official Receipt</h2><p style='margin:4px 0 0;opacity:.85;'>Smarter Property Decisions. Better Rental Experiences.</p></div>
<div style='text-align:right;'><strong>#{encReceiptNo}</strong><br/><small>{r.PaymentDateUtc:dd MMM yyyy HH:mm} UTC</small></div></div>
{(r.IsVoidedByReversal ? "<p style='color:#C94B4B;font-weight:bold;'>VOIDED BY AUDITABLE REVERSAL</p>" : "")}
<table class='tbl'>
<tr><td><strong>Tenant</strong></td><td>{encTenantName}</td></tr>
<tr><td><strong>Property &amp; Unit</strong></td><td>{encPropName} — {encUnitNo} ({encNeighbourhood}, {encState})</td></tr>
<tr><td><strong>Amount Paid</strong></td><td><strong>₦{r.Amount:N2} ({encCurrency})</strong></td></tr>
<tr><td><strong>Payment Method &amp; Reference</strong></td><td>{encMethod} · {encRef}</td></tr>
<tr><td><strong>Verification Status</strong></td><td><span class='badge'>{encSource}</span></td></tr>
</table></body></html>";

        string safeFileName = System.Text.RegularExpressions.Regex.Replace(r.ReceiptNumber, @"[^A-Za-z0-9._-]", "-");
        return File(Encoding.UTF8.GetBytes(htmlReceipt), "text/html; charset=utf-8", $"{safeFileName}.html");
    }

    [Authorize]
    [HttpGet("expenses")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetExpenses(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var list = await _db.Expenses.AsNoTracking()
            .Where(e => e.OrganisationId == orgId && (access.CanAccessAllProperties || access.AllowedPropertyIds!.Contains(e.PropertyId)))
            .OrderByDescending(e => e.IncurredDateUtc)
            .Take(500)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpPost("expenses")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateExpense([FromBody] RecordExpenseRequest req, CancellationToken ct)
    {
        if (req.Amount <= 0)
            throw new InvalidOperationException("Expense amount must be strictly greater than zero.");

        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceManagers, null, req.PropertyId, ct);
        var orgId = access.OrganisationId;
        bool propOwned = await _db.Properties.AsNoTracking()
            .AnyAsync(p => p.Id == req.PropertyId && p.OrganisationId == orgId && !p.IsDeleted, ct);
        if (!propOwned)
            throw new UnauthorizedAccessException("Selected property does not belong to your organisation.");

        if (req.UnitId.HasValue)
        {
            bool unitOwned = await _db.Units.AsNoTracking()
                .AnyAsync(u => u.Id == req.UnitId.Value && u.PropertyId == req.PropertyId && u.OrganisationId == orgId && !u.IsDeleted, ct);
            if (!unitOwned)
                throw new UnauthorizedAccessException("Selected apartment does not belong to this property.");
        }

        if (req.MaintenanceRequestId.HasValue)
        {
            bool mntOwned = await _db.MaintenanceRequests.AsNoTracking()
                .AnyAsync(m => m.Id == req.MaintenanceRequestId.Value && m.OrganisationId == orgId, ct);
            if (!mntOwned)
                throw new UnauthorizedAccessException("Selected maintenance ticket does not belong to your organisation.");
        }

        var exp = new Expense
        {
            OrganisationId = orgId,
            PropertyId = req.PropertyId,
            UnitId = req.UnitId,
            MaintenanceRequestId = req.MaintenanceRequestId,
            Category = req.Category.Trim(),
            VendorName = req.VendorName.Trim(),
            Description = req.Description.Trim(),
            Amount = decimal.Round(req.Amount, 2),
            IncurredDateUtc = DateTime.SpecifyKind(req.IncurredDateUtc, DateTimeKind.Utc),
            RecordedByUserId = _currentUser.UserId!.Value
        };
        _db.Expenses.Add(exp);
        _db.FinancialTransactions.Add(new FinancialTransaction
        {
            OrganisationId = orgId,
            PropertyId = req.PropertyId,
            LedgerType = TransactionLedgerType.ExpenseRecorded,
            Purpose = PaymentPurpose.RentalPayment,
            Amount = exp.Amount,
            IsCredit = false,
            Description = $"Expense ({exp.Category}): {exp.Description}",
            ActorUserId = _currentUser.UserId!.Value
        });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, exp, "Expense recorded."));
    }

    [Authorize]
    [HttpGet("deposits")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetDeposits(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var list = await _db.Deposits.AsNoTracking()
            .Where(d => d.OrganisationId == orgId && (access.CanAccessAllProperties || access.AllowedPropertyIds!.Contains(d.PropertyId)))
            .Take(500)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpGet("reports/financial")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetFinancialStatement(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var ledger = await _db.FinancialTransactions.AsNoTracking()
            .Where(t => t.OrganisationId == orgId)
            .OrderByDescending(t => t.CreatedAtUtc)
            .Take(100)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, ledger));
    }

    [Authorize]
    [HttpGet("reports/financial/summary")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetLandlordFinancialReportSummary(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.AdvancedFinancialReports, ct);

        var paymentGroups = await _db.Payments.AsNoTracking()
            .Where(p => p.OrganisationId == orgId)
            .GroupBy(p => new { p.Purpose, p.SourceType, p.Status, p.IsReversed })
            .Select(g => new
            {
                g.Key.Purpose,
                g.Key.SourceType,
                g.Key.Status,
                g.Key.IsReversed,
                Total = g.Sum(x => x.Amount)
            })
            .ToListAsync(ct);

        decimal gatewayRent = paymentGroups
            .Where(p => p.Purpose == PaymentPurpose.RentalPayment && p.SourceType == PaymentSourceType.GatewayVerified && p.Status == PaymentStatus.Verified && !p.IsReversed)
            .Sum(p => p.Total);
        decimal manualRent = paymentGroups
            .Where(p => p.Purpose == PaymentPurpose.RentalPayment && p.SourceType == PaymentSourceType.ManualRecord && p.Status == PaymentStatus.Verified && !p.IsReversed)
            .Sum(p => p.Total);
        decimal reversedAmount = paymentGroups.Where(p => p.IsReversed).Sum(p => p.Total);

        decimal totalExpenses = await _db.Expenses.AsNoTracking()
            .Where(e => e.OrganisationId == orgId)
            .SumAsync(e => (decimal?)e.Amount, ct) ?? 0m;

        decimal depositsHeld = await _db.Deposits.AsNoTracking()
            .Where(d => d.OrganisationId == orgId)
            .SumAsync(d => (decimal?)(d.AmountHeld - d.AmountRefunded), ct) ?? 0m;

        decimal outstandingArrears = await _db.RentObligations.AsNoTracking()
            .Where(o => o.OrganisationId == orgId && o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .SumAsync(o => (decimal?)o.BalanceAmount, ct) ?? 0m;

        var ledger = await _db.FinancialTransactions.AsNoTracking()
            .Where(t => t.OrganisationId == orgId)
            .OrderByDescending(t => t.CreatedAtUtc)
            .Take(50)
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            GatewayVerifiedRent = gatewayRent,
            ManualRecordedRent = manualRent,
            TotalGrossRentCollected = gatewayRent + manualRent,
            TotalExpenses = totalExpenses,
            NetOperatingIncome = (gatewayRent + manualRent) - totalExpenses,
            ActiveDepositsHeld = depositsHeld,
            OutstandingArrears = outstandingArrears,
            ReversedAmount = reversedAmount,
            LedgerEntries = ledger
        }));
    }

    [Authorize]
    [HttpGet("reports/financial/export-csv")]
    public async Task<IActionResult> ExportLandlordFinancialCsv(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var entries = await _db.FinancialTransactions.AsNoTracking()
            .Where(t => t.OrganisationId == orgId)
            .OrderByDescending(t => t.CreatedAtUtc)
            .Take(10_000)
            .ToListAsync(ct);

        static string SafeCsvCell(string? raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string escaped = raw.Replace("\"", "\"\"");
            if (escaped.Length > 0 && (escaped[0] is '=' or '+' or '-' or '@' or '\t' or '\r'))
                escaped = $"'{escaped}";
            return $"\"{escaped}\"";
        }

        var sb = new StringBuilder();
        sb.AppendLine("CreatedAtUtc,LedgerType,Purpose,Direction,Amount,Currency,Description");
        foreach (var e in entries)
        {
            sb.AppendLine($"{e.CreatedAtUtc:O},{e.LedgerType},{e.Purpose},{(e.IsCredit ? "Credit" : "Debit")},{e.Amount:0.00},{e.Currency},{SafeCsvCell(e.Description)}");
        }

        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"landlord-financial-statement-{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    /// <summary>
    /// Returns unified payment provider readiness, actual resolved environment ("TEST" vs "LIVE"),
    /// fallback status, and mandatory TEST PAYMENT MODE warnings for Web, Android, and iOS clients.
    /// Never exposes secret keys.
    /// </summary>
    [Authorize]
    [HttpGet("payments/checkout-config")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetUnifiedCheckoutConfig(CancellationToken ct)
    {
        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        var envs = await _gateway.GetAllProviderEnvironmentsAsync(ct);
        string appMode = runtime?.IsLiveMode == true ? "LIVE" : "TEST";
        string defaultProvider = string.Equals(runtime?.ActivePaymentProvider, "Flutterwave", StringComparison.OrdinalIgnoreCase)
            ? "Flutterwave"
            : "Paystack";

        var byProvider = envs.ToDictionary(
            e => e.Provider,
            e => new
            {
                e.Provider,
                e.ApplicationMode,
                e.ActualProviderMode,
                e.CanProceed,
                e.IsFallbackToTest,
                e.FallbackReason,
                e.ConfigurationError,
                PublicKey = e.ResolvedPublicKey,
                RequiresTestModeWarning = string.Equals(e.ActualProviderMode, "TEST", StringComparison.OrdinalIgnoreCase),
                TestModeWarningTitle = string.Equals(e.ActualProviderMode, "TEST", StringComparison.OrdinalIgnoreCase)
                    ? "TEST PAYMENT MODE"
                    : null,
                TestModeWarningMessage = string.Equals(e.ActualProviderMode, "TEST", StringComparison.OrdinalIgnoreCase)
                    ? "This transaction is for testing only. No real money will be collected."
                    : null
            },
            StringComparer.OrdinalIgnoreCase);

        return Ok(new ApiEnvelope<object>(true, new
        {
            ApplicationMode = appMode,
            DefaultProvider = defaultProvider,
            AllowTestPaymentEntitlements = runtime?.AllowTestPaymentEntitlements ?? true,
            SupportedPurposes = new[] { nameof(PaymentPurpose.LandlordSubscription), nameof(PaymentPurpose.TenantAiCredits) },
            Providers = byProvider
        }));
    }

    /// <summary>
    /// Returns the authenticated user's platform payment history (segregating TEST vs LIVE)
    /// plus any pending transaction for mobile interrupted-checkout recovery.
    /// </summary>
    [Authorize]
    [HttpGet("payments/my-transactions")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMyPlatformPaymentTransactions(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var rows = await _db.Payments.AsNoTracking()
            .Where(p => p.PayerUserId == uid &&
                        (p.Purpose == PaymentPurpose.LandlordSubscription || p.Purpose == PaymentPurpose.TenantAiCredits))
            .OrderByDescending(p => p.CreatedAtUtc)
            .Take(50)
            .Select(p => new
            {
                TransactionId = p.Id,
                p.PaymentReference,
                p.Provider,
                Purpose = p.Purpose.ToString(),
                p.Amount,
                p.Currency,
                p.ApplicationMode,
                p.ActualProviderMode,
                p.IsFallbackToTest,
                p.FallbackReason,
                p.ProviderTransactionId,
                Status = p.Status.ToString(),
                p.FulfilmentStatus,
                p.ClientPlatform,
                p.FailureReason,
                p.CreatedAtUtc,
                p.VerifiedAtUtc,
                p.FulfilledAtUtc,
                IsTestTransaction = p.ActualProviderMode != "LIVE"
            })
            .ToListAsync(ct);

        var cutoff = DateTime.UtcNow.AddHours(-24);
        var pendingRecovery = rows.FirstOrDefault(r =>
            r.CreatedAtUtc >= cutoff &&
            (r.Status == nameof(PaymentStatus.Initiated) || r.Status == nameof(PaymentStatus.PendingVerification)));

        return Ok(new ApiEnvelope<object>(true, new
        {
            PendingRecoveryTransaction = pendingRecovery,
            Items = rows
        }));
    }

    /// <summary>
    /// Navigation-only mobile return bridge for Android Custom Tabs &amp; iOS ASWebAuthenticationSession.
    /// Never trusts or forwards payment status or amount — mobile client MUST verify with backend.
    /// </summary>
    [AllowAnonymous]
    [HttpGet("payments/mobile-return")]
    public IActionResult HandleMobileCheckoutReturn(
        [FromQuery] string? reference = null,
        [FromQuery] string? trxref = null,
        [FromQuery] string? tx_ref = null,
        [FromQuery] string? provider = null,
        [FromQuery] string? purpose = null)
    {
        string cleanRef = (reference ?? trxref ?? tx_ref ?? string.Empty).Trim();
        string cleanProvider = string.Equals(provider?.Trim(), "Flutterwave", StringComparison.OrdinalIgnoreCase)
            ? "Flutterwave"
            : "Paystack";
        string cleanPurpose = (purpose ?? string.Empty).Trim();

        string deepLink = $"ogalandlord://payment-callback?reference={Uri.EscapeDataString(cleanRef)}&provider={Uri.EscapeDataString(cleanProvider)}" +
                          (string.IsNullOrWhiteSpace(cleanPurpose) ? "" : $"&purpose={Uri.EscapeDataString(cleanPurpose)}");

        string encodedHtmlUrl = WebUtility.HtmlEncode(deepLink);
        string encodedJsUrl = JsonSerializer.Serialize(deepLink);

        string html = $@"<!doctype html>
<html lang=""en"">
<head>
  <meta charset=""utf-8"" />
  <meta name=""viewport"" content=""width=device-width, initial-scale=1"" />
  <title>Returning to OgaLandLord…</title>
  <meta http-equiv=""refresh"" content=""0;url={encodedHtmlUrl}"" />
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #F6F7F3; color: #17211D; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }}
    .panel {{ background: #FFFFFF; border: 1px solid #D8E2DD; border-radius: 8px; padding: 24px; max-width: 380px; width: 100%; text-align: center; }}
    .btn {{ display: inline-block; margin-top: 16px; background: #075B3D; color: #FFFFFF; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 18px; border-radius: 6px; }}
    .sub {{ color: #5B6B64; font-size: 13px; line-height: 1.5; margin-top: 8px; }}
  </style>
</head>
<body>
  <div class=""panel"">
    <strong>Returning to OgaLandLord App…</strong>
    <div class=""sub"">Your payment status will be verified securely by OgaLandLord servers.</div>
    <a class=""btn"" href=""{encodedHtmlUrl}"">Return to OgaLandLord</a>
  </div>
</body>
</html>";

        return Content(html, "text/html; charset=utf-8");
    }

    /// <summary>
    /// Initiates hosted Paystack or Flutterwave checkout strictly for LandlordSubscription or TenantAiCredits.
    /// Backend resolves the actual payment environment ("TEST" vs "LIVE") and fallback behaviour.
    /// Client-side completion NEVER activates entitlements without server-side verification!
    /// </summary>
    [Authorize]
    [EnableRateLimiting("payment-initiation")]
    [HttpPost("payments/checkout")]
    public async Task<ActionResult<ApiEnvelope<object>>> InitiateCheckout([FromBody] InitiateGatewayCheckoutRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;

        // Reject any client attempt to supply or override payment environment via headers or query string
        if (HttpContext?.Request is not null &&
            (HttpContext.Request.Query.ContainsKey("environmentMode") ||
             HttpContext.Request.Query.ContainsKey("actualProviderMode") ||
             HttpContext.Request.Query.ContainsKey("isLiveMode") ||
             HttpContext.Request.Headers.ContainsKey("X-Payment-Environment") ||
             HttpContext.Request.Headers.ContainsKey("X-Actual-Provider-Mode")))
        {
            _audit.LogSecurityEvent(
                "ClientEnvironmentOverrideBlocked",
                "Warning",
                "Blocked client attempt to supply payment environment override parameter during checkout initiation.",
                uid);
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("Clients are not permitted to specify the payment environment. Payment environment is resolved strictly by the server.");
        }

        var user = await _db.Users.AsNoTracking().FirstAsync(u => u.Id == uid, ct);
        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
        string customerName = profile is not null
            ? $"{profile.FirstName} {profile.LastName}".Trim()
            : user.Email;

        if (req.Purpose != PaymentPurpose.LandlordSubscription &&
            req.Purpose != PaymentPurpose.TenantAiCredits)
        {
            throw new InvalidOperationException(
                "OgaLandLord cannot be used to pay rent, service charges, caution deposits, legal fees, agency fees, or recurring utility bills. Only Landlord SaaS subscriptions and Tenant Pay-As-You-Go AI credit purchases are permitted.");
        }

        string normProvider = PaymentEnvironmentResolver.NormalizeProviderName(req.Provider);
        string clientPlatform = PaystackFlutterwaveGatewayService.NormalizeClientPlatform(req.ClientPlatform);
        string? cleanIdemKey = string.IsNullOrWhiteSpace(req.IdempotencyKey) ? null : req.IdempotencyKey.Trim();

        decimal amount;
        Guid? orgId = req.OrganisationId;
        decimal? purchasedCreditsQty = null;
        decimal? unitCreditPriceNgn = null;
        SubscriptionPlan? targetSubPlan = null;

        if (req.Purpose == PaymentPurpose.TenantAiCredits)
        {
            var (pricePerCredit, minCredits) = await _houseHunting.GetTenantAiCreditPricingAsync(ct);
            decimal creditsQty = req.CreditsQuantity.HasValue && req.CreditsQuantity.Value > 0m
                ? decimal.Round(req.CreditsQuantity.Value, 2)
                : (req.Amount > 0m ? decimal.Round(req.Amount / pricePerCredit, 2) : 0m);

            if (creditsQty < minCredits)
            {
                throw new InvalidOperationException(
                    $"Minimum AI credit purchase is {minCredits:N0} credits (₦{decimal.Round(minCredits * pricePerCredit, 2):N2} @ ₦{pricePerCredit:N2}/credit).");
            }

            // Server strictly computes package price so client cannot tamper with amount
            amount = decimal.Round(creditsQty * pricePerCredit, 2);
            purchasedCreditsQty = creditsQty;
            unitCreditPriceNgn = pricePerCredit;
            orgId = null;
        }
        else
        {
            if (!req.SubscriptionPlanId.HasValue)
                throw new InvalidOperationException("A valid Landlord subscription package must be selected before checkout.");

            var subAccess = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.OwnerAndAdmin, req.OrganisationId, null, ct);
            orgId = subAccess.OrganisationId;
            targetSubPlan = await _db.SubscriptionPlans.AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == req.SubscriptionPlanId.Value && p.IsActive && p.Audience == "Landlord", ct)
                ?? throw new KeyNotFoundException("Subscription plan not found or inactive.");

            if (targetSubPlan.IsFreemium || targetSubPlan.AnnualPrice <= 0m)
                throw new InvalidOperationException("Freemium landlord packages do not require payment checkout. Use the activate-freemium action instead.");

            // Server strictly enforces catalog plan price so client cannot modify package price
            amount = decimal.Round(targetSubPlan.AnnualPrice, 2);
        }

        // Idempotency & rapid double-tap protection: return existing initiated session if matching
        Payment? existingIdempotent = null;
        if (!string.IsNullOrWhiteSpace(cleanIdemKey))
        {
            existingIdempotent = await _db.Payments.AsNoTracking()
                .Where(p => p.PayerUserId == uid &&
                            p.IdempotencyKey == cleanIdemKey &&
                            p.Status != PaymentStatus.Failed &&
                            p.Status != PaymentStatus.Cancelled &&
                            p.Status != PaymentStatus.Abandoned)
                .OrderByDescending(p => p.CreatedAtUtc)
                .FirstOrDefaultAsync(ct);
        }
        else
        {
            var recentWindow = DateTime.UtcNow.AddSeconds(-10);
            existingIdempotent = await _db.Payments.AsNoTracking()
                .Where(p => p.PayerUserId == uid &&
                            p.Purpose == req.Purpose &&
                            p.Provider == normProvider &&
                            p.Amount == amount &&
                            p.OrganisationId == orgId &&
                            p.Status == PaymentStatus.Initiated &&
                            p.CheckoutUrl != null &&
                            p.CreatedAtUtc >= recentWindow)
                .OrderByDescending(p => p.CreatedAtUtc)
                .FirstOrDefaultAsync(ct);
        }

        if (existingIdempotent is not null && !string.IsNullOrWhiteSpace(existingIdempotent.CheckoutUrl))
        {
            var replaySession = new GatewayCheckoutSession(
                Provider: existingIdempotent.Provider,
                PaymentReference: existingIdempotent.PaymentReference,
                AuthorizationUrl: existingIdempotent.CheckoutUrl,
                Amount: existingIdempotent.Amount,
                Currency: existingIdempotent.Currency,
                IsLiveMode: string.Equals(existingIdempotent.ActualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase),
                PublicKey: null,
                AccessCode: null,
                ApplicationMode: existingIdempotent.ApplicationMode,
                ActualProviderMode: existingIdempotent.ActualProviderMode,
                IsFallbackToTest: existingIdempotent.IsFallbackToTest,
                FallbackReason: existingIdempotent.FallbackReason);

            return Ok(new ApiEnvelope<object>(true, new
            {
                PaymentId = existingIdempotent.Id,
                IdempotentReplay = true,
                Transaction = MapPaymentTransactionDto(existingIdempotent),
                Session = replaySession
            }));
        }

        // Resolve provider environment BEFORE persisting transaction so missing credentials safely block checkout
        var resolvedEnv = await _gateway.ResolveProviderEnvironmentAsync(normProvider, ct);
        if (!resolvedEnv.CanProceed)
        {
            throw new InvalidOperationException(
                resolvedEnv.ConfigurationError ??
                $"Checkout unavailable: {normProvider} credentials are not configured.");
        }

        string reference = $"OGL-{req.Purpose.ToString()[..3].ToUpperInvariant()}-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}";
        Guid pendingPaymentId = Guid.NewGuid();

        var session = await _gateway.InitiateCheckoutAsync(
            provider: normProvider,
            email: user.Email,
            amountNgn: amount,
            reference: reference,
            purpose: req.Purpose,
            ct: ct,
            subscriptionPlanId: targetSubPlan?.Id ?? req.SubscriptionPlanId,
            clientPlatform: clientPlatform,
            customerName: customerName,
            paymentId: pendingPaymentId,
            payerUserId: uid);

        var payment = new Payment
        {
            Id = pendingPaymentId,
            OrganisationId = orgId,
            PayerUserId = uid,
            Purpose = req.Purpose,
            SourceType = PaymentSourceType.GatewayVerified,
            Status = PaymentStatus.Initiated,
            Provider = session.Provider,
            PaymentMethod = $"{session.Provider} Hosted Checkout ({session.ActualProviderMode})",
            PaymentReference = reference,
            IdempotencyKey = cleanIdemKey,
            ApplicationMode = session.ApplicationMode,
            ActualProviderMode = session.ActualProviderMode,
            IsFallbackToTest = session.IsFallbackToTest,
            FallbackReason = session.FallbackReason,
            FulfilmentStatus = "Pending",
            ClientPlatform = clientPlatform,
            CheckoutUrl = session.AuthorizationUrl,
            Amount = amount,
            Currency = "NGN"
        };
        _db.Payments.Add(payment);

        if (req.Purpose == PaymentPurpose.TenantAiCredits && purchasedCreditsQty.HasValue && unitCreditPriceNgn.HasValue)
        {
            _db.TenantAiCreditPurchases.Add(new Domain.Modules.AI.TenantAiCreditPurchase
            {
                UserId = uid,
                PaymentId = payment.Id,
                PaymentReference = reference,
                CreditsPurchased = purchasedCreditsQty.Value,
                PricePerCreditNgn = unitCreditPriceNgn.Value,
                AmountPaidNgn = amount,
                Currency = "NGN",
                ApplicationMode = session.ApplicationMode,
                ActualProviderMode = session.ActualProviderMode,
                IsTestEntitlement = !string.Equals(session.ActualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase),
                PaymentStatus = PaymentStatus.Initiated
            });
        }
        else if (req.Purpose == PaymentPurpose.LandlordSubscription && targetSubPlan is not null && orgId.HasValue)
        {
            _db.SubscriptionPurchases.Add(new SubscriptionPurchase
            {
                OrganisationId = orgId.Value,
                SubscriptionPlanId = targetSubPlan.Id,
                PaymentId = payment.Id,
                BillingCycle = "Annual",
                Amount = amount,
                Currency = "NGN",
                PaymentReference = reference,
                ApplicationMode = session.ApplicationMode,
                ActualProviderMode = session.ActualProviderMode,
                FallbackReason = session.FallbackReason,
                Status = PaymentStatus.Initiated
            });
        }

        _audit.EnqueueAudit(
            "Payment.CheckoutInitiated",
            nameof(Payment),
            payment.Id.ToString(),
            orgId,
            uid,
            new
            {
                payment.PaymentReference,
                payment.Provider,
                Purpose = payment.Purpose.ToString(),
                payment.Amount,
                payment.Currency,
                payment.ApplicationMode,
                payment.ActualProviderMode,
                payment.IsFallbackToTest,
                payment.FallbackReason,
                payment.ClientPlatform
            });

        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            PaymentId = payment.Id,
            IdempotentReplay = false,
            Transaction = MapPaymentTransactionDto(payment),
            Session = session
        }));
    }

    private static object MapPaymentTransactionDto(Payment p) => new
    {
        TransactionId = p.Id,
        p.PaymentReference,
        p.Provider,
        PayerUserId = p.PayerUserId,
        p.OrganisationId,
        Purpose = p.Purpose.ToString(),
        p.Amount,
        p.Currency,
        p.ApplicationMode,
        p.ActualProviderMode,
        p.IsFallbackToTest,
        p.FallbackReason,
        p.ProviderTransactionId,
        Status = p.Status.ToString(),
        p.FulfilmentStatus,
        p.ClientPlatform,
        p.FailureReason,
        p.CreatedAtUtc,
        p.VerifiedAtUtc,
        p.FulfilledAtUtc,
        RequiresTestModeWarning = !string.Equals(p.ActualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase)
    };

    private async Task<OrganisationSubscription?> ActivateVerifiedLandlordSubscriptionIdempotentAsync(
        Payment confirmedPayment,
        Guid? queryPlanId,
        CancellationToken ct)
    {
        if (!confirmedPayment.OrganisationId.HasValue)
            return null;

        Guid orgId = confirmedPayment.OrganisationId.Value;
        var existingPurchase = await _db.SubscriptionPurchases
            .FirstOrDefaultAsync(sp => sp.PaymentReference == confirmedPayment.PaymentReference, ct);

        if (existingPurchase is not null)
        {
            if (queryPlanId.HasValue && queryPlanId.Value != existingPurchase.SubscriptionPlanId)
            {
                _audit.LogSecurityEvent(
                    "SubscriptionPlanTamperBlocked",
                    "Critical",
                    $"Blocked attempt to override checkout plan {existingPurchase.SubscriptionPlanId} with {queryPlanId.Value} on payment {confirmedPayment.PaymentReference}.",
                    _currentUser.UserId);
                await _db.SaveChangesAsync(ct);
                throw new UnauthorizedAccessException("Subscription package mismatch against checkout session.");
            }

            if (existingPurchase.Status == PaymentStatus.Verified)
            {
                return await _db.OrganisationSubscriptions.AsNoTracking()
                    .Where(s => s.OrganisationId == orgId && s.SubscriptionPlanId == existingPurchase.SubscriptionPlanId)
                    .OrderByDescending(s => s.ExpiresAtUtc)
                    .FirstOrDefaultAsync(ct);
            }
        }

        Guid resolvedPlanId = existingPurchase?.SubscriptionPlanId
                              ?? queryPlanId
                              ?? throw new InvalidOperationException("Subscription plan reference missing for landlord subscription payment.");

        var plan = await _db.SubscriptionPlans.AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == resolvedPlanId && p.Audience == "Landlord", ct)
            ?? throw new KeyNotFoundException("Subscription plan not found.");

        if (decimal.Round(confirmedPayment.Amount, 2) < decimal.Round(plan.AnnualPrice, 2))
        {
            _audit.LogSecurityEvent(
                "SubscriptionAmountInsufficient",
                "Critical",
                $"Blocked activation of '{plan.Name}' (₦{plan.AnnualPrice:N2}) using payment {confirmedPayment.PaymentReference} of ₦{confirmedPayment.Amount:N2}.",
                _currentUser.UserId);
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("Verified payment amount does not match the selected subscription package price.");
        }

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isPlatformLive = runtime?.IsLiveMode == true;
        bool allowTestEntitlements = runtime?.AllowTestPaymentEntitlements ?? true;
        bool isLivePayment = string.Equals(confirmedPayment.ActualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase) &&
                             string.Equals(confirmedPayment.ApplicationMode, "LIVE", StringComparison.OrdinalIgnoreCase);

        if (existingPurchase is not null)
        {
            existingPurchase.Status = PaymentStatus.Verified;
            existingPurchase.PaymentId ??= confirmedPayment.Id;
            existingPurchase.ActualProviderMode = isLivePayment ? "LIVE" : "TEST";
        }
        else
        {
            _db.SubscriptionPurchases.Add(new SubscriptionPurchase
            {
                OrganisationId = orgId,
                SubscriptionPlanId = plan.Id,
                PaymentId = confirmedPayment.Id,
                Amount = confirmedPayment.Amount,
                Currency = confirmedPayment.Currency,
                PaymentReference = confirmedPayment.PaymentReference,
                ApplicationMode = confirmedPayment.ApplicationMode,
                ActualProviderMode = isLivePayment ? "LIVE" : "TEST",
                FallbackReason = confirmedPayment.FallbackReason,
                Status = PaymentStatus.Verified
            });
        }

        // Section 11: A TEST payment must NEVER grant a real customer's paid LIVE entitlement!
        if (!isLivePayment && (isPlatformLive || string.Equals(confirmedPayment.ApplicationMode, "LIVE", StringComparison.OrdinalIgnoreCase) || !allowTestEntitlements))
        {
            confirmedPayment.FulfilmentStatus = "TestOnlyNoLiveEntitlement";
            confirmedPayment.FulfilledAtUtc = DateTime.UtcNow;
            _audit.EnqueueAudit(
                "Subscription.TestTransactionNoLiveEntitlement",
                nameof(Payment),
                confirmedPayment.Id.ToString(),
                orgId,
                confirmedPayment.PayerUserId,
                new { summary = $"Verified TEST transaction {confirmedPayment.PaymentReference} recorded without granting LIVE paid subscription." });
            await _db.SaveChangesAsync(ct);
            return null;
        }

        var sub = new OrganisationSubscription
        {
            OrganisationId = orgId,
            SubscriptionPlanId = plan.Id,
            BillingCycle = "Annual",
            Status = "Active",
            IsTestEntitlement = !isLivePayment,
            SourcePaymentId = confirmedPayment.Id,
            StartsAtUtc = DateTime.UtcNow,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(plan.ValidityDays > 0 ? plan.ValidityDays : 365)
        };
        _db.OrganisationSubscriptions.Add(sub);

        confirmedPayment.FulfilmentStatus = isLivePayment ? "Fulfilled" : "TestFulfilled";
        confirmedPayment.FulfilledAtUtc = DateTime.UtcNow;

        await _db.SaveChangesAsync(ct);
        return sub;
    }

    private async Task EnsureCallerAuthorisedForPaymentAsync(Payment payment, Guid callerUserId, CancellationToken ct)
    {
        bool isAuthorisedCaller = payment.PayerUserId == callerUserId ||
                                  _currentUser.IsPlatformAdmin ||
                                  (payment.OrganisationId.HasValue &&
                                   await _db.UserOrganisationMemberships.AsNoTracking()
                                       .AnyAsync(m => m.OrganisationId == payment.OrganisationId.Value && m.UserId == callerUserId && m.IsActive, ct));
        if (!isAuthorisedCaller)
        {
            _audit.LogSecurityEvent(
                "CrossUserPaymentAccessBlocked",
                "Critical",
                $"Blocked user {callerUserId} from accessing/verifying payment {payment.PaymentReference} owned by {payment.PayerUserId}.",
                callerUserId);
            await _db.SaveChangesAsync(ct);
            throw new UnauthorizedAccessException("Not authorised to access or verify this payment transaction.");
        }
    }

    private async Task<(string VerificationState, Payment Payment, Receipt? Receipt, object? Entitlement, string Message)> VerifyAndFulfilCoreAsync(
        Payment payment,
        Guid actorUserId,
        Guid? subscriptionPlanId,
        bool clientCancelled,
        CancellationToken ct)
    {
        // Idempotent fast-path if already verified & fulfilled
        if (payment.Status == PaymentStatus.Verified)
        {
            object? existingEntitlement = null;
            if (payment.Purpose == PaymentPurpose.LandlordSubscription)
            {
                existingEntitlement = await ActivateVerifiedLandlordSubscriptionIdempotentAsync(payment, subscriptionPlanId, ct);
            }
            else if (payment.Purpose == PaymentPurpose.TenantAiCredits)
            {
                existingEntitlement = await _houseHunting.ActivateVerifiedTenantCreditPurchaseAsync(payment.PayerUserId, payment, ct);
            }

            var existingReceipt = payment.OrganisationId.HasValue
                ? await _db.Receipts.AsNoTracking().FirstOrDefaultAsync(r => r.PaymentId == payment.Id, ct)
                : null;

            return ("Succeeded", payment, existingReceipt, existingEntitlement, "Payment verified server-side and entitlement processed.");
        }

        ProviderVerificationResult gatewayResult;
        try
        {
            gatewayResult = await _gateway.InspectTransactionServerSideAsync(
                payment.Provider,
                payment.PaymentReference,
                payment.ActualProviderMode,
                ct);
        }
        catch (Exception ex)
        {
            return ("Unavailable", payment, null, null, ex.Message);
        }

        if (gatewayResult.State == "Unavailable")
        {
            if (payment.Status == PaymentStatus.Initiated)
            {
                payment.Status = PaymentStatus.PendingVerification;
                await _db.SaveChangesAsync(ct);
            }
            return ("Unavailable", payment, null, null, gatewayResult.ProviderMessage ?? "Payment verification is temporarily unavailable. Please retry shortly.");
        }

        if (gatewayResult.State == "Pending")
        {
            if (clientCancelled)
            {
                payment.Status = PaymentStatus.Cancelled;
                payment.FulfilmentStatus = "NotApplicable";
                payment.FailureReason = "Checkout cancelled before payment completion.";
                await UpdateLinkedPurchaseStatusAsync(payment, PaymentStatus.Cancelled, ct);
                await _db.SaveChangesAsync(ct);
                return ("Cancelled", payment, null, null, "Payment was cancelled before completion.");
            }

            payment.Status = PaymentStatus.PendingVerification;
            await _db.SaveChangesAsync(ct);
            return ("Pending", payment, null, null, gatewayResult.ProviderMessage ?? "Awaiting payment confirmation from provider.");
        }

        if (gatewayResult.State is "Cancelled" or "Abandoned")
        {
            payment.Status = gatewayResult.State == "Abandoned" ? PaymentStatus.Abandoned : PaymentStatus.Cancelled;
            payment.FulfilmentStatus = "NotApplicable";
            payment.FailureReason = gatewayResult.ProviderMessage ?? $"Payment {gatewayResult.State.ToLowerInvariant()} at provider.";
            await UpdateLinkedPurchaseStatusAsync(payment, payment.Status, ct);
            await _db.SaveChangesAsync(ct);
            return ("Cancelled", payment, null, null, payment.FailureReason);
        }

        if (!gatewayResult.Verified)
        {
            payment.Status = PaymentStatus.Failed;
            payment.FulfilmentStatus = "Failed";
            payment.FailureReason = gatewayResult.ProviderMessage ?? "Provider reported payment failure.";
            await UpdateLinkedPurchaseStatusAsync(payment, PaymentStatus.Failed, ct);
            await _db.SaveChangesAsync(ct);
            return ("Failed", payment, null, null, payment.FailureReason);
        }

        // Never allow a TEST gateway response to be represented as LIVE
        if (string.Equals(gatewayResult.ReportedEnvironment, "TEST", StringComparison.OrdinalIgnoreCase))
        {
            payment.ActualProviderMode = "TEST";
        }

        var (confirmedPayment, receipt) = await _finance.ConfirmGatewayVerifiedPaymentIdempotentAsync(
            payment.PaymentReference,
            gatewayResult.AmountNgn,
            gatewayResult.Currency,
            gatewayResult.ProviderTransactionId,
            actorUserId,
            ct);

        object? activatedEntitlement = null;
        if (confirmedPayment.Purpose == PaymentPurpose.TenantAiCredits)
        {
            activatedEntitlement = await _houseHunting.ActivateVerifiedTenantCreditPurchaseAsync(
                confirmedPayment.PayerUserId, confirmedPayment, ct);
        }
        else if (confirmedPayment.Purpose == PaymentPurpose.HouseHuntingFee)
        {
            activatedEntitlement = await _houseHunting.ActivateVerifiedPurchaseEntitlementAsync(
                confirmedPayment.PayerUserId, confirmedPayment, null, ct);
            confirmedPayment.FulfilmentStatus = string.Equals(confirmedPayment.ActualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase)
                ? "Fulfilled"
                : "TestFulfilled";
            confirmedPayment.FulfilledAtUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);
        }
        else if (confirmedPayment.Purpose == PaymentPurpose.LandlordSubscription)
        {
            activatedEntitlement = await ActivateVerifiedLandlordSubscriptionIdempotentAsync(
                confirmedPayment, subscriptionPlanId, ct);
        }

        return ("Succeeded", confirmedPayment, receipt, activatedEntitlement, "Payment verified server-side and entitlement processed.");
    }

    private async Task UpdateLinkedPurchaseStatusAsync(Payment payment, PaymentStatus nextStatus, CancellationToken ct)
    {
        if (payment.Purpose == PaymentPurpose.LandlordSubscription)
        {
            var sp = await _db.SubscriptionPurchases.FirstOrDefaultAsync(x => x.PaymentReference == payment.PaymentReference, ct);
            if (sp is not null && sp.Status != PaymentStatus.Verified)
                sp.Status = nextStatus;
        }
        else if (payment.Purpose == PaymentPurpose.TenantAiCredits)
        {
            var cp = await _db.TenantAiCreditPurchases.FirstOrDefaultAsync(x => x.PaymentReference == payment.PaymentReference, ct);
            if (cp is not null && cp.PaymentStatus != PaymentStatus.Verified)
                cp.PaymentStatus = nextStatus;
        }
    }

    /// <summary>
    /// Non-throwing status &amp; verification endpoint used by Web callback &amp; Mobile recovery flows
    /// to distinguish Succeeded, Failed, Cancelled, Pending, and Unavailable states cleanly.
    /// </summary>
    [Authorize]
    [HttpGet("payments/status/{reference}")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAndVerifyPaymentStatus(
        string reference,
        [FromQuery] Guid? subscriptionPlanId = null,
        [FromQuery] bool clientCancelled = false,
        CancellationToken ct = default)
    {
        var uid = _currentUser.UserId!.Value;
        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.PaymentReference == reference, ct)
                      ?? throw new KeyNotFoundException("Payment reference not found.");

        await EnsureCallerAuthorisedForPaymentAsync(payment, uid, ct);

        var (state, updatedPayment, receipt, entitlement, msg) = await VerifyAndFulfilCoreAsync(
            payment, uid, subscriptionPlanId, clientCancelled, ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            VerificationState = state, // Succeeded | Failed | Cancelled | Pending | Unavailable
            Transaction = MapPaymentTransactionDto(updatedPayment),
            Payment = updatedPayment,
            Receipt = receipt,
            Entitlement = entitlement
        }, msg));
    }

    /// <summary>
    /// Server-side transaction verification endpoint (SRS FR-PAY-007).
    /// </summary>
    [Authorize]
    [HttpPost("payments/verify/{reference}")]
    public async Task<ActionResult<ApiEnvelope<object>>> VerifyPaymentServerSide(
        string reference,
        [FromQuery] Guid? subscriptionPlanId,
        CancellationToken ct = default,
        [FromQuery] bool clientCancelled = false)
    {
        var uid = _currentUser.UserId!.Value;
        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.PaymentReference == reference, ct)
                      ?? throw new KeyNotFoundException("Payment reference not found.");

        await EnsureCallerAuthorisedForPaymentAsync(payment, uid, ct);

        var (state, updatedPayment, receipt, entitlement, msg) = await VerifyAndFulfilCoreAsync(
            payment, uid, subscriptionPlanId, clientCancelled, ct);

        if (state != "Succeeded")
        {
            throw new InvalidOperationException(msg);
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            VerificationState = state,
            Transaction = MapPaymentTransactionDto(updatedPayment),
            Payment = updatedPayment,
            Receipt = receipt,
            Entitlement = entitlement
        }, "Payment verified server-side and entitlement/receipt processed."));
    }

    /// <summary>
    /// Idempotent Signature-Verified + Server-Side-Verified Payment Gateway Webhook Endpoint (Paystack &amp; Flutterwave).
    /// </summary>
    [AllowAnonymous]
    [HttpPost("payments/webhooks/{provider}")]
    public async Task<IActionResult> ReceiveGatewayWebhook(string provider, CancellationToken ct)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        string rawBody = await reader.ReadToEndAsync(ct);

        string normProvider;
        try
        {
            normProvider = PaymentEnvironmentResolver.NormalizeProviderName(provider);
        }
        catch
        {
            return BadRequest(new { message = "Unsupported payment provider." });
        }

        string? sigHeader = normProvider == "Paystack"
            ? Request.Headers["x-paystack-signature"].FirstOrDefault()
            : Request.Headers["verif-hash"].FirstOrDefault();

        bool sigValid = await _gateway.VerifyWebhookSignatureAsync(normProvider, rawBody, sigHeader, null, ct);
        if (!sigValid)
        {
            _audit.LogSecurityEvent("WebhookSignatureFailed", "Critical", $"Forged or invalid {normProvider} webhook signature rejected.");
            await _db.SaveChangesAsync(ct);
            return Unauthorized(new { message = "Invalid webhook signature" });
        }

        using var doc = JsonDocument.Parse(rawBody);
        var root = doc.RootElement;
        string fallbackEventHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(rawBody))).ToLowerInvariant()[..32];
        string eventName = root.TryGetProperty("event", out var evEl) ? (evEl.GetString() ?? "") : "";

        if (!root.TryGetProperty("data", out var dataEl) || dataEl.ValueKind != JsonValueKind.Object)
        {
            return BadRequest(new { message = "Malformed webhook payload: missing data object." });
        }

        string? reference = dataEl.TryGetProperty("reference", out var refEl)
            ? refEl.GetString()
            : (dataEl.TryGetProperty("tx_ref", out var flwRefEl) ? flwRefEl.GetString() : null);

        if (string.IsNullOrWhiteSpace(reference) || !dataEl.TryGetProperty("amount", out var amtEl) || !amtEl.TryGetDecimal(out decimal rawAmount))
        {
            return BadRequest(new { message = "Malformed webhook payload: missing reference or amount." });
        }

        string eventId = root.TryGetProperty("id", out var idEl) && !string.IsNullOrWhiteSpace(idEl.ToString())
            ? $"{normProvider.ToLowerInvariant()}-{idEl}"
            : (dataEl.TryGetProperty("id", out var dataIdEl) && !string.IsNullOrWhiteSpace(dataIdEl.ToString())
                ? $"{normProvider.ToLowerInvariant()}-{eventName}-{dataIdEl}"
                : $"{normProvider.ToLowerInvariant()}-{fallbackEventHash}");

        decimal amountNgn = normProvider == "Paystack"
            ? decimal.Round(rawAmount / 100m, 2) // Paystack reports kobo
            : decimal.Round(rawAmount, 2);       // Flutterwave reports major currency units

        string reportedCurrency = dataEl.TryGetProperty("currency", out var curEl) && !string.IsNullOrWhiteSpace(curEl.GetString())
            ? curEl.GetString()!.Trim().ToUpperInvariant()
            : "NGN";

        string txStatus = dataEl.TryGetProperty("status", out var stEl)
            ? (stEl.GetString() ?? "").Trim().ToLowerInvariant()
            : "";

        // Idempotency check via PaymentReconciliations
        if (await _db.PaymentReconciliations.AnyAsync(r => r.EventId == eventId, ct))
            return Ok(new { status = "already_processed_idempotent" });

        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.PaymentReference == reference, ct);
        bool amountMatched = payment is not null && decimal.Round(payment.Amount, 2) == decimal.Round(amountNgn, 2);
        bool currencyMatched = payment is not null && string.Equals(payment.Currency, reportedCurrency, StringComparison.OrdinalIgnoreCase);
        bool matched = amountMatched && currencyMatched;

        _db.PaymentReconciliations.Add(new PaymentReconciliation
        {
            Provider = normProvider,
            PaymentReference = reference,
            EventId = eventId,
            ActualProviderMode = payment?.ActualProviderMode ?? "TEST",
            ExpectedAmount = payment?.Amount ?? 0m,
            ProviderReportedAmount = amountNgn,
            Currency = reportedCurrency,
            SignatureValid = true,
            IsMatched = matched,
            DiscrepancyNote = payment is null
                ? "Unknown reference"
                : (!amountMatched ? "Amount mismatch" : (!currencyMatched ? "Currency mismatch" : "Matched"))
        });

        if (payment is not null && !matched)
        {
            payment.Status = PaymentStatus.Failed;
            payment.FulfilmentStatus = "Failed";
            payment.FailureReason = !amountMatched
                ? $"Webhook amount mismatch: expected ₦{payment.Amount:N2}, reported ₦{amountNgn:N2}."
                : $"Webhook currency mismatch: expected {payment.Currency}, reported {reportedCurrency}.";
            await UpdateLinkedPurchaseStatusAsync(payment, PaymentStatus.Failed, ct);

            _audit.LogSecurityEvent(
                !amountMatched ? "WebhookAmountMismatch" : "WebhookCurrencyMismatch",
                "Critical",
                $"Webhook mismatch for {reference}: expected {payment.Currency} {payment.Amount:N2}, gateway reported {reportedCurrency} {amountNgn:N2}.",
                payment.PayerUserId);
            await _db.SaveChangesAsync(ct);
            return BadRequest(new { status = !amountMatched ? "amount_mismatch_rejected" : "currency_mismatch_rejected" });
        }

        if (payment is not null && matched)
        {
            bool isFailedWebhook = eventName.Contains("failed", StringComparison.OrdinalIgnoreCase) ||
                                   txStatus is "failed" or "cancelled" or "abandoned";
            if (isFailedWebhook)
            {
                if (payment.Status != PaymentStatus.Verified)
                {
                    payment.Status = txStatus == "cancelled" ? PaymentStatus.Cancelled : PaymentStatus.Failed;
                    payment.FulfilmentStatus = "Failed";
                    payment.FailureReason = $"Webhook reported status '{txStatus}'.";
                    await UpdateLinkedPurchaseStatusAsync(payment, payment.Status, ct);
                }
                await _db.SaveChangesAsync(ct);
                return Ok(new { status = "recorded_failed_payment" });
            }

            // Section 10 Step 6: Verify the transaction directly against the provider's server-side verification API before fulfilling!
            await VerifyAndFulfilCoreAsync(payment, payment.PayerUserId, null, clientCancelled: false, ct);
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new { status = "processed" });
    }
}
