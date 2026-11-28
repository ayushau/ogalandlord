using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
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
            }).ToListAsync(ct);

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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var list = await (
            from o in _db.RentObligations.AsNoTracking()
            join t in _db.Tenants.AsNoTracking() on o.TenantId equals t.Id
            join p in _db.Properties.AsNoTracking() on o.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on o.UnitId equals u.Id
            where o.OrganisationId == orgId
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
            }).ToListAsync(ct);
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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var list = await _db.Payments.AsNoTracking()
            .Where(p => p.OrganisationId == orgId)
            .OrderByDescending(p => p.PaidAtUtc)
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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var reversal = await _finance.ReverseRentalPaymentAsync(orgId, id, _currentUser.UserId!.Value, req.Reason, ct);
        return Ok(new ApiEnvelope<object>(true, reversal, "Payment reversed via auditable adjustment ledger."));
    }

    [Authorize]
    [HttpGet("receipts")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetReceipts(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var list = await _db.Receipts.AsNoTracking()
            .Where(r => r.OrganisationId == orgId)
            .OrderByDescending(r => r.PaymentDateUtc)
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

        bool isTenant = await _db.Tenants.AnyAsync(t => t.Id == r.TenantId && t.UserId == uid, ct);
        bool isStaff = await _db.UserOrganisationMemberships.AnyAsync(m => m.OrganisationId == r.OrganisationId && m.UserId == uid && m.IsActive, ct);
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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var list = await _db.Expenses.AsNoTracking()
            .Where(e => e.OrganisationId == orgId)
            .OrderByDescending(e => e.IncurredDateUtc)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpPost("expenses")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateExpense([FromBody] RecordExpenseRequest req, CancellationToken ct)
    {
        if (req.Amount <= 0)
            throw new InvalidOperationException("Expense amount must be strictly greater than zero.");

        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var list = await _db.Deposits.AsNoTracking().Where(d => d.OrganisationId == orgId).ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpGet("reports/financial")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetFinancialStatement(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var entries = await _db.FinancialTransactions.AsNoTracking()
            .Where(t => t.OrganisationId == orgId)
            .OrderByDescending(t => t.CreatedAtUtc)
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
    /// Initiates gateway checkout separating RentalPayment, LandlordSubscription, and HouseHuntingFee (SRS FR-FIN-017 & §4.9).
    /// Client-side completion NEVER activates entitlements without server-side verification!
    /// </summary>
    [Authorize]
    [HttpPost("payments/checkout")]
    public async Task<ActionResult<ApiEnvelope<object>>> InitiateCheckout([FromBody] InitiateGatewayCheckoutRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var user = await _db.Users.AsNoTracking().FirstAsync(u => u.Id == uid, ct);

        decimal amount = decimal.Round(req.Amount, 2);
        Guid? orgId = req.OrganisationId;
        Guid? propId = null;
        Guid? unitId = null;
        Guid? tenantId = null;

        if (req.Purpose != PaymentPurpose.LandlordSubscription &&
            req.Purpose != PaymentPurpose.TenantAiCredits &&
            req.Purpose != PaymentPurpose.HouseHuntingFee)
        {
            throw new InvalidOperationException(
                "OgaLandLord cannot be used to pay rent, service charge, caution deposit, or utility charges. Only Landlord subscriptions and Tenant AI credit purchases are permitted on the portal.");
        }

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

            amount = decimal.Round(creditsQty * pricePerCredit, 2);
            purchasedCreditsQty = creditsQty;
            unitCreditPriceNgn = pricePerCredit;
            orgId = null;
        }
        else if (req.Purpose == PaymentPurpose.HouseHuntingFee)
        {
            var feeCfg = await _houseHunting.GetActiveUniformFeeConfigAsync(ct);
            // Enforce uniform fixed-fee irrespective of client-passed value!
            amount = feeCfg.IsPromotionalActive && feeCfg.PromotionalFeeAmount.HasValue
                ? feeCfg.PromotionalFeeAmount.Value
                : feeCfg.UniformFeeAmount;
            orgId = null;
        }
        else if (req.Purpose == PaymentPurpose.LandlordSubscription)
        {
            if (!req.SubscriptionPlanId.HasValue)
                throw new InvalidOperationException("A valid Landlord subscription package must be selected before checkout.");

            orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, req.OrganisationId, ct);
            targetSubPlan = await _db.SubscriptionPlans.AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == req.SubscriptionPlanId.Value && p.IsActive && p.Audience == "Landlord", ct)
                ?? throw new KeyNotFoundException("Subscription plan not found or inactive.");

            if (targetSubPlan.IsFreemium || targetSubPlan.AnnualPrice <= 0m)
                throw new InvalidOperationException("Freemium landlord packages do not require payment checkout. Use the activate-freemium action instead.");

            amount = decimal.Round(targetSubPlan.AnnualPrice, 2);
        }

        string reference = $"OGL-{req.Purpose.ToString()[..3].ToUpperInvariant()}-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}";

        var payment = new Payment
        {
            OrganisationId = orgId,
            PayerUserId = uid,
            TenancyId = req.TenancyId,
            PropertyId = propId,
            UnitId = unitId,
            TenantId = tenantId,
            Purpose = req.Purpose,
            SourceType = PaymentSourceType.GatewayVerified,
            Status = PaymentStatus.Initiated,
            Provider = req.Provider,
            PaymentMethod = $"{req.Provider} Checkout",
            PaymentReference = reference,
            Amount = amount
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
                Status = PaymentStatus.Initiated
            });
        }

        await _db.SaveChangesAsync(ct);

        var session = await _gateway.InitiateCheckoutAsync(
            req.Provider,
            user.Email,
            amount,
            reference,
            req.Purpose,
            ct,
            targetSubPlan?.Id ?? req.SubscriptionPlanId);
        return Ok(new ApiEnvelope<object>(true, new { PaymentId = payment.Id, Session = session }));
    }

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

        var sub = new OrganisationSubscription
        {
            OrganisationId = orgId,
            SubscriptionPlanId = plan.Id,
            BillingCycle = "Annual",
            Status = "Active",
            StartsAtUtc = DateTime.UtcNow,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(plan.ValidityDays > 0 ? plan.ValidityDays : 365)
        };
        _db.OrganisationSubscriptions.Add(sub);

        if (existingPurchase is not null)
        {
            existingPurchase.Status = PaymentStatus.Verified;
            existingPurchase.PaymentId ??= confirmedPayment.Id;
        }
        else
        {
            _db.SubscriptionPurchases.Add(new SubscriptionPurchase
            {
                OrganisationId = orgId,
                SubscriptionPlanId = plan.Id,
                PaymentId = confirmedPayment.Id,
                Amount = confirmedPayment.Amount,
                PaymentReference = confirmedPayment.PaymentReference,
                Status = PaymentStatus.Verified
            });
        }

        await _db.SaveChangesAsync(ct);
        return sub;
    }

    /// <summary>
    /// Server-side transaction verification endpoint (SRS FR-PAY-007).
    /// </summary>
    [Authorize]
    [HttpPost("payments/verify/{reference}")]
    public async Task<ActionResult<ApiEnvelope<object>>> VerifyPaymentServerSide(string reference, [FromQuery] Guid? subscriptionPlanId, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.PaymentReference == reference, ct)
                      ?? throw new KeyNotFoundException("Payment reference not found.");

        bool isAuthorisedCaller = payment.PayerUserId == uid ||
                                  _currentUser.IsPlatformAdmin ||
                                  (payment.OrganisationId.HasValue &&
                                   await _db.UserOrganisationMemberships.AsNoTracking()
                                       .AnyAsync(m => m.OrganisationId == payment.OrganisationId.Value && m.UserId == uid && m.IsActive, ct));
        if (!isAuthorisedCaller)
            throw new UnauthorizedAccessException("Not authorised to verify this payment transaction.");

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;

        var (verified, gatewayAmount, currency, txId) = await _gateway.VerifyTransactionServerSideAsync(payment.Provider, reference, ct);
        if (!verified)
            throw new InvalidOperationException("Gateway could not verify transaction.");

        decimal amountToConfirm = isLiveMode ? gatewayAmount : (gatewayAmount > 0m ? gatewayAmount : payment.Amount);
        var (confirmedPayment, receipt) = await _finance.ConfirmGatewayVerifiedPaymentIdempotentAsync(
            reference, amountToConfirm, currency, txId, uid, ct);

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
        }
        else if (confirmedPayment.Purpose == PaymentPurpose.LandlordSubscription)
        {
            activatedEntitlement = await ActivateVerifiedLandlordSubscriptionIdempotentAsync(
                confirmedPayment, subscriptionPlanId, ct);
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            Payment = confirmedPayment,
            Receipt = receipt,
            Entitlement = activatedEntitlement
        }, "Payment verified server-side and entitlement/receipt processed."));
    }

    /// <summary>
    /// Idempotent HMAC-verified Payment Gateway Webhook Endpoint (SRS FR-PAY-003 through FR-PAY-008).
    /// </summary>
    [AllowAnonymous]
    [HttpPost("payments/webhooks/{provider}")]
    public async Task<IActionResult> ReceiveGatewayWebhook(string provider, CancellationToken ct)
    {
        using var reader = new StreamReader(Request.Body, Encoding.UTF8);
        string rawBody = await reader.ReadToEndAsync(ct);

        string? sigHeader = Request.Headers["x-paystack-signature"].FirstOrDefault()
                            ?? Request.Headers["verif-hash"].FirstOrDefault();

        bool sigValid = _gateway.VerifyWebhookSignature(provider, rawBody, sigHeader);
        if (!sigValid)
        {
            _audit.LogSecurityEvent("WebhookSignatureFailed", "Critical", $"Forged or invalid {provider} webhook signature rejected.");
            await _db.SaveChangesAsync(ct);
            return Unauthorized(new { message = "Invalid webhook signature" });
        }

        using var doc = JsonDocument.Parse(rawBody);
        var root = doc.RootElement;
        string fallbackEventHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(rawBody))).ToLowerInvariant()[..32];
        string eventId = root.TryGetProperty("id", out var idEl) && !string.IsNullOrWhiteSpace(idEl.ToString())
            ? idEl.ToString()
            : $"{provider.ToLowerInvariant()}-{fallbackEventHash}";

        if (!root.TryGetProperty("data", out var dataEl) ||
            !dataEl.TryGetProperty("reference", out var refEl) ||
            !dataEl.TryGetProperty("amount", out var amtEl))
        {
            return BadRequest(new { message = "Malformed webhook payload." });
        }

        string reference = refEl.GetString() ?? string.Empty;
        decimal amountNgn = amtEl.GetDecimal();
        if (string.Equals(provider, "Paystack", StringComparison.OrdinalIgnoreCase))
            amountNgn = decimal.Round(amountNgn / 100m, 2); // Paystack reports kobo

        // Idempotency check via PaymentReconciliations
        if (await _db.PaymentReconciliations.AnyAsync(r => r.EventId == eventId, ct))
            return Ok(new { status = "already_processed_idempotent" });

        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.PaymentReference == reference, ct);
        bool amountMatched = payment is not null && decimal.Round(payment.Amount, 2) == decimal.Round(amountNgn, 2);

        _db.PaymentReconciliations.Add(new PaymentReconciliation
        {
            Provider = provider,
            PaymentReference = reference,
            EventId = eventId,
            ExpectedAmount = payment?.Amount ?? 0m,
            ProviderReportedAmount = amountNgn,
            SignatureValid = true,
            IsMatched = amountMatched,
            DiscrepancyNote = payment is null ? "Unknown reference" : (amountMatched ? "Matched" : "Amount mismatch")
        });

        if (payment is not null && !amountMatched)
        {
            _audit.LogSecurityEvent(
                "WebhookAmountMismatch",
                "Critical",
                $"Webhook amount mismatch for {reference}: expected ₦{payment.Amount:N2}, gateway reported ₦{amountNgn:N2}.",
                payment.PayerUserId);
            await _db.SaveChangesAsync(ct);
            return BadRequest(new { status = "amount_mismatch_rejected" });
        }

        if (payment is not null && amountMatched)
        {
            var (confirmedPayment, _) = await _finance.ConfirmGatewayVerifiedPaymentIdempotentAsync(
                reference, amountNgn, "NGN", eventId, payment.PayerUserId, ct);
            if (confirmedPayment.Purpose == PaymentPurpose.TenantAiCredits)
                await _houseHunting.ActivateVerifiedTenantCreditPurchaseAsync(confirmedPayment.PayerUserId, confirmedPayment, ct);
            else if (confirmedPayment.Purpose == PaymentPurpose.HouseHuntingFee)
                await _houseHunting.ActivateVerifiedPurchaseEntitlementAsync(confirmedPayment.PayerUserId, confirmedPayment, null, ct);
            else if (confirmedPayment.Purpose == PaymentPurpose.LandlordSubscription)
                await ActivateVerifiedLandlordSubscriptionIdempotentAsync(confirmedPayment, null, ct);
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new { status = "processed" });
    }
}
