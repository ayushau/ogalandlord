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
using OgaLandLord.Domain.Modules.Maintenance;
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
    private readonly IServiceScopeFactory? _scopeFactory;

    public TenancyBillsAndReceivablesController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        IFileStorageService storage,
        INotificationService notifications,
        IRealtimeMessenger realtime,
        IAuditService audit,
        IServiceScopeFactory? scopeFactory = null)
    {
        _db = db;
        _currentUser = currentUser;
        _storage = storage;
        _notifications = notifications;
        _realtime = realtime;
        _audit = audit;
        _scopeFactory = scopeFactory;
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
                if (ub.Amount <= 0m)
                    continue;

                var priorForUnitBill = tenancyBills
                    .Where(b => b.UnitBillId == ub.Id)
                    .OrderByDescending(b => b.DueDateUtc)
                    .ToList();

                if (priorForUnitBill.Count == 0)
                {
                    // Initial provisioning when no TenancyBill has been created for this UnitBill yet
                    int dueOffsetDays = offsetIndex == 0 ? 4 : offsetIndex == 1 ? 8 : 6;
                    offsetIndex++;
                    var initialDueUtc = nowUtc.Date.AddDays(dueOffsetDays).AddHours(12);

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
                        PeriodLabel = FormatPeriodLabelForDueDate(initialDueUtc, ub.Cycle.ToString()),
                        Amount = ub.Amount,
                        Currency = "NGN",
                        DueDateUtc = initialDueUtc,
                        Status = "Unpaid"
                    });
                    addedAny = true;
                }
                else if (priorForUnitBill.All(b => b.Status == "Paid"))
                {
                    // Strictly advance from the latest paid bill's ORIGINAL DueDateUtc + billing interval (never paid/visit date!)
                    var latestPaid = priorForUnitBill[0];
                    var nextDueUtc = AdvanceCycleDueDate(latestPaid.DueDateUtc, ub.Cycle.ToString());
                    if (nextDueUtc > latestPaid.DueDateUtc && nextDueUtc <= tenancy.EndDateUtc)
                    {
                        _db.TenancyBills.Add(new TenancyBill
                        {
                            OrganisationId = tenancy.OrganisationId,
                            TenancyId = tenancy.Id,
                            PropertyId = tenancy.PropertyId,
                            UnitId = tenancy.UnitId,
                            TenantId = tenancy.TenantId,
                            UnitBillId = ub.Id,
                            Title = string.IsNullOrWhiteSpace(latestPaid.Title)
                                ? (string.IsNullOrWhiteSpace(ub.BillName) ? $"{ub.Category} Service Charge" : ub.BillName)
                                : latestPaid.Title,
                            Category = string.IsNullOrWhiteSpace(ub.Category) ? latestPaid.Category : ub.Category,
                            BillingCycle = ub.Cycle.ToString(),
                            PeriodLabel = FormatPeriodLabelForDueDate(nextDueUtc, ub.Cycle.ToString()),
                            Amount = ub.Amount,
                            Currency = latestPaid.Currency,
                            DueDateUtc = nextDueUtc,
                            Status = "Unpaid"
                        });
                        addedAny = true;
                    }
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
            try
            {
                await _db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException)
            {
                // Concurrent request provisioned the same recurring bill simultaneously; unique index guarantees zero duplicates.
            }
        }
    }

    /// <summary>
    /// Computes the next recurring bill due date strictly from the ORIGINAL bill's due date + billing interval
    /// (never from the paid date or confirmation date).
    /// </summary>
    public static DateTime AdvanceCycleDueDate(DateTime originalBillDueUtc, string? cycle) =>
        (cycle ?? string.Empty).Trim().ToLowerInvariant() switch
        {
            "weekly" => originalBillDueUtc.AddDays(7),
            "biweekly" or "fortnightly" => originalBillDueUtc.AddDays(14),
            "monthly" => originalBillDueUtc.AddMonths(1),
            "bimonthly" => originalBillDueUtc.AddMonths(2),
            "quarterly" => originalBillDueUtc.AddMonths(3),
            "biannual" or "semiannual" => originalBillDueUtc.AddMonths(6),
            "annual" or "yearly" => originalBillDueUtc.AddYears(1),
            _ => originalBillDueUtc
        };

    private static string FormatPeriodLabelForDueDate(DateTime dueUtc, string? cycle) =>
        (cycle ?? string.Empty).Trim().ToLowerInvariant() switch
        {
            "quarterly" => $"Q{((dueUtc.Month - 1) / 3) + 1} {dueUtc.Year}",
            "annual" or "yearly" => $"{dueUtc.Year}/{dueUtc.Year + 1}",
            _ => dueUtc.ToString("MMM yyyy")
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

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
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

        if (bills.Select(b => b.OrganisationId).Distinct().Count() > 1)
            throw new InvalidOperationException("Bills belonging to different landlords cannot be combined under one receipt submission. Please submit bills separately per landlord.");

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
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);
        var tenanciesQuery = _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.EndDateUtc >= now);
        if (!access.CanAccessAllProperties && access.AllowedPropertyIds is not null)
        {
            tenanciesQuery = tenanciesQuery.Where(t => access.AllowedPropertyIds.Contains(t.PropertyId));
        }

        var runningTenancies = await tenanciesQuery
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

            var mappedBillsById = new Dictionary<Guid, object>(tBills.Count);
            foreach (var b in tBills)
            {
                mappedBillsById[b.Id] = await MapBillDtoAsync(b, prop.Name, unit.UnitNumber, tenant.FullName, org.Name, now, ct);
            }

            var actionableDtos = actionableEntities.Select(b => mappedBillsById[b.Id]).ToList();
            var allTenantBillDtos = tBills
                .OrderBy(x => x.Status == "Paid" ? 1 : 0)
                .ThenBy(x => x.DueDateUtc)
                .Select(b => mappedBillsById[b.Id])
                .ToList();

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
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceViewers, null, null, ct);
        var orgId = access.OrganisationId;
        var uid = _currentUser.UserId!.Value;

        if (string.IsNullOrWhiteSpace(req.Title))
            throw new InvalidOperationException("Please enter a bill title (e.g. Estate Security Levy or Diesel Contribution).");
        if (req.Amount <= 0m)
            throw new InvalidOperationException("Bill amount must be greater than zero.");

        var tenancy = await _db.Tenancies.AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == req.TenancyId && t.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenancy not found in this organisation.");
        access.EnsurePropertyAccess(tenancy.PropertyId);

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
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceManagers, null, null, ct);
        var orgId = access.OrganisationId;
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

            // Advance next recurring cycle strictly from the ORIGINAL bill due date + billing interval (never paid date!)
            var nextDue = AdvanceCycleDueDate(bill.DueDateUtc, bill.BillingCycle);
            if (nextDue > bill.DueDateUtc)
            {
                bool nextExists = await _db.TenancyBills.AsNoTracking()
                    .AnyAsync(x => x.TenancyId == bill.TenancyId &&
                                   ((bill.UnitBillId.HasValue && x.UnitBillId == bill.UnitBillId) || x.Title == bill.Title) &&
                                   (x.Status != "Paid" || x.DueDateUtc == nextDue) &&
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
                        PeriodLabel = FormatPeriodLabelForDueDate(nextDue, bill.BillingCycle),
                        Amount = bill.Amount,
                        Currency = bill.Currency,
                        DueDateUtc = nextDue,
                        Status = "Unpaid"
                    });
                }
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

        // Pre-resolve tenant recipients (fast DB read) before returning HTTP 200 immediately
        var tenantIds = bills.Select(b => b.TenantId).Distinct().ToList();
        var tenantLookup = await _db.Tenants.AsNoTracking()
            .Where(t => tenantIds.Contains(t.Id))
            .Select(t => new { t.Id, t.UserId, t.PortalConsentAccepted })
            .ToDictionaryAsync(t => t.Id, ct);

        var notifyWork = bills
            .GroupBy(b => b.TenantId)
            .Select(g =>
            {
                tenantLookup.TryGetValue(g.Key, out var t);
                return new
                {
                    TenantUserId = (t is not null && t.PortalConsentAccepted && t.UserId.HasValue) ? t.UserId : null,
                    Titles = string.Join(", ", g.Select(x => x.Title)),
                    Sum = g.Sum(x => x.Amount),
                    Count = g.Count()
                };
            })
            .Where(x => x.TenantUserId.HasValue)
            .ToList();

        // Dispatch In-App, Real-time SignalR, Expo/FCM Push Notification & Email in background so UI never freezes
        if (notifyWork.Count > 0)
        {
            if (_scopeFactory is not null)
            {
                var scopeFactory = _scopeFactory;
                _ = Task.Run(async () =>
                {
                    try
                    {
                        using var scope = scopeFactory.CreateScope();
                        var bgNotif = scope.ServiceProvider.GetRequiredService<INotificationService>();
                        foreach (var item in notifyWork)
                        {
                            try
                            {
                                await bgNotif.NotifyUserAsync(
                                    item.TenantUserId!.Value,
                                    orgId,
                                    eventType: "ServiceChargeRentBillConfirmed",
                                    title: "Bill Payment Approved",
                                    fullBody: $"Your landlord approved payment for {item.Titles} (₦{item.Sum:N0}). Your bill has been moved to Paid Payments.",
                                    safePushPreviewText: "Your apartment bill payment was approved and moved to Paid Payments.",
                                    actionRoute: "/tenant?tab=paid-payments",
                                    deduplicationKey: $"bill-conf:{Guid.NewGuid():N}",
                                    ct: CancellationToken.None,
                                    sendEmail: true);
                            }
                            catch { /* non-fatal background dispatch */ }
                        }
                    }
                    catch { /* non-fatal background scope */ }
                });
            }
            else
            {
                foreach (var item in notifyWork)
                {
                    await _notifications.NotifyUserAsync(
                        item.TenantUserId!.Value,
                        orgId,
                        eventType: "ServiceChargeRentBillConfirmed",
                        title: "Bill Payment Approved",
                        fullBody: $"Your landlord approved payment for {item.Titles} (₦{item.Sum:N0}). Your bill has been moved to Paid Payments.",
                        safePushPreviewText: "Your apartment bill payment was approved and moved to Paid Payments.",
                        actionRoute: "/tenant?tab=paid-payments",
                        deduplicationKey: $"bill-conf:{Guid.NewGuid():N}",
                        ct: ct,
                        sendEmail: true);
                }
            }
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            ConfirmedCount = bills.Count,
            ConfirmedBillIds = bills.Select(b => b.Id).ToList(),
            TotalAmount = bills.Sum(x => x.Amount)
        }, $"Approved {bills.Count} bill(s) as Paid. Tenant push & email notification queued in background."));
    }

    [HttpPost("landlord/receivables/dispute")]
    public async Task<ActionResult<ApiEnvelope<object>>> DisputeTenantBillPayment(
        [FromBody] DisputeTenancyBillsRequest req,
        CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceManagers, null, null, ct);
        var orgId = access.OrganisationId;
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

    // =========================================================================
    // 2B. TENANT PAID PAYMENTS & LANDLORD PAYMENTS RECEIVED (DATE RANGE FILTER)
    // =========================================================================

    private static (DateTime? FromUtc, DateTime? ToUtc) ParseDateRange(string? fromDate, string? toDate)
    {
        DateTime? fromUtc = null;
        DateTime? toUtc = null;
        if (!string.IsNullOrWhiteSpace(fromDate) && DateTime.TryParse(fromDate, out var f))
            fromUtc = DateTime.SpecifyKind(f.Date, DateTimeKind.Utc);
        if (!string.IsNullOrWhiteSpace(toDate) && DateTime.TryParse(toDate, out var t))
            toUtc = DateTime.SpecifyKind(t.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc);
        return (fromUtc, toUtc);
    }

    [HttpGet("tenant-portal/paid-payments")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenantPaidPayments(
        [FromQuery] string? fromDate = null,
        [FromQuery] string? toDate = null,
        [FromQuery] Guid? tenancyId = null,
        CancellationToken ct = default)
    {
        var uid = _currentUser.UserId!.Value;
        var (fromUtc, toUtc) = ParseDateRange(fromDate, toDate);

        var myTenants = await _db.Tenants.AsNoTracking()
            .Where(t => t.UserId == uid && t.PortalConsentAccepted)
            .Select(t => new { t.Id, t.FullName, t.OrganisationId })
            .ToListAsync(ct);

        if (myTenants.Count == 0)
        {
            return Ok(new ApiEnvelope<object>(true, new
            {
                FromDate = fromDate,
                ToDate = toDate,
                Count = 0,
                TotalAmount = 0m,
                Items = Array.Empty<object>()
            }));
        }

        var myTenantIds = myTenants.Select(t => t.Id).ToList();
        var myOrgIds = myTenants.Select(t => t.OrganisationId).Distinct().ToList();

        var orgNames = await _db.Organisations.AsNoTracking()
            .Where(o => myOrgIds.Contains(o.Id))
            .ToDictionaryAsync(o => o.Id, o => o.Name, ct);

        var billsQuery = _db.TenancyBills.AsNoTracking()
            .Where(b => myTenantIds.Contains(b.TenantId) && b.Status == "Paid");
        if (tenancyId.HasValue)
            billsQuery = billsQuery.Where(b => b.TenancyId == tenancyId.Value);

        var paidBills = await (
            from b in billsQuery
            join p in _db.Properties.AsNoTracking() on b.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on b.UnitId equals u.Id
            select new
            {
                b.Id,
                b.OrganisationId,
                b.TenancyId,
                PropertyName = p.Name,
                u.UnitNumber,
                b.Title,
                b.Category,
                b.PeriodLabel,
                b.Amount,
                b.Currency,
                PaidAtUtc = b.ConfirmedAtUtc ?? b.MarkedPaidByTenantAtUtc ?? b.UpdatedAtUtc,
                b.DueDateUtc,
                b.ConfirmationNote,
                b.TenantPaymentNote,
                b.ReceiptObjectKey,
                b.ReceiptFileName
            }).ToListAsync(ct);

        var receiptsQuery = _db.Receipts.AsNoTracking()
            .Where(r => myTenantIds.Contains(r.TenantId));

        var paidReceipts = await (
            from r in receiptsQuery
            join p in _db.Properties.AsNoTracking() on r.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on r.UnitId equals u.Id
            select new
            {
                r.Id,
                r.OrganisationId,
                r.PropertyId,
                r.UnitId,
                PropertyName = p.Name,
                u.UnitNumber,
                r.ReceiptNumber,
                r.Amount,
                r.Currency,
                r.PaymentMethod,
                r.PaymentReference,
                r.PaymentDateUtc
            }).ToListAsync(ct);

        var items = new List<object>();
        decimal total = 0m;

        foreach (var b in paidBills)
        {
            if (fromUtc.HasValue && b.PaidAtUtc < fromUtc.Value) continue;
            if (toUtc.HasValue && b.PaidAtUtc > toUtc.Value) continue;
            string? receiptUrl = !string.IsNullOrWhiteSpace(b.ReceiptObjectKey)
                ? await _storage.SignObjectReadUrlAsync(b.ReceiptObjectKey, 120, ct)
                : null;
            total += b.Amount;
            items.Add(new
            {
                Id = b.Id,
                Source = "BillPayment",
                BillId = (Guid?)b.Id,
                ReceiptId = (Guid?)null,
                TenancyId = (Guid?)b.TenancyId,
                Title = b.Title,
                Category = b.Category,
                PeriodLabel = b.PeriodLabel,
                PropertyName = b.PropertyName,
                UnitNumber = b.UnitNumber,
                LandlordName = orgNames.GetValueOrDefault(b.OrganisationId, "Landlord"),
                Amount = b.Amount,
                Currency = b.Currency,
                PaidAtUtc = b.PaidAtUtc,
                PaymentMethod = "Verified Transfer / Receipt",
                Reference = b.ConfirmationNote ?? b.TenantPaymentNote,
                ReceiptFileName = b.ReceiptFileName,
                ReceiptUrl = receiptUrl
            });
        }

        foreach (var r in paidReceipts)
        {
            if (fromUtc.HasValue && r.PaymentDateUtc < fromUtc.Value) continue;
            if (toUtc.HasValue && r.PaymentDateUtc > toUtc.Value) continue;
            total += r.Amount;
            items.Add(new
            {
                Id = r.Id,
                Source = "OfficialReceipt",
                BillId = (Guid?)null,
                ReceiptId = (Guid?)r.Id,
                TenancyId = (Guid?)null,
                Title = $"Rent Payment — {r.ReceiptNumber}",
                Category = "Rent",
                PeriodLabel = r.ReceiptNumber,
                PropertyName = r.PropertyName,
                UnitNumber = r.UnitNumber,
                LandlordName = orgNames.GetValueOrDefault(r.OrganisationId, "Landlord"),
                Amount = r.Amount,
                Currency = r.Currency,
                PaidAtUtc = r.PaymentDateUtc,
                PaymentMethod = r.PaymentMethod,
                Reference = r.PaymentReference,
                ReceiptFileName = $"{r.ReceiptNumber}.pdf",
                ReceiptUrl = (string?)null
            });
        }

        var ordered = items
            .OrderByDescending(x => (DateTime)x.GetType().GetProperty("PaidAtUtc")!.GetValue(x)!)
            .ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            FromDate = fromDate,
            ToDate = toDate,
            Count = ordered.Count,
            TotalAmount = total,
            Items = ordered
        }));
    }

    [HttpGet("landlord/payments-received")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetLandlordPaymentsReceived(
        [FromQuery] string? fromDate = null,
        [FromQuery] string? toDate = null,
        [FromQuery] Guid? propertyId = null,
        [FromQuery] Guid? tenancyId = null,
        CancellationToken ct = default)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.FinanceManagers, null, propertyId, ct);
        var orgId = access.OrganisationId;
        var (fromUtc, toUtc) = ParseDateRange(fromDate, toDate);

        var billsQuery = _db.TenancyBills.AsNoTracking()
            .Where(b => b.OrganisationId == orgId && b.Status == "Paid");
        if (propertyId.HasValue)
            billsQuery = billsQuery.Where(b => b.PropertyId == propertyId.Value);
        if (tenancyId.HasValue)
            billsQuery = billsQuery.Where(b => b.TenancyId == tenancyId.Value);

        var paidBills = await (
            from b in billsQuery
            join p in _db.Properties.AsNoTracking() on b.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on b.UnitId equals u.Id
            join tn in _db.Tenants.AsNoTracking() on b.TenantId equals tn.Id
            select new
            {
                b.Id,
                b.TenancyId,
                b.PropertyId,
                PropertyName = p.Name,
                u.UnitNumber,
                TenantName = tn.FullName,
                TenantEmail = tn.Email,
                b.Title,
                b.Category,
                b.PeriodLabel,
                b.Amount,
                b.Currency,
                PaidAtUtc = b.ConfirmedAtUtc ?? b.MarkedPaidByTenantAtUtc ?? b.UpdatedAtUtc,
                b.ConfirmationNote,
                b.TenantPaymentNote,
                b.ReceiptObjectKey,
                b.ReceiptFileName
            }).ToListAsync(ct);

        var receiptsQuery = _db.Receipts.AsNoTracking()
            .Where(r => r.OrganisationId == orgId);
        if (propertyId.HasValue)
            receiptsQuery = receiptsQuery.Where(r => r.PropertyId == propertyId.Value);

        var paidReceipts = await (
            from r in receiptsQuery
            join p in _db.Properties.AsNoTracking() on r.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on r.UnitId equals u.Id
            join tn in _db.Tenants.AsNoTracking() on r.TenantId equals tn.Id
            select new
            {
                r.Id,
                r.PropertyId,
                PropertyName = p.Name,
                u.UnitNumber,
                TenantName = tn.FullName,
                TenantEmail = tn.Email,
                r.ReceiptNumber,
                r.Amount,
                r.Currency,
                r.PaymentMethod,
                r.PaymentReference,
                r.PaymentDateUtc
            }).ToListAsync(ct);

        var items = new List<object>();
        decimal total = 0m;

        foreach (var b in paidBills)
        {
            if (fromUtc.HasValue && b.PaidAtUtc < fromUtc.Value) continue;
            if (toUtc.HasValue && b.PaidAtUtc > toUtc.Value) continue;
            string? receiptUrl = !string.IsNullOrWhiteSpace(b.ReceiptObjectKey)
                ? await _storage.SignObjectReadUrlAsync(b.ReceiptObjectKey, 120, ct)
                : null;
            total += b.Amount;
            items.Add(new
            {
                Id = b.Id,
                Source = "BillPayment",
                BillId = (Guid?)b.Id,
                ReceiptId = (Guid?)null,
                TenancyId = (Guid?)b.TenancyId,
                PropertyId = b.PropertyId,
                PropertyName = b.PropertyName,
                UnitNumber = b.UnitNumber,
                TenantName = b.TenantName,
                TenantEmail = b.TenantEmail,
                Title = b.Title,
                Category = b.Category,
                PeriodLabel = b.PeriodLabel,
                Amount = b.Amount,
                Currency = b.Currency,
                PaidAtUtc = b.PaidAtUtc,
                PaymentMethod = "Approved Bill Receipt",
                Reference = b.ConfirmationNote ?? b.TenantPaymentNote,
                ReceiptFileName = b.ReceiptFileName,
                ReceiptUrl = receiptUrl
            });
        }

        foreach (var r in paidReceipts)
        {
            if (fromUtc.HasValue && r.PaymentDateUtc < fromUtc.Value) continue;
            if (toUtc.HasValue && r.PaymentDateUtc > toUtc.Value) continue;
            total += r.Amount;
            items.Add(new
            {
                Id = r.Id,
                Source = "OfficialReceipt",
                BillId = (Guid?)null,
                ReceiptId = (Guid?)r.Id,
                TenancyId = (Guid?)null,
                PropertyId = r.PropertyId,
                PropertyName = r.PropertyName,
                UnitNumber = r.UnitNumber,
                TenantName = r.TenantName,
                TenantEmail = r.TenantEmail,
                Title = $"Rent Payment — {r.ReceiptNumber}",
                Category = "Rent",
                PeriodLabel = r.ReceiptNumber,
                Amount = r.Amount,
                Currency = r.Currency,
                PaidAtUtc = r.PaymentDateUtc,
                PaymentMethod = r.PaymentMethod,
                Reference = r.PaymentReference,
                ReceiptFileName = $"{r.ReceiptNumber}.pdf",
                ReceiptUrl = (string?)null
            });
        }

        var ordered = items
            .OrderByDescending(x => (DateTime)x.GetType().GetProperty("PaidAtUtc")!.GetValue(x)!)
            .ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            FromDate = fromDate,
            ToDate = toDate,
            Count = ordered.Count,
            TotalAmount = total,
            Items = ordered
        }));
    }

    // =========================================================================
    // 3. LANDLORD PORTAL & MOBILE: COMPREHENSIVE PORTFOLIO, BILLS & REPAIRS ANALYTICS
    // =========================================================================

    [HttpGet("landlord/analytics")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetLandlordComprehensiveAnalytics(
        [FromQuery] string period = "6m",
        [FromQuery] DateTime? fromUtc = null,
        [FromQuery] DateTime? toUtc = null,
        [FromQuery] Guid? propertyId = null,
        CancellationToken ct = default)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        string normalizedPeriod = (period ?? "6m").Trim().ToLowerInvariant();
        DateTime? effectiveFrom = null;
        DateTime effectiveTo = toUtc.HasValue
            ? DateTime.SpecifyKind(toUtc.Value, DateTimeKind.Utc).Date.AddDays(1).AddTicks(-1)
            : now;

        string periodLabel;
        switch (normalizedPeriod)
        {
            case "30d":
                effectiveFrom = now.AddDays(-30);
                periodLabel = "Last 30 Days";
                break;
            case "90d":
                effectiveFrom = now.AddDays(-90);
                periodLabel = "Last 90 Days";
                break;
            case "6m":
                effectiveFrom = now.AddMonths(-6);
                periodLabel = "Last 6 Months";
                break;
            case "12m":
                effectiveFrom = now.AddMonths(-12);
                periodLabel = "Last 12 Months";
                break;
            case "ytd":
                effectiveFrom = new DateTime(now.Year, 1, 1, 0, 0, 0, DateTimeKind.Utc);
                periodLabel = $"Year to Date ({now.Year})";
                break;
            case "custom" when fromUtc.HasValue:
                effectiveFrom = DateTime.SpecifyKind(fromUtc.Value, DateTimeKind.Utc).Date;
                periodLabel = $"{effectiveFrom.Value:dd MMM yyyy} – {effectiveTo:dd MMM yyyy}";
                break;
            case "all":
                effectiveFrom = null;
                periodLabel = "All Time";
                break;
            default:
                effectiveFrom = now.AddMonths(-6);
                normalizedPeriod = "6m";
                periodLabel = "Last 6 Months";
                break;
        }

        var allOrgProps = await _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && !p.IsDeleted)
            .OrderBy(p => p.Name)
            .ToListAsync(ct);

        var scopedProps = propertyId.HasValue
            ? allOrgProps.Where(p => p.Id == propertyId.Value).ToList()
            : allOrgProps;
        var scopedPropIds = scopedProps.Select(p => p.Id).ToHashSet();

        // Provision current bills on running tenancies so analytics reflects live scheduled bills
        var runningOrgTenancies = await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.EndDateUtc >= now)
            .ToListAsync(ct);
        await EnsureBillsProvisionedForRunningTenanciesAsync(runningOrgTenancies, now, ct);

        var units = scopedPropIds.Count == 0
            ? new List<OgaLandLord.Domain.Modules.Properties.Unit>()
            : await _db.Units.AsNoTracking()
                .Where(u => u.OrganisationId == orgId && !u.IsDeleted && scopedPropIds.Contains(u.PropertyId))
                .ToListAsync(ct);
        var unitsById = units.ToDictionary(u => u.Id);
        var propsById = scopedProps.ToDictionary(p => p.Id);

        var tenancies = scopedPropIds.Count == 0
            ? new List<OgaLandLord.Domain.Modules.Tenancies.Tenancy>()
            : await _db.Tenancies.AsNoTracking()
                .Where(t => t.OrganisationId == orgId && scopedPropIds.Contains(t.PropertyId))
                .ToListAsync(ct);

        var tenantsById = await _db.Tenants.AsNoTracking()
            .Where(t => t.OrganisationId == orgId)
            .ToDictionaryAsync(t => t.Id, ct);

        var activeTenancies = tenancies
            .Where(t => activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .ToList();
        var occupiedUnitIds = activeTenancies.Select(t => t.UnitId).Distinct().ToHashSet();

        int totalUnits = units.Count;
        int occupiedUnitsCount = units.Count(u => occupiedUnitIds.Contains(u.Id));
        int vacantEnabledCount = units.Count(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled);
        int disabledUnitsCount = units.Count(u => !occupiedUnitIds.Contains(u.Id) && !u.IsEnabled);
        decimal occupancyRatePct = totalUnits > 0
            ? decimal.Round((decimal)occupiedUnitsCount / totalUnits * 100m, 1)
            : 0m;

        decimal contractedAnnualRentRoll = activeTenancies.Sum(t => t.RentAmount);
        decimal vacantPotentialRent = units.Where(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled).Sum(u => u.StandardRentAmount);

        int exp30 = activeTenancies.Count(t => t.EndDateUtc <= now.AddDays(30));
        int exp60 = activeTenancies.Count(t => t.EndDateUtc <= now.AddDays(60));
        int exp90 = activeTenancies.Count(t => t.EndDateUtc <= now.AddDays(90));
        int pastTenanciesCount = Math.Max(0, tenancies.Count - activeTenancies.Count);

        var tenancyIds = tenancies.Select(t => t.Id).ToHashSet();
        var agreements = tenancyIds.Count == 0
            ? new List<OgaLandLord.Domain.Modules.Agreements.Agreement>()
            : await _db.Agreements.AsNoTracking()
                .Include(a => a.Acknowledgements)
                .Where(a => a.OrganisationId == orgId && tenancyIds.Contains(a.TenancyId))
                .ToListAsync(ct);
        int agreementsUploadedCount = agreements.Select(a => a.TenancyId).Distinct().Count();
        int agreementsConfirmedCount = agreements
            .Where(a => a.Acknowledgements.Any(ack => ack.SignerRole == "Tenant"))
            .Select(a => a.TenancyId)
            .Distinct()
            .Count();

        // ---------------------------------------------------------------------
        // A. RENT & ONE-OFF LEASE PAYMENTS (Strictly separate from TenancyBills!)
        // ---------------------------------------------------------------------
        var obligationsQuery = _db.RentObligations.AsNoTracking()
            .Where(o => o.OrganisationId == orgId && scopedPropIds.Contains(o.PropertyId) &&
                        o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed);

        var allScopedObligations = scopedPropIds.Count == 0
            ? new List<RentObligation>()
            : await obligationsQuery.ToListAsync(ct);

        var periodObligations = effectiveFrom.HasValue
            ? allScopedObligations.Where(o =>
                (o.CreatedAtUtc >= effectiveFrom.Value && o.CreatedAtUtc <= effectiveTo) ||
                (o.DueDateUtc >= effectiveFrom.Value && o.DueDateUtc <= effectiveTo)).ToList()
            : allScopedObligations;

        var verifiedRentPayments = scopedPropIds.Count == 0
            ? new List<Payment>()
            : await _db.Payments.AsNoTracking()
                .Where(p => p.OrganisationId == orgId &&
                            p.Purpose == PaymentPurpose.RentalPayment &&
                            p.Status == PaymentStatus.Verified &&
                            !p.IsReversed &&
                            (!p.PropertyId.HasValue || scopedPropIds.Contains(p.PropertyId.Value)) &&
                            (!effectiveFrom.HasValue || (p.PaidAtUtc >= effectiveFrom.Value && p.PaidAtUtc <= effectiveTo)))
                .ToListAsync(ct);

        decimal rentAndOneOffCollected = verifiedRentPayments.Sum(p => p.Amount);
        decimal obligationPaidFallback = periodObligations.Sum(o => o.AmountPaid);
        if (rentAndOneOffCollected == 0m && obligationPaidFallback > 0m)
            rentAndOneOffCollected = obligationPaidFallback;

        decimal outstandingRentArrears = allScopedObligations.Where(o => o.BalanceAmount > 0m).Sum(o => o.BalanceAmount);
        decimal securityDepositsHeld = scopedPropIds.Count == 0
            ? 0m
            : await _db.Deposits.AsNoTracking()
                .Where(d => d.OrganisationId == orgId && scopedPropIds.Contains(d.PropertyId))
                .SumAsync(d => (decimal?)(d.AmountHeld - d.AmountRefunded), ct) ?? 0m;

        int officialReceiptsCount = scopedPropIds.Count == 0
            ? 0
            : await _db.Receipts.AsNoTracking()
                .CountAsync(r => r.OrganisationId == orgId &&
                                 scopedPropIds.Contains(r.PropertyId) &&
                                 !r.IsVoidedByReversal &&
                                 (!effectiveFrom.HasValue || (r.PaymentDateUtc >= effectiveFrom.Value && r.PaymentDateUtc <= effectiveTo)), ct);

        var rentByType = periodObligations
            .GroupBy(o => o.ObligationType.ToString())
            .Select(g => new
            {
                Type = g.Key,
                Count = g.Count(),
                BilledAmount = g.Sum(x => x.TotalAmount),
                PaidAmount = g.Sum(x => x.AmountPaid),
                BalanceAmount = g.Sum(x => x.BalanceAmount)
            })
            .OrderByDescending(x => x.BilledAmount)
            .ToList();

        // ---------------------------------------------------------------------
        // B. TENANT SERVICE & UTILITY BILLS ANALYTICS (TenancyBill ONLY — Excludes Rent & One-Off Fees!)
        // ---------------------------------------------------------------------
        var allScopedBills = scopedPropIds.Count == 0
            ? new List<TenancyBill>()
            : await _db.TenancyBills.AsNoTracking()
                .Where(b => b.OrganisationId == orgId && scopedPropIds.Contains(b.PropertyId))
                .ToListAsync(ct);

        var periodBills = effectiveFrom.HasValue
            ? allScopedBills.Where(b =>
            {
                var refDate = b.ConfirmedAtUtc ?? b.MarkedPaidByTenantAtUtc ?? b.DueDateUtc;
                return (refDate >= effectiveFrom.Value && refDate <= effectiveTo) ||
                       (b.DueDateUtc >= effectiveFrom.Value && b.DueDateUtc <= effectiveTo) ||
                       (b.CreatedAtUtc >= effectiveFrom.Value && b.CreatedAtUtc <= effectiveTo);
            }).ToList()
            : allScopedBills;

        var paidBills = periodBills.Where(b => b.Status == "Paid").ToList();
        var pendingBills = periodBills.Where(b => b.Status == "PendingConfirmation").ToList();
        var disputedBills = periodBills.Where(b => b.Status == "Disputed").ToList();
        var unpaidBills = periodBills.Where(b => b.Status != "Paid" && b.Status != "PendingConfirmation").ToList();
        var overdueBills = periodBills.Where(b => b.Status != "Paid" && b.Status != "PendingConfirmation" && b.DueDateUtc < now).ToList();

        decimal totalBillsAmount = periodBills.Sum(b => b.Amount);
        decimal paidBillsAmount = paidBills.Sum(b => b.Amount);
        decimal pendingBillsAmount = pendingBills.Sum(b => b.Amount);
        decimal unpaidBillsAmount = unpaidBills.Sum(b => b.Amount);
        decimal overdueBillsAmount = overdueBills.Sum(b => b.Amount);
        decimal disputedBillsAmount = disputedBills.Sum(b => b.Amount);

        decimal billsCollectionRatePct = totalBillsAmount > 0m
            ? decimal.Round(paidBillsAmount / totalBillsAmount * 100m, 1)
            : 0m;

        int onTimePaidCount = paidBills.Count(b =>
        {
            var settledAt = b.MarkedPaidByTenantAtUtc ?? b.ConfirmedAtUtc ?? b.UpdatedAtUtc;
            return settledAt.Date <= b.DueDateUtc.Date.AddDays(1);
        });
        decimal onTimeRatePct = paidBills.Count > 0
            ? decimal.Round((decimal)onTimePaidCount / paidBills.Count * 100m, 1)
            : 0m;

        var billsByCategory = periodBills
            .GroupBy(b => string.IsNullOrWhiteSpace(b.Category) ? "ServiceCharge" : b.Category)
            .Select(g => new
            {
                Category = g.Key,
                TotalCount = g.Count(),
                TotalAmount = g.Sum(x => x.Amount),
                PaidAmount = g.Where(x => x.Status == "Paid").Sum(x => x.Amount),
                PendingAmount = g.Where(x => x.Status == "PendingConfirmation").Sum(x => x.Amount),
                UnpaidAmount = g.Where(x => x.Status != "Paid" && x.Status != "PendingConfirmation").Sum(x => x.Amount),
                OverdueAmount = g.Where(x => x.Status != "Paid" && x.Status != "PendingConfirmation" && x.DueDateUtc < now).Sum(x => x.Amount)
            })
            .OrderByDescending(x => x.TotalAmount)
            .ToList();

        var perTenantBillsScorecard = periodBills
            .GroupBy(b => b.TenancyId)
            .Select(g =>
            {
                var sample = g.First();
                var tenant = tenantsById.GetValueOrDefault(sample.TenantId);
                var prop = propsById.GetValueOrDefault(sample.PropertyId);
                var unit = unitsById.GetValueOrDefault(sample.UnitId);
                decimal tTotal = g.Sum(x => x.Amount);
                decimal tPaid = g.Where(x => x.Status == "Paid").Sum(x => x.Amount);
                decimal tPending = g.Where(x => x.Status == "PendingConfirmation").Sum(x => x.Amount);
                decimal tUnpaid = g.Where(x => x.Status != "Paid" && x.Status != "PendingConfirmation").Sum(x => x.Amount);
                int tOverdueCnt = g.Count(x => x.Status != "Paid" && x.Status != "PendingConfirmation" && x.DueDateUtc < now);
                decimal tOverdueAmt = g.Where(x => x.Status != "Paid" && x.Status != "PendingConfirmation" && x.DueDateUtc < now).Sum(x => x.Amount);
                int tDisputedCnt = g.Count(x => x.Status == "Disputed");
                return new
                {
                    TenancyId = g.Key,
                    TenantName = tenant?.FullName ?? "Tenant",
                    PropertyName = prop?.Name ?? "Property",
                    UnitNumber = unit?.UnitNumber ?? "Unit",
                    TotalBillsCount = g.Count(),
                    TotalBilledAmount = tTotal,
                    PaidCount = g.Count(x => x.Status == "Paid"),
                    PaidAmount = tPaid,
                    PendingAmount = tPending,
                    UnpaidAmount = tUnpaid,
                    OverdueCount = tOverdueCnt,
                    OverdueAmount = tOverdueAmt,
                    DisputedCount = tDisputedCnt,
                    CollectionRatePercent = tTotal > 0m ? decimal.Round(tPaid / tTotal * 100m, 1) : 0m
                };
            })
            .OrderByDescending(x => x.OverdueAmount)
            .ThenByDescending(x => x.TotalBilledAmount)
            .ToList();

        // ---------------------------------------------------------------------
        // C. REPAIRS, TURNAROUND & MAINTENANCE COST ANALYTICS
        // ---------------------------------------------------------------------
        var allScopedRepairs = scopedPropIds.Count == 0
            ? new List<MaintenanceRequest>()
            : await _db.MaintenanceRequests.AsNoTracking()
                .Where(m => m.OrganisationId == orgId && scopedPropIds.Contains(m.PropertyId))
                .OrderByDescending(m => m.CreatedAtUtc)
                .ToListAsync(ct);

        var periodRepairs = effectiveFrom.HasValue
            ? allScopedRepairs.Where(m =>
                (m.CreatedAtUtc >= effectiveFrom.Value && m.CreatedAtUtc <= effectiveTo) ||
                (m.ResolvedAtUtc.HasValue && m.ResolvedAtUtc.Value >= effectiveFrom.Value && m.ResolvedAtUtc.Value <= effectiveTo))
                .ToList()
            : allScopedRepairs;

        var periodExpenses = scopedPropIds.Count == 0
            ? new List<Expense>()
            : await _db.Expenses.AsNoTracking()
                .Where(e => e.OrganisationId == orgId &&
                            scopedPropIds.Contains(e.PropertyId) &&
                            (!effectiveFrom.HasValue || (e.IncurredDateUtc >= effectiveFrom.Value && e.IncurredDateUtc <= effectiveTo)))
                .ToListAsync(ct);

        bool IsDoneStatus(MaintenanceStatus s) =>
            s == MaintenanceStatus.Resolved || s == MaintenanceStatus.TenantConfirmation;

        var completedRepairs = periodRepairs.Where(m => IsDoneStatus(m.Status)).ToList();
        var openRepairs = periodRepairs.Where(m => !IsDoneStatus(m.Status)).ToList();
        int assignedRepairsCount = periodRepairs.Count(m => m.Status == MaintenanceStatus.Assigned);
        int inProgressRepairsCount = periodRepairs.Count(m => m.Status == MaintenanceStatus.InProgress);
        int safetyCriticalCount = periodRepairs.Count(m => m.IsSafetyCriticalEscalated && !IsDoneStatus(m.Status));

        int landlordInitiatedCount = periodRepairs.Count(m =>
        {
            var tn = tenantsById.GetValueOrDefault(m.TenantId);
            return m.SubmittedByUserId != Guid.Empty && tn?.UserId != m.SubmittedByUserId;
        });
        int tenantReportedCount = Math.Max(0, periodRepairs.Count - landlordInitiatedCount);

        decimal totalRepairSpend = periodRepairs.Sum(m => m.TotalRecordedCost);
        decimal avgCompletedRepairCost = completedRepairs.Count > 0
            ? decimal.Round(completedRepairs.Sum(m => m.TotalRecordedCost) / completedRepairs.Count, 0)
            : 0m;

        var resolvedDurations = completedRepairs
            .Where(m => m.ResolvedAtUtc.HasValue && m.ResolvedAtUtc.Value >= m.CreatedAtUtc)
            .Select(m => (m.ResolvedAtUtc!.Value - m.CreatedAtUtc).TotalDays)
            .ToList();
        decimal avgResolutionDays = resolvedDurations.Count > 0
            ? decimal.Round((decimal)resolvedDurations.Average(), 1)
            : 0m;

        // Avoid double-counting Expenses that explicitly reference a MaintenanceRequestId
        decimal standaloneExpensesAmount = periodExpenses
            .Where(e => !e.MaintenanceRequestId.HasValue)
            .Sum(e => e.Amount);
        decimal combinedMaintenanceOutflow = totalRepairSpend + standaloneExpensesAmount;

        var repairsByCategory = periodRepairs
            .GroupBy(m => m.Category.ToString())
            .Select(g => new
            {
                Category = g.Key,
                TicketCount = g.Count(),
                CompletedCount = g.Count(x => IsDoneStatus(x.Status)),
                OpenCount = g.Count(x => !IsDoneStatus(x.Status)),
                TotalSpend = g.Sum(x => x.TotalRecordedCost)
            })
            .OrderByDescending(x => x.TotalSpend)
            .ThenByDescending(x => x.TicketCount)
            .ToList();

        var repairsByProperty = scopedProps.Select(p =>
        {
            var pRepairs = periodRepairs.Where(m => m.PropertyId == p.Id).ToList();
            decimal pRepSpend = pRepairs.Sum(m => m.TotalRecordedCost);
            decimal pStandaloneExp = periodExpenses.Where(e => e.PropertyId == p.Id && !e.MaintenanceRequestId.HasValue).Sum(e => e.Amount);
            return new
            {
                PropertyId = p.Id,
                PropertyName = p.Name,
                TicketCount = pRepairs.Count,
                OpenCount = pRepairs.Count(m => !IsDoneStatus(m.Status)),
                CompletedCount = pRepairs.Count(m => IsDoneStatus(m.Status)),
                RepairSpend = pRepSpend,
                LoggedExpenses = pStandaloneExp,
                TotalSpend = pRepSpend + pStandaloneExp
            };
        })
        .OrderByDescending(x => x.TotalSpend)
        .ThenByDescending(x => x.TicketCount)
        .ToList();

        var topRepairs = periodRepairs
            .OrderByDescending(m => m.TotalRecordedCost)
            .ThenByDescending(m => m.CreatedAtUtc)
            .Take(12)
            .Select(m =>
            {
                var prop = propsById.GetValueOrDefault(m.PropertyId);
                var unit = unitsById.GetValueOrDefault(m.UnitId);
                var tn = tenantsById.GetValueOrDefault(m.TenantId);
                string initBy = (m.SubmittedByUserId != Guid.Empty && tn?.UserId != m.SubmittedByUserId)
                    ? "Landlord"
                    : "Tenant";
                return new
                {
                    m.Id,
                    m.TicketNumber,
                    m.Title,
                    Category = m.Category.ToString(),
                    Status = IsDoneStatus(m.Status) ? "Completed" : m.Status.ToString(),
                    InitiatedBy = initBy,
                    PropertyName = prop?.Name ?? "Property",
                    UnitNumber = unit?.UnitNumber ?? "Unit",
                    TenantName = tn?.FullName ?? "Tenant",
                    AssignedTechnician = m.AssignedContractorOrStaffName,
                    m.TotalRecordedCost,
                    m.CreatedAtUtc,
                    m.ResolvedAtUtc
                };
            })
            .ToList();

        // Monthly Trend (last 6 calendar months ending at effectiveTo)
        int trendMonths = normalizedPeriod == "12m" ? 12 : 6;
        var trendBuckets = Enumerable.Range(0, trendMonths)
            .Select(offset =>
            {
                var dt = new DateTime(effectiveTo.Year, effectiveTo.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(-(trendMonths - 1 - offset));
                var nextDt = dt.AddMonths(1);
                var mBillsPaid = allScopedBills
                    .Where(b => b.Status == "Paid")
                    .Where(b =>
                    {
                        var paidDate = b.ConfirmedAtUtc ?? b.MarkedPaidByTenantAtUtc ?? b.DueDateUtc;
                        return paidDate >= dt && paidDate < nextDt;
                    })
                    .Sum(b => b.Amount);
                var mBillsUnpaid = allScopedBills
                    .Where(b => b.Status != "Paid" && b.DueDateUtc >= dt && b.DueDateUtc < nextDt)
                    .Sum(b => b.Amount);
                var mRepairSpend = allScopedRepairs
                    .Where(m =>
                    {
                        var rDate = m.ResolvedAtUtc ?? m.CreatedAtUtc;
                        return rDate >= dt && rDate < nextDt;
                    })
                    .Sum(m => m.TotalRecordedCost);
                var mExpSpend = periodExpenses
                    .Where(e => !e.MaintenanceRequestId.HasValue && e.IncurredDateUtc >= dt && e.IncurredDateUtc < nextDt)
                    .Sum(e => e.Amount);
                int mTickets = allScopedRepairs.Count(m => m.CreatedAtUtc >= dt && m.CreatedAtUtc < nextDt);

                return new
                {
                    MonthKey = dt.ToString("yyyy-MM"),
                    MonthLabel = dt.ToString("MMM yy"),
                    BillsPaidAmount = mBillsPaid,
                    BillsOpenAmount = mBillsUnpaid,
                    RepairSpend = mRepairSpend,
                    ExpenseSpend = mExpSpend,
                    TotalMaintenanceSpend = mRepairSpend + mExpSpend,
                    RepairTicketsCount = mTickets
                };
            })
            .ToList();

        // Property-level holistic breakdown
        var portfolioByProperty = scopedProps.Select(p =>
        {
            var pUnits = units.Where(u => u.PropertyId == p.Id).ToList();
            int pOcc = pUnits.Count(u => occupiedUnitIds.Contains(u.Id));
            int pVac = pUnits.Count(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled);
            decimal pRentRoll = activeTenancies.Where(t => t.PropertyId == p.Id).Sum(t => t.RentAmount);
            decimal pBillsPaid = paidBills.Where(b => b.PropertyId == p.Id).Sum(b => b.Amount);
            decimal pRepCost = periodRepairs.Where(m => m.PropertyId == p.Id).Sum(m => m.TotalRecordedCost) +
                               periodExpenses.Where(e => e.PropertyId == p.Id && !e.MaintenanceRequestId.HasValue).Sum(e => e.Amount);
            return new
            {
                PropertyId = p.Id,
                PropertyName = p.Name,
                Location = $"{p.Neighbourhood}, {p.State}",
                TotalUnits = pUnits.Count,
                OccupiedUnits = pOcc,
                VacantUnits = pVac,
                OccupancyRatePercent = pUnits.Count > 0 ? decimal.Round((decimal)pOcc / pUnits.Count * 100m, 1) : 0m,
                AnnualRentRoll = pRentRoll,
                BillsPaidInPeriod = pBillsPaid,
                RepairAndExpenseSpendInPeriod = pRepCost
            };
        }).ToList();

        // Engagement & Operations counts
        string? propIdStr = propertyId?.ToString();
        int announcementsCount = await _db.Announcements.AsNoTracking()
            .CountAsync(a => a.OrganisationId == orgId &&
                             (propIdStr == null || a.TargetIdsJson == null || a.TargetIdsJson.Contains(propIdStr)) &&
                             (!effectiveFrom.HasValue || (a.CreatedAtUtc >= effectiveFrom.Value && a.CreatedAtUtc <= effectiveTo)), ct);

        int activeConvsCount = await _db.Conversations.AsNoTracking()
            .CountAsync(c => c.OrganisationId == orgId && !c.IsClosed, ct);

        int auditCount = await _db.AuditLogs.AsNoTracking()
            .CountAsync(a => a.OrganisationId == orgId &&
                             (!effectiveFrom.HasValue || (a.CreatedAtUtc >= effectiveFrom.Value && a.CreatedAtUtc <= effectiveTo)), ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Period = new
            {
                PeriodKey = normalizedPeriod,
                PeriodLabel = periodLabel,
                FromUtc = effectiveFrom,
                ToUtc = effectiveTo,
                SelectedPropertyId = propertyId,
                Properties = allOrgProps.Select(p => new { p.Id, p.Name }).ToList()
            },
            Portfolio = new
            {
                TotalProperties = scopedProps.Count,
                TotalUnits = totalUnits,
                OccupiedUnits = occupiedUnitsCount,
                VacantEnabledUnits = vacantEnabledCount,
                DisabledUnits = disabledUnitsCount,
                OccupancyRatePercent = occupancyRatePct,
                ContractedAnnualRentRoll = contractedAnnualRentRoll,
                VacantAnnualPotentialRent = vacantPotentialRent,
                FullOccupancyPotentialRent = contractedAnnualRentRoll + vacantPotentialRent,
                ActiveTenanciesCount = activeTenancies.Count,
                ExpiringIn30DaysCount = exp30,
                ExpiringIn60DaysCount = exp60,
                ExpiringIn90DaysCount = exp90,
                PastTenanciesCount = pastTenanciesCount,
                AgreementsUploadedCount = agreementsUploadedCount,
                AgreementsConfirmedCount = agreementsConfirmedCount,
                ByProperty = portfolioByProperty
            },
            RentAndOneOff = new
            {
                ScopeNote = "Contracted rent, caution deposits, and initial one-off lease fees (excludes recurring tenant service/utility bills).",
                TotalBilledAmount = periodObligations.Sum(o => o.TotalAmount),
                TotalCollectedAmount = rentAndOneOffCollected,
                OutstandingArrearsAmount = outstandingRentArrears,
                SecurityDepositsHeld = securityDepositsHeld,
                OfficialReceiptsCount = officialReceiptsCount,
                ByType = rentByType
            },
            TenantBills = new
            {
                ScopeNote = "Recurring & periodic service charges and utility bills (security, power/diesel, water, waste, common area) — tracked separately from rent & one-off lease fees.",
                TotalBillsCount = periodBills.Count,
                TotalBilledAmount = totalBillsAmount,
                PaidCount = paidBills.Count,
                PaidAmount = paidBillsAmount,
                PaidByTenantUploadCount = paidBills.Count(b => !b.PaidInitiatedByLandlord),
                PaidMarkedByLandlordCount = paidBills.Count(b => b.PaidInitiatedByLandlord),
                OnTimePaidCount = onTimePaidCount,
                OnTimeRatePercent = onTimeRatePct,
                PendingConfirmationCount = pendingBills.Count,
                PendingConfirmationAmount = pendingBillsAmount,
                UnpaidCount = unpaidBills.Count,
                UnpaidAmount = unpaidBillsAmount,
                OverdueCount = overdueBills.Count,
                OverdueAmount = overdueBillsAmount,
                DisputedCount = disputedBills.Count,
                DisputedAmount = disputedBillsAmount,
                CollectionRatePercent = billsCollectionRatePct,
                ByCategory = billsByCategory,
                PerTenantScorecard = perTenantBillsScorecard
            },
            RepairsAndCosts = new
            {
                TotalTicketsCount = periodRepairs.Count,
                CompletedCount = completedRepairs.Count,
                OpenCount = openRepairs.Count,
                AssignedCount = assignedRepairsCount,
                InProgressCount = inProgressRepairsCount,
                SafetyCriticalCount = safetyCriticalCount,
                CompletionRatePercent = periodRepairs.Count > 0
                    ? decimal.Round((decimal)completedRepairs.Count / periodRepairs.Count * 100m, 1)
                    : 0m,
                LandlordInitiatedCount = landlordInitiatedCount,
                TenantReportedCount = tenantReportedCount,
                TotalRepairSpend = totalRepairSpend,
                AverageCostPerCompletedRepair = avgCompletedRepairCost,
                AverageResolutionDays = avgResolutionDays,
                LoggedPropertyExpenses = standaloneExpensesAmount,
                CombinedMaintenanceOutflow = combinedMaintenanceOutflow,
                ByCategory = repairsByCategory,
                ByProperty = repairsByProperty,
                TopRepairs = topRepairs
            },
            MonthlyTrend = trendBuckets,
            Engagement = new
            {
                AnnouncementsPublishedCount = announcementsCount,
                ActiveConversationsCount = activeConvsCount,
                ActivityTrailActionsCount = auditCount
            }
        }));
    }
}
