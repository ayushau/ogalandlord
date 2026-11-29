using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.Tenancies;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Communications;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.Notifications;

namespace OgaLandLord.Api.Controllers;

public record MarkTenancyBillsPaidByTenantRequest(
    List<Guid> BillIds,
    Guid? ReceiptStoredFileId,
    string? ReceiptObjectKey,
    string? ReceiptFileName,
    string? ReceiptContentType,
    string? PaymentNote);

public record ConfirmOrInitiateTenancyBillsPaidRequest(
    List<Guid> BillIds,
    string? ConfirmationNote = null);

public record DisputeTenancyBillsRequest(
    List<Guid> BillIds,
    string Comment);

public record CreateTenancyServiceBillRequest(
    Guid TenancyId,
    string Title,
    string Category,
    decimal Amount,
    string BillingCycle,
    DateTime DueDateUtc,
    string? PeriodLabel = null);

[ApiController]
[Route("api/v1")]
[Authorize]
public class TenancyBillsAndReceivablesController : ControllerBase
{
    private const int UpcomingWindowDays = 10;

    private static readonly HashSet<string> AllowedReceiptExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".jpg", ".jpeg", ".png", ".webp"
    };

    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;
    private readonly IFileStorageService _storage;
    private readonly INotificationService _notifications;
    private readonly IRealtimeMessenger _realtime;
    private readonly IAuditService _audit;

    public TenancyBillsAndReceivablesController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        IFileStorageService storage,
        INotificationService notifications,
        IRealtimeMessenger realtime,
        IAuditService audit)
    {
        _db = db;
        _currentUser = currentUser;
        _storage = storage;
        _notifications = notifications;
        _realtime = realtime;
        _audit = audit;
    }

    /// <summary>
    /// Ensures every running tenancy in the given list has materialised current service-charge / utility bills
    /// from its apartment's active UnitBills and/or contracted service charge.
    /// </summary>
    private async Task EnsureBillsProvisionedForRunningTenanciesAsync(
        IReadOnlyList<Domain.Modules.Tenancies.Tenancy> runningTenancies,
        DateTime nowUtc,
        CancellationToken ct)
    {
        if (runningTenancies.Count == 0)
            return;

        var tenancyIds = runningTenancies.Select(t => t.Id).Distinct().ToList();
        var unitIds = runningTenancies.Select(t => t.UnitId).Distinct().ToList();

        var existingBills = await _db.TenancyBills.AsNoTracking()
            .Where(b => tenancyIds.Contains(b.TenancyId))
            .ToListAsync(ct);

        var activeUnitBills = await _db.UnitBills.AsNoTracking()
            .Where(ub => unitIds.Contains(ub.UnitId) && ub.IsActive)
            .ToListAsync(ct);

        var unitsById = await _db.Units.AsNoTracking()
            .Where(u => unitIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, ct);

        bool addedAny = false;
        string currentMonthPeriod = nowUtc.ToString("MMM yyyy");

        foreach (var tenancy in runningTenancies)
        {
            var tenancyBills = existingBills.Where(b => b.TenancyId == tenancy.Id).ToList();
            var unitBills = activeUnitBills.Where(ub => ub.UnitId == tenancy.UnitId).ToList();

            int offsetIndex = 0;
            foreach (var ub in unitBills)
            {
                bool hasOpenOrCurrent = tenancyBills.Any(b =>
                    b.UnitBillId == ub.Id &&
                    (b.Status != "Paid" || b.DueDateUtc >= nowUtc.AddDays(-15)));

                if (!hasOpenOrCurrent && ub.Amount > 0m)
                {
                    // Stagger initial due dates inside the 10-day upcoming window so tenants & landlords see clear upcoming schedules
                    int dueOffsetDays = offsetIndex == 0 ? 4 : offsetIndex == 1 ? 8 : 6;
                    offsetIndex++;

                    _db.TenancyBills.Add(new TenancyBill
                    {
                        OrganisationId = tenancy.OrganisationId,
                        TenancyId = tenancy.Id,
                        PropertyId = tenancy.PropertyId,
                        UnitId = tenancy.UnitId,
                        TenantId = tenancy.TenantId,
                        UnitBillId = ub.Id,
                        Title = string.IsNullOrWhiteSpace(ub.BillName) ? $"{ub.Category} Service Charge" : ub.BillName,
                        Category = string.IsNullOrWhiteSpace(ub.Category) ? "ServiceCharge" : ub.Category,
                        BillingCycle = ub.Cycle.ToString(),
                        PeriodLabel = currentMonthPeriod,
                        Amount = ub.Amount,
                        Currency = "NGN",
                        DueDateUtc = nowUtc.Date.AddDays(dueOffsetDays).AddHours(12),
                        Status = "Unpaid"
                    });
                    addedAny = true;
                }
            }

            // If apartment had no separate UnitBills yet, provision from contracted ServiceChargeAmount if > 0
            if (unitBills.Count == 0 && tenancyBills.Count == 0)
            {
                decimal svcAmount = tenancy.ServiceChargeAmount > 0m
                    ? tenancy.ServiceChargeAmount
                    : (unitsById.TryGetValue(tenancy.UnitId, out var uObj) ? uObj.AnnualServiceCharge : 0m);

                if (svcAmount > 0m)
                {
                    _db.TenancyBills.Add(new TenancyBill
                    {
                        OrganisationId = tenancy.OrganisationId,
                        TenancyId = tenancy.Id,
                        PropertyId = tenancy.PropertyId,
                        UnitId = tenancy.UnitId,
                        TenantId = tenancy.TenantId,
                        Title = "Estate & Building Service Charge",
                        Category = "ServiceCharge",
                        BillingCycle = "Annual",
                        PeriodLabel = $"{nowUtc.Year}/{nowUtc.Year + 1}",
                        Amount = svcAmount,
                        Currency = "NGN",
                        DueDateUtc = nowUtc.Date.AddDays(6).AddHours(12),
                        Status = "Unpaid"
                    });
                    addedAny = true;
                }
            }
        }

        if (addedAny)
        {
            await _db.SaveChangesAsync(ct);
        }
    }

    private static DateTime AdvanceCycleDueDate(DateTime currentDueUtc, string? cycle) =>
        (cycle ?? string.Empty).Trim().ToLowerInvariant() switch
        {
            "monthly" => currentDueUtc.AddMonths(1),
            "quarterly" => currentDueUtc.AddMonths(3),
            "biannual" => currentDueUtc.AddMonths(6),
            "annual" => currentDueUtc.AddYears(1),
            _ => currentDueUtc
        };

    private async Task<object> MapBillDtoAsync(
        TenancyBill b,
        string propertyName,
        string unitNumber,
        string tenantName,
        string landlordName,
        DateTime nowUtc,
        CancellationToken ct)
    {
        int daysUntilDue = (int)Math.Ceiling((b.DueDateUtc.Date - nowUtc.Date).TotalDays);
        bool isOverdue = (b.Status == "Unpaid" || b.Status == "Disputed") && b.DueDateUtc < nowUtc;
        bool isWithin10Days = b.DueDateUtc <= nowUtc.AddDays(UpcomingWindowDays);
        bool isBlinking = (b.Status == "Unpaid" || b.Status == "Disputed") && isWithin10Days;

        string? signedReceiptUrl = null;
        if (!string.IsNullOrWhiteSpace(b.ReceiptObjectKey))
        {
            try
            {
                signedReceiptUrl = await _storage.SignObjectReadUrlAsync(b.ReceiptObjectKey, 120, ct);
            }
            catch
            {
                signedReceiptUrl = null;
            }
        }

        return new
        {
            b.Id,
            b.OrganisationId,
            b.TenancyId,
            b.PropertyId,
            PropertyName = propertyName,
            b.UnitId,
            UnitNumber = unitNumber,
            b.TenantId,
            TenantName = tenantName,
            LandlordName = landlordName,
            b.Title,
            b.Category,
            b.BillingCycle,
            b.PeriodLabel,
            b.Amount,
            b.Currency,
            b.DueDateUtc,
            DaysUntilDue = daysUntilDue,
            DaysOverdue = isOverdue ? Math.Max(1, (int)Math.Ceiling((nowUtc.Date - b.DueDateUtc.Date).TotalDays)) : 0,
            IsOverdue = isOverdue,
            IsWithin10Days = isWithin10Days,
            IsBlinking = isBlinking,
            b.Status,
            b.SubmissionBatchId,
            b.ReceiptStoredFileId,
            b.ReceiptFileName,
            b.ReceiptContentType,
            ReceiptUrl = signedReceiptUrl,
            b.TenantPaymentNote,
            b.MarkedPaidByTenantAtUtc,
            b.ConfirmedAtUtc,
            b.ConfirmationNote,
            b.PaidInitiatedByLandlord,
            b.DisputeComment,
            b.DisputedAtUtc
        };
    }

    // =========================================================================
    // 1. TENANT PORTAL: UPCOMING BILLS (ONLY FOR RUNNING TENANCIES)
    // =========================================================================

    [HttpGet("tenant-portal/upcoming-bills")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenantUpcomingBills(
        [FromQuery] Guid? tenancyId = null,
        CancellationToken ct = default)
    {
        var uid = _currentUser.UserId!.Value;
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var myTenantRows = await _db.Tenants.AsNoTracking()
            .Where(t => t.UserId == uid && t.PortalConsentAccepted && t.IsEnabled)
            .ToListAsync(ct);

        if (myTenantRows.Count == 0)
        {
            return Ok(new ApiEnvelope<object>(true, new
            {
                HasRunningTenancy = false,
                UpcomingWindowDays,
                ShouldBlink = false,
                ActionRequiredCount = 0,
                ActionRequiredTotalAmount = 0m,
                UpcomingBills = Array.Empty<object>(),
                PaidHistory = Array.Empty<object>()
            }));
        }

        var tenantIds = myTenantRows.Select(t => t.Id).ToList();
        var runningTenancies = await _db.Tenancies.AsNoTracking()
            .Where(tn => tenantIds.Contains(tn.TenantId) &&
                         activeStatuses.Contains(tn.Status) &&
                         tn.EndDateUtc >= now)
            .OrderByDescending(tn => tn.CreatedAtUtc)
            .ToListAsync(ct);

        if (tenancyId.HasValue)
        {
            runningTenancies = runningTenancies.Where(tn => tn.Id == tenancyId.Value).ToList();
        }

        if (runningTenancies.Count == 0)
        {
            return Ok(new ApiEnvelope<object>(true, new
            {
                HasRunningTenancy = false,
                UpcomingWindowDays,
                ShouldBlink = false,
                ActionRequiredCount = 0,
                ActionRequiredTotalAmount = 0m,
                UpcomingBills = Array.Empty<object>(),
                PaidHistory = Array.Empty<object>()
            }));
        }

        await EnsureBillsProvisionedForRunningTenanciesAsync(runningTenancies, now, ct);

        var rTenancyIds = runningTenancies.Select(t => t.Id).ToList();
        var propNames = await _db.Properties.AsNoTracking()
            .Where(p => runningTenancies.Select(x => x.PropertyId).Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => p.Name, ct);
        var unitNums = await _db.Units.AsNoTracking()
            .Where(u => runningTenancies.Select(x => x.UnitId).Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.UnitNumber, ct);
        var orgNames = await _db.Organisations.AsNoTracking()
            .Where(o => runningTenancies.Select(x => x.OrganisationId).Contains(o.Id))
            .ToDictionaryAsync(o => o.Id, o => o.Name, ct);
        var tenantNames = myTenantRows.ToDictionary(t => t.Id, t => t.FullName);

        var allBills = await _db.TenancyBills.AsNoTracking()
            .Where(b => rTenancyIds.Contains(b.TenancyId))
            .OrderBy(b => b.DueDateUtc)
            .ToListAsync(ct);

        var cutoff10d = now.AddDays(UpcomingWindowDays);

        var activeWindowEntities = allBills
            .Where(b =>
                (b.Status != "Paid" && b.DueDateUtc <= cutoff10d) ||
                b.Status == "PendingConfirmation" ||
                b.Status == "Disputed")
            .OrderBy(b => b.Status == "Disputed" ? 0 : b.Status == "Unpaid" ? 1 : 2)
            .ThenBy(b => b.DueDateUtc)
            .ToList();

        var paidEntities = allBills
            .Where(b => b.Status == "Paid")
            .OrderByDescending(b => b.ConfirmedAtUtc ?? b.DueDateUtc)
            .Take(25)
            .ToList();

        var upcomingDtos = new List<object>(activeWindowEntities.Count);
        foreach (var b in activeWindowEntities)
        {
            upcomingDtos.Add(await MapBillDtoAsync(
                b,
                propNames.GetValueOrDefault(b.PropertyId, "Property"),
                unitNums.GetValueOrDefault(b.UnitId, "Apartment"),
                tenantNames.GetValueOrDefault(b.TenantId, "Tenant"),
                orgNames.GetValueOrDefault(b.OrganisationId, "Landlord"),
                now,
                ct));
        }

        var paidDtos = new List<object>(paidEntities.Count);
        foreach (var b in paidEntities)
        {
            paidDtos.Add(await MapBillDtoAsync(
                b,
                propNames.GetValueOrDefault(b.PropertyId, "Property"),
                unitNums.GetValueOrDefault(b.UnitId, "Apartment"),
                tenantNames.GetValueOrDefault(b.TenantId, "Tenant"),
                orgNames.GetValueOrDefault(b.OrganisationId, "Landlord"),
                now,
                ct));
        }

        var blinkingEntities = activeWindowEntities
            .Where(b => (b.Status == "Unpaid" || b.Status == "Disputed") && b.DueDateUtc <= cutoff10d)
            .ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            HasRunningTenancy = true,
            UpcomingWindowDays,
            ShouldBlink = blinkingEntities.Count > 0,
            ActionRequiredCount = blinkingEntities.Count,
            ActionRequiredTotalAmount = blinkingEntities.Sum(x => x.Amount),
            PendingConfirmationCount = activeWindowEntities.Count(x => x.Status == "PendingConfirmation"),
            UpcomingBills = upcomingDtos,
            PaidHistory = paidDtos
        }));
    }

    [HttpPost("tenant-portal/upcoming-bills/upload-receipt")]
    [RequestSizeLimit(16_777_216)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadTenantBillReceipt(
        IFormFile file,
        [FromQuery] Guid? tenancyId = null,
        CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            throw new InvalidOperationException("Please attach your payment receipt (PDF or image).");

        if (file.Length > 15 * 1024 * 1024)
            throw new InvalidOperationException("Receipt file size must be 15 MB or smaller.");

        string ext = Path.GetExtension(file.FileName ?? string.Empty);
        if (string.IsNullOrWhiteSpace(ext) || !AllowedReceiptExtensions.Contains(ext))
            throw new InvalidOperationException("Only PDF documents and image files (JPG, PNG, WebP) are accepted as payment receipts.");

        var uid = _currentUser.UserId!.Value;
        bool hasActive = tenancyId.HasValue
            ? await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, tenancyId.Value, uid, ct)
            : await TenancyDomainService.UserHasActiveActivatedTenancyAsync(_db, uid, ct);

        if (!hasActive)
            throw new UnauthorizedAccessException("Upcoming bill receipt upload is only available for running tenancies.");

        string resolvedMime = ext.Equals(".pdf", StringComparison.OrdinalIgnoreCase)
            ? "application/pdf"
            : (!string.IsNullOrWhiteSpace(file.ContentType) && file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase)
                ? file.ContentType
                : "image/jpeg");

        await using var stream = file.OpenReadStream();
        var stored = await _storage.UploadDirectAsync(
            uid,
            null,
            file.FileName ?? $"bill-receipt{ext}",
            resolvedMime,
            stream,
            isPublic: false,
            scope: "personal",
            category: "bill-receipts",
            ct);

        string previewUrl = await _storage.SignObjectReadUrlAsync(stored.ObjectKey, 120, ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            StorageFileId = stored.Id,
            stored.ObjectKey,
            FileName = stored.OriginalFileName,
            stored.ContentType,
            PreviewUrl = previewUrl
        }, "Payment receipt uploaded."));
    }

    [HttpPost("tenant-portal/upcoming-bills/mark-paid")]
    public async Task<ActionResult<ApiEnvelope<object>>> MarkUpcomingBillsPaidByTenant(
        [FromBody] MarkTenancyBillsPaidByTenantRequest req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        if (req.BillIds is null || req.BillIds.Count == 0)
            throw new InvalidOperationException("Please select at least one bill that you have paid.");

        if (string.IsNullOrWhiteSpace(req.ReceiptObjectKey))
            throw new InvalidOperationException("Please upload your payment receipt before marking selected bill(s) as paid.");

        // Anti-IDOR check on uploaded receipt object key
        var storedReceipt = await _db.StoredFiles.AsNoTracking()
            .FirstOrDefaultAsync(f => f.ObjectKey == req.ReceiptObjectKey.Trim() && f.UploadedByUserId == uid, ct)
            ?? throw new UnauthorizedAccessException("The uploaded receipt file could not be verified under your account.");

        var distinctIds = req.BillIds.Distinct().ToList();
        var bills = await _db.TenancyBills
            .Where(b => distinctIds.Contains(b.Id))
            .ToListAsync(ct);

        if (bills.Count != distinctIds.Count)
            throw new KeyNotFoundException("One or more selected bills could not be found.");

        foreach (var bill in bills)
        {
            bool authorised = await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, bill.TenancyId, uid, ct);
            if (!authorised)
                throw new UnauthorizedAccessException("You are not authorised to submit payment for one or more selected bills.");

            if (bill.Status == "Paid")
                throw new InvalidOperationException($"\"{bill.Title}\" is already confirmed as Paid.");
        }

        var now = DateTime.UtcNow;
        var batchId = Guid.NewGuid();
        foreach (var bill in bills)
        {
            bill.Status = "PendingConfirmation";
            bill.SubmissionBatchId = batchId;
            bill.ReceiptStoredFileId = storedReceipt.Id;
            bill.ReceiptObjectKey = storedReceipt.ObjectKey;
            bill.ReceiptFileName = !string.IsNullOrWhiteSpace(req.ReceiptFileName) ? req.ReceiptFileName.Trim() : storedReceipt.OriginalFileName;
            bill.ReceiptContentType = !string.IsNullOrWhiteSpace(req.ReceiptContentType) ? req.ReceiptContentType.Trim() : storedReceipt.ContentType;
            bill.TenantPaymentNote = req.PaymentNote?.Trim();
            bill.MarkedPaidByTenantAtUtc = now;
            bill.MarkedPaidByUserId = uid;
            bill.DisputeComment = null;
            bill.DisputedAtUtc = null;
        }

        var firstBill = bills[0];
        var tenant = await _db.Tenants.AsNoTracking().FirstAsync(t => t.Id == firstBill.TenantId, ct);
        var prop = await _db.Properties.AsNoTracking().FirstAsync(p => p.Id == firstBill.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstAsync(u => u.Id == firstBill.UnitId, ct);
        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == firstBill.OrganisationId, ct);

        decimal totalSubmitted = bills.Sum(b => b.Amount);
        string titlesJoined = string.Join(", ", bills.Select(b => b.Title));

        _audit.EnqueueAudit(
            "TenancyBill.TenantMarkedPaid",
            "TenancyBill",
            batchId.ToString(),
            org.Id,
            uid,
            new { Detail = $"{tenant.FullName} submitted receipt for {bills.Count} bill(s) ({titlesJoined}) totalling ₦{totalSubmitted:N0} on {unit.UnitNumber}" });

        await _db.SaveChangesAsync(ct);

        // Notify Landlord & Active Finance/Management Staff via BOTH In-App and Email
        var staffUserIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.OrganisationId == org.Id && m.IsActive &&
                        (m.Role == SystemRole.OrganisationOwner ||
                         m.Role == SystemRole.OrganisationAdministrator ||
                         m.Role == SystemRole.PropertyManager ||
                         m.Role == SystemRole.FinanceOfficer))
            .Select(m => m.UserId)
            .ToListAsync(ct);
        if (!staffUserIds.Contains(org.OwnerUserId))
            staffUserIds.Add(org.OwnerUserId);

        foreach (var staffUid in staffUserIds.Distinct())
        {
            await _notifications.NotifyUserAsync(
                staffUid,
                org.Id,
                eventType: "ServiceChargeRentBillSubmitted",
                title: $"Bill Payment Submitted — {tenant.FullName} ({unit.UnitNumber})",
                fullBody: $"{tenant.FullName} at {prop.Name} ({unit.UnitNumber}) marked {bills.Count} service bill(s) as paid ({titlesJoined} — ₦{totalSubmitted:N0}) and uploaded a payment receipt. Open Receivables to review and confirm or add a dispute comment.",
                safePushPreviewText: $"{tenant.FullName} uploaded a bill payment receipt for review.",
                actionRoute: "/landlord?tab=receivables",
                deduplicationKey: $"bill-sub:{batchId}:{staffUid}",
                ct: ct,
                sendEmail: true);
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            BatchId = batchId,
            UpdatedCount = bills.Count,
            TotalSubmittedAmount = totalSubmitted,
            Status = "PendingConfirmation"
        }, $"Marked {bills.Count} bill(s) as paid and notified your landlord to review and confirm your receipt."));
    }

    // =========================================================================
    // 2. LANDLORD PORTAL: RECEIVABLES MODULE (GROUPED PER TENANT)
    // =========================================================================

    [HttpGet("landlord/receivables")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetLandlordReceivables(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);
        var runningTenancies = await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.EndDateUtc >= now)
            .OrderBy(t => t.CreatedAtUtc)
            .ToListAsync(ct);

        await EnsureBillsProvisionedForRunningTenanciesAsync(runningTenancies, now, ct);

        var tenancyIds = runningTenancies.Select(t => t.Id).ToList();
        var tenantsById = await _db.Tenants.AsNoTracking()
            .Where(t => runningTenancies.Select(x => x.TenantId).Contains(t.Id))
            .ToDictionaryAsync(t => t.Id, ct);
        var propsById = await _db.Properties.AsNoTracking()
            .Where(p => runningTenancies.Select(x => x.PropertyId).Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, ct);
        var unitsById = await _db.Units.AsNoTracking()
            .Where(u => runningTenancies.Select(x => x.UnitId).Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, ct);

        var allBills = await _db.TenancyBills.AsNoTracking()
            .Where(b => b.OrganisationId == orgId && tenancyIds.Contains(b.TenancyId))
            .OrderBy(b => b.DueDateUtc)
            .ToListAsync(ct);

        var cutoff10d = now.AddDays(UpcomingWindowDays);

        var tenantGroups = new List<object>();
        decimal totalDue10dOrOverdue = 0m;
        decimal totalOverdueAmount = 0m;
        int totalOverdueCount = 0;
        int totalDueSoonCount = 0;
        decimal totalPendingConfirmAmount = 0m;
        int totalPendingConfirmCount = 0;

        foreach (var tenancy in runningTenancies)
        {
            var tenant = tenantsById.GetValueOrDefault(tenancy.TenantId);
            var prop = propsById.GetValueOrDefault(tenancy.PropertyId);
            var unit = unitsById.GetValueOrDefault(tenancy.UnitId);
            if (tenant is null || prop is null || unit is null)
                continue;

            var tBills = allBills.Where(b => b.TenancyId == tenancy.Id).ToList();

            var actionableEntities = tBills
                .Where(b =>
                    (b.Status != "Paid" && b.DueDateUtc <= cutoff10d) ||
                    b.Status == "PendingConfirmation" ||
                    b.Status == "Disputed")
                .OrderBy(b => b.Status == "PendingConfirmation" ? 0 : (b.DueDateUtc < now ? 1 : 2))
                .ThenBy(b => b.DueDateUtc)
                .ToList();

            var actionableDtos = new List<object>(actionableEntities.Count);
            foreach (var b in actionableEntities)
            {
                actionableDtos.Add(await MapBillDtoAsync(b, prop.Name, unit.UnitNumber, tenant.FullName, org.Name, now, ct));
            }

            var allTenantBillDtos = new List<object>(tBills.Count);
            foreach (var b in tBills.OrderBy(x => x.Status == "Paid" ? 1 : 0).ThenBy(x => x.DueDateUtc))
            {
                allTenantBillDtos.Add(await MapBillDtoAsync(b, prop.Name, unit.UnitNumber, tenant.FullName, org.Name, now, ct));
            }

            var unpaidOrDisputedWindow = actionableEntities
                .Where(b => (b.Status == "Unpaid" || b.Status == "Disputed") && b.DueDateUtc <= cutoff10d)
                .ToList();
            var overdueList = unpaidOrDisputedWindow.Where(b => b.DueDateUtc < now).ToList();
            var dueSoonList = unpaidOrDisputedWindow.Where(b => b.DueDateUtc >= now).ToList();
            var pendingList = actionableEntities.Where(b => b.Status == "PendingConfirmation").ToList();

            decimal tenantDueWindowSum = unpaidOrDisputedWindow.Sum(x => x.Amount);
            totalDue10dOrOverdue += tenantDueWindowSum;
            totalOverdueAmount += overdueList.Sum(x => x.Amount);
            totalOverdueCount += overdueList.Count;
            totalDueSoonCount += dueSoonList.Count;
            totalPendingConfirmAmount += pendingList.Sum(x => x.Amount);
            totalPendingConfirmCount += pendingList.Count;

            tenantGroups.Add(new
            {
                TenancyId = tenancy.Id,
                TenantId = tenant.Id,
                TenantName = tenant.FullName,
                TenantEmail = tenant.Email,
                TenantPhone = tenant.PhoneNumber,
                PropertyId = prop.Id,
                PropertyName = prop.Name,
                UnitId = unit.Id,
                unit.UnitNumber,
                DueIn10DaysOrOverdueTotal = tenantDueWindowSum,
                OverdueCount = overdueList.Count,
                OverdueAmount = overdueList.Sum(x => x.Amount),
                DueWithin10DaysCount = dueSoonList.Count,
                PendingConfirmationCount = pendingList.Count,
                PendingConfirmationAmount = pendingList.Sum(x => x.Amount),
                DisputedCount = actionableEntities.Count(x => x.Status == "Disputed"),
                PaidCount = tBills.Count(x => x.Status == "Paid"),
                TotalBillsCount = tBills.Count,
                ActionableBills = actionableDtos,
                AllTenantBills = allTenantBillDtos
            });
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            UpcomingWindowDays,
            TotalReceivableNext10DaysOrOverdue = totalDue10dOrOverdue,
            OverdueCount = totalOverdueCount,
            OverdueAmount = totalOverdueAmount,
            DueWithin10DaysCount = totalDueSoonCount,
            PendingConfirmationCount = totalPendingConfirmCount,
            PendingConfirmationAmount = totalPendingConfirmAmount,
            TenantGroups = tenantGroups
        }));
    }

    [HttpPost("landlord/receivables/bills")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateTenancyServiceBill(
        [FromBody] CreateTenancyServiceBillRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var uid = _currentUser.UserId!.Value;

        if (string.IsNullOrWhiteSpace(req.Title))
            throw new InvalidOperationException("Please enter a bill title (e.g. Estate Security Levy or Diesel Contribution).");
        if (req.Amount <= 0m)
            throw new InvalidOperationException("Bill amount must be greater than zero.");

        var tenancy = await _db.Tenancies.AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == req.TenancyId && t.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenancy not found in this organisation.");

        var dueUtc = req.DueDateUtc.Kind == DateTimeKind.Unspecified
            ? DateTime.SpecifyKind(req.DueDateUtc, DateTimeKind.Utc)
            : req.DueDateUtc.ToUniversalTime();

        var bill = new TenancyBill
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            PropertyId = tenancy.PropertyId,
            UnitId = tenancy.UnitId,
            TenantId = tenancy.TenantId,
            Title = req.Title.Trim(),
            Category = string.IsNullOrWhiteSpace(req.Category) ? "ServiceCharge" : req.Category.Trim(),
            BillingCycle = string.IsNullOrWhiteSpace(req.BillingCycle) ? "OneOff" : req.BillingCycle.Trim(),
            PeriodLabel = string.IsNullOrWhiteSpace(req.PeriodLabel) ? dueUtc.ToString("MMM yyyy") : req.PeriodLabel.Trim(),
            Amount = decimal.Round(req.Amount, 2),
            Currency = "NGN",
            DueDateUtc = dueUtc,
            Status = "Unpaid"
        };
        _db.TenancyBills.Add(bill);

        var tenant = await _db.Tenants.AsNoTracking().FirstAsync(t => t.Id == tenancy.TenantId, ct);
        var unit = await _db.Units.AsNoTracking().FirstAsync(u => u.Id == tenancy.UnitId, ct);

        _audit.EnqueueAudit(
            "TenancyBill.Created",
            "TenancyBill",
            bill.Id.ToString(),
            orgId,
            uid,
            new { Detail = $"Scheduled bill \"{bill.Title}\" (₦{bill.Amount:N0}) for {tenant.FullName} ({unit.UnitNumber})" });

        await _db.SaveChangesAsync(ct);

        if (tenant.UserId.HasValue && tenant.PortalConsentAccepted && dueUtc <= DateTime.UtcNow.AddDays(UpcomingWindowDays))
        {
            await _notifications.NotifyUserAsync(
                tenant.UserId.Value,
                orgId,
                eventType: "UpcomingServiceRentBill",
                title: $"New Upcoming Service Bill — {bill.Title}",
                fullBody: $"A service bill \"{bill.Title}\" of ₦{bill.Amount:N0} for {unit.UnitNumber} is due on {dueUtc:dd MMM yyyy}. Open Upcoming Bills in your Tenant Portal once paid to upload your receipt.",
                safePushPreviewText: "A new upcoming apartment bill has been posted.",
                actionRoute: "/tenant?tab=upcoming-bills",
                deduplicationKey: $"bill-new:{bill.Id}:{tenant.UserId.Value}",
                ct: ct,
                sendEmail: true);
        }

        return Ok(new ApiEnvelope<object>(true, new { bill.Id, bill.Title, bill.Amount, bill.DueDateUtc }, $"Added bill \"{bill.Title}\" for {tenant.FullName}."));
    }

    [HttpPost("landlord/receivables/confirm-paid")]
    public async Task<ActionResult<ApiEnvelope<object>>> ConfirmOrInitiateBillsPaidByLandlord(
        [FromBody] ConfirmOrInitiateTenancyBillsPaidRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var uid = _currentUser.UserId!.Value;

        if (req.BillIds is null || req.BillIds.Count == 0)
            throw new InvalidOperationException("Please select at least one bill to mark or confirm as Paid.");

        var distinctIds = req.BillIds.Distinct().ToList();
        var bills = await _db.TenancyBills
            .Where(b => b.OrganisationId == orgId && distinctIds.Contains(b.Id))
            .ToListAsync(ct);

        if (bills.Count == 0)
            throw new KeyNotFoundException("Selected bill(s) could not be found in this organisation.");

        var now = DateTime.UtcNow;
        foreach (var bill in bills)
        {
            bool initiatedDirectlyByLandlord = bill.Status != "PendingConfirmation";
            bill.Status = "Paid";
            bill.ConfirmedAtUtc = now;
            bill.ConfirmedByUserId = uid;
            bill.ConfirmationNote = req.ConfirmationNote?.Trim();
            bill.PaidInitiatedByLandlord = initiatedDirectlyByLandlord;
            bill.DisputeComment = null;

            // Advance next recurring cycle automatically if not OneOff
            var nextDue = AdvanceCycleDueDate(bill.DueDateUtc, bill.BillingCycle);
            if (nextDue > bill.DueDateUtc)
            {
                bool nextExists = await _db.TenancyBills.AsNoTracking()
                    .AnyAsync(x => x.TenancyId == bill.TenancyId &&
                                   x.Title == bill.Title &&
                                   x.Status != "Paid" &&
                                   x.Id != bill.Id, ct);
                if (!nextExists)
                {
                    _db.TenancyBills.Add(new TenancyBill
                    {
                        OrganisationId = bill.OrganisationId,
                        TenancyId = bill.TenancyId,
                        PropertyId = bill.PropertyId,
                        UnitId = bill.UnitId,
                        TenantId = bill.TenantId,
                        UnitBillId = bill.UnitBillId,
                        Title = bill.Title,
                        Category = bill.Category,
                        BillingCycle = bill.BillingCycle,
                        PeriodLabel = nextDue.ToString("MMM yyyy"),
                        Amount = bill.Amount,
                        Currency = bill.Currency,
                        DueDateUtc = nextDue,
                        Status = "Unpaid"
                    });
                }
            }
        }

        await _db.SaveChangesAsync(ct);

        // Notify each affected tenant via In-App & Email
        foreach (var byTenant in bills.GroupBy(b => b.TenantId))
        {
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == byTenant.Key, ct);
            if (tenant?.UserId is Guid tenantUid && tenant.PortalConsentAccepted)
            {
                string titles = string.Join(", ", byTenant.Select(x => x.Title));
                decimal sum = byTenant.Sum(x => x.Amount);
                await _notifications.NotifyUserAsync(
                    tenantUid,
                    orgId,
                    eventType: "ServiceChargeRentBillConfirmed",
                    title: "Bill Payment Confirmed as Paid",
                    fullBody: $"Your landlord confirmed payment for {titles} (₦{sum:N0}). Thank you!",
                    safePushPreviewText: "Your apartment bill payment has been confirmed.",
                    actionRoute: "/tenant?tab=upcoming-bills",
                    deduplicationKey: $"bill-conf:{Guid.NewGuid():N}",
                    ct: ct,
                    sendEmail: true);
            }
        }

        _audit.EnqueueAudit(
            "TenancyBill.ConfirmedPaid",
            "TenancyBill",
            bills[0].Id.ToString(),
            orgId,
            uid,
            new { Detail = $"Confirmed {bills.Count} receivable bill(s) as Paid (₦{bills.Sum(x => x.Amount):N0})" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { ConfirmedCount = bills.Count }, $"Marked {bills.Count} bill(s) as Paid."));
    }

    [HttpPost("landlord/receivables/dispute")]
    public async Task<ActionResult<ApiEnvelope<object>>> DisputeTenantBillPayment(
        [FromBody] DisputeTenancyBillsRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var uid = _currentUser.UserId!.Value;

        if (req.BillIds is null || req.BillIds.Count == 0)
            throw new InvalidOperationException("Please select at least one bill to dispute.");
        if (string.IsNullOrWhiteSpace(req.Comment))
            throw new InvalidOperationException("Please enter a dispute comment explaining what needs attention.");

        var comment = req.Comment.Trim();
        var distinctIds = req.BillIds.Distinct().ToList();
        var bills = await _db.TenancyBills
            .Where(b => b.OrganisationId == orgId && distinctIds.Contains(b.Id))
            .ToListAsync(ct);

        if (bills.Count == 0)
            throw new KeyNotFoundException("Selected bill(s) could not be found in this organisation.");

        var now = DateTime.UtcNow;
        foreach (var bill in bills)
        {
            bill.Status = "Disputed";
            bill.DisputeComment = comment;
            bill.DisputedAtUtc = now;
            bill.DisputedByUserId = uid;
        }

        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);
        var senderProfile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
        string senderName = senderProfile is not null && !string.IsNullOrWhiteSpace(senderProfile.FirstName)
            ? $"{senderProfile.FirstName} {senderProfile.LastName}".Trim()
            : org.Name;

        await _db.SaveChangesAsync(ct);

        // Deliver Dispute Comment to Each Affected Tenant via BOTH Direct Chat Message AND Email (+ In-App)!
        foreach (var group in bills.GroupBy(b => b.TenancyId))
        {
            var sample = group.First();
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == sample.TenantId, ct);
            var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == sample.PropertyId, ct);
            var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == sample.UnitId, ct);
            if (tenant?.UserId is not Guid tenantUserId)
                continue;

            string titles = string.Join(", ", group.Select(x => x.Title));
            decimal totalAmt = group.Sum(x => x.Amount);
            string unitLabel = unit?.UnitNumber ?? "Apartment";
            string propLabel = prop?.Name ?? "Property";

            // 1. Find or create PrivateLandlordTenant direct chat conversation & post real-time dispute message
            var tenantConvIds = await _db.ConversationMembers.AsNoTracking()
                .Where(m => m.UserId == tenantUserId && !m.IsBlocked)
                .Select(m => m.ConversationId)
                .ToListAsync(ct);

            var conv = await _db.Conversations.FirstOrDefaultAsync(
                c => tenantConvIds.Contains(c.Id) &&
                     c.OrganisationId == orgId &&
                     c.PropertyId == sample.PropertyId &&
                     c.ConversationType == ConversationType.PrivateLandlordTenant, ct);

            var staffIds = await _db.UserOrganisationMemberships.AsNoTracking()
                .Where(m => m.OrganisationId == orgId && m.IsActive)
                .Select(m => m.UserId)
                .ToListAsync(ct);
            if (!staffIds.Contains(org.OwnerUserId)) staffIds.Add(org.OwnerUserId);
            if (!staffIds.Contains(uid)) staffIds.Add(uid);

            if (conv is null)
            {
                conv = new Conversation
                {
                    OrganisationId = orgId,
                    PropertyId = sample.PropertyId,
                    ConversationType = ConversationType.PrivateLandlordTenant,
                    Subject = $"Direct Landlord Chat — {propLabel} ({unitLabel})",
                    LastMessageAtUtc = now
                };
                _db.Conversations.Add(conv);

                foreach (var mid in staffIds.Append(tenantUserId).Distinct())
                {
                    _db.ConversationMembers.Add(new ConversationMember
                    {
                        ConversationId = conv.Id,
                        UserId = mid,
                        DisplayRole = mid == tenantUserId ? "Tenant" : "Landlord/Manager"
                    });
                }
            }

            string chatBody = $"⚠️ Bill Payment Review ({propLabel} — {unitLabel}): Regarding {titles} (₦{totalAmt:N0}) — \"{comment}\". Please review and re-upload your payment receipt in Upcoming Bills if needed.";
            var chatMsg = new Message
            {
                ConversationId = conv.Id,
                SenderUserId = uid,
                SenderName = senderName,
                Body = chatBody,
                CreatedAtUtc = now
            };
            _db.Messages.Add(chatMsg);
            conv.LastMessageAtUtc = now;
            await _db.SaveChangesAsync(ct);

            await _realtime.BroadcastConversationMessageAsync(conv.Id, new
            {
                chatMsg.Id,
                chatMsg.ConversationId,
                chatMsg.SenderUserId,
                chatMsg.SenderName,
                chatMsg.Body,
                Attachments = Array.Empty<object>(),
                chatMsg.CreatedAtUtc
            }, ct);

            // 2. Dispatch Email + In-App Notification to Tenant
            await _notifications.NotifyUserAsync(
                tenantUserId,
                orgId,
                eventType: "RentBillPaymentDisputed",
                title: $"Bill Payment Dispute Comment — {unitLabel}",
                fullBody: $"{senderName} reviewed your submitted payment for {titles} (₦{totalAmt:N0}) at {propLabel} ({unitLabel}) and added a comment: \"{comment}\". This message has also been sent to your Direct Landlord Chat.",
                safePushPreviewText: $"{senderName} added a comment on your bill payment.",
                actionRoute: "/tenant?tab=upcoming-bills",
                deduplicationKey: $"bill-disp:{Guid.NewGuid():N}",
                ct: ct,
                sendEmail: true);
        }

        _audit.EnqueueAudit(
            "TenancyBill.Disputed",
            "TenancyBill",
            bills[0].Id.ToString(),
            orgId,
            uid,
            new { Detail = $"Flagged {bills.Count} bill payment(s) with dispute comment: {comment}" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { DisputedCount = bills.Count }, "Dispute comment recorded and sent to the tenant via both Direct Chat and Email."));
    }

    [HttpGet("tenancy-bills/{billId:guid}/receipt-url")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetBillReceiptSignedUrl(Guid billId, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var bill = await _db.TenancyBills.AsNoTracking()
            .FirstOrDefaultAsync(b => b.Id == billId, ct)
            ?? throw new KeyNotFoundException("Bill not found.");

        bool isStaff = await _db.UserOrganisationMemberships.AsNoTracking()
            .AnyAsync(m => m.OrganisationId == bill.OrganisationId && m.UserId == uid && m.IsActive, ct)
            || await _db.Organisations.AsNoTracking()
            .AnyAsync(o => o.Id == bill.OrganisationId && o.OwnerUserId == uid, ct);
        bool isTenant = await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, bill.TenancyId, uid, ct);

        if (!isStaff && !isTenant && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Not authorised to view this bill receipt.");

        if (string.IsNullOrWhiteSpace(bill.ReceiptObjectKey))
            throw new InvalidOperationException("No receipt file is attached to this bill.");

        string url = await _storage.SignObjectReadUrlAsync(bill.ReceiptObjectKey, 120, ct);
        return Ok(new ApiEnvelope<object>(true, new { Url = url, bill.ReceiptFileName, bill.ReceiptContentType }));
    }
}
