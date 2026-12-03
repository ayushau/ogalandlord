using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Finance;

namespace OgaLandLord.Application.Modules.Finance;

public class RentalFinanceService
{
    private readonly IAppDbContext _db;
    private readonly IAuditService _audit;
    private readonly INotificationService _notifications;
    private readonly IEmailService? _email;
    private readonly IConfiguration? _config;

    public RentalFinanceService(
        IAppDbContext db,
        IAuditService audit,
        INotificationService notifications,
        IEmailService? email = null,
        IConfiguration? config = null)
    {
        _db = db;
        _audit = audit;
        _notifications = notifications;
        _email = email;
        _config = config;
    }

    private string BuildPortalActionUrl(string relativePath)
    {
        string baseUrl = (_config?["Frontend:WebBaseUrl"] ?? "https://app.ogalandlord.ng").TrimEnd('/');
        return $"{baseUrl}/{relativePath.TrimStart('/')}";
    }

    public async Task<(Payment Payment, Receipt Receipt, List<PaymentAllocation> Allocations)> RecordManualRentalPaymentAsync(
        Guid orgId,
        Guid actorUserId,
        RecordManualPaymentRequest req,
        CancellationToken ct = default)
    {
        if (req.Amount <= 0)
            throw new InvalidOperationException("Payment amount must be strictly greater than zero.");

        // SRS FR-FIN-016: Prevent duplicate payment processing
        bool duplicateRef = await _db.Payments.AnyAsync(p => p.PaymentReference == req.PaymentReference.Trim(), ct);
        if (duplicateRef)
            throw new InvalidOperationException($"Duplicate payment reference '{req.PaymentReference}' rejected.");

        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == req.TenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new InvalidOperationException("Tenancy not found in this organisation.");
        var tenant = await _db.Tenants.FirstAsync(t => t.Id == tenancy.TenantId, ct);

        var roundedAmount = decimal.Round(req.Amount, 2);
        var payment = new Payment
        {
            OrganisationId = orgId,
            PayerUserId = tenant.UserId ?? actorUserId,
            TenancyId = tenancy.Id,
            PropertyId = tenancy.PropertyId,
            UnitId = tenancy.UnitId,
            TenantId = tenant.Id,
            Purpose = PaymentPurpose.RentalPayment,
            SourceType = PaymentSourceType.ManualRecord, // Explicitly distinguished from GatewayVerified!
            Status = PaymentStatus.Verified,
            Provider = "ManualLedger",
            PaymentMethod = req.PaymentMethod,
            PaymentReference = req.PaymentReference.Trim(),
            Amount = roundedAmount,
            PaidAtUtc = DateTime.SpecifyKind(req.PaidAtUtc, DateTimeKind.Utc),
            VerifiedAtUtc = DateTime.UtcNow,
            RecordedByUserId = actorUserId,
            Notes = req.Notes
        };
        _db.Payments.Add(payment);

        _db.FinancialTransactions.Add(new FinancialTransaction
        {
            OrganisationId = orgId,
            PropertyId = tenancy.PropertyId,
            TenancyId = tenancy.Id,
            PaymentId = payment.Id,
            LedgerType = TransactionLedgerType.PaymentReceived,
            Purpose = PaymentPurpose.RentalPayment,
            Amount = roundedAmount,
            IsCredit = true,
            Description = $"Manual rental payment recorded ({req.PaymentReference})",
            ActorUserId = actorUserId
        });

        var allocations = await AllocateRentalPaymentInternalAsync(orgId, payment, req.RentObligationId, actorUserId, ct);
        var receipt = await GenerateReceiptInternalAsync(orgId, payment, allocations.FirstOrDefault()?.RentObligationId, ct);

        _audit.EnqueueAudit("Payment.ManualRecorded", nameof(Payment), payment.Id.ToString(), orgId, actorUserId, new { payment.Amount, payment.PaymentReference });
        _audit.EnqueueOutboxEvent(EventRoutingKeys.RentPaymentRecorded, payment.Id, orgId, actorUserId);

        await _db.SaveChangesAsync(ct);

        if (tenant.UserId.HasValue)
        {
            await _notifications.NotifyUserAsync(
                tenant.UserId.Value, orgId,
                "PaymentReceived",
                "Rent Payment Recorded & Receipt Issued",
                $"A payment of ₦{roundedAmount:N2} ({payment.PaymentReference}) has been recorded on your tenancy. Receipt #{receipt.ReceiptNumber} is ready to download.",
                "A new tenancy payment receipt is available in your Oga-Landlord portal.",
                "/tenant", $"rcp-{receipt.Id}", ct);
        }

        if (_email is not null && !string.IsNullOrWhiteSpace(tenant.Email))
        {
            var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId, ct);
            var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == tenancy.UnitId, ct);

            await _email.SendTemplatedEmailAsync(
                tenant.Email,
                $"Oga-Landlord Official Payment Receipt #{receipt.ReceiptNumber}",
                "payment-receipt.html",
                new Dictionary<string, string>
                {
                    ["RecipientName"] = tenant.FullName,
                    ["ReceiptNumber"] = receipt.ReceiptNumber,
                    ["PaymentDate"] = payment.PaidAtUtc.ToString("dd MMM yyyy HH:mm 'UTC'"),
                    ["FormattedAmount"] = $"₦{payment.Amount:N2}",
                    ["VerificationStatus"] = payment.SourceType.ToString(),
                    ["PaymentPurpose"] = "Rental / Service Charge Payment",
                    ["PropertyAndUnit"] = $"{prop?.Name} — {unit?.UnitNumber}",
                    ["PaymentMethod"] = payment.PaymentMethod,
                    ["PaymentReference"] = payment.PaymentReference,
                    ["ActionUrl"] = BuildPortalActionUrl("/tenant")
                }, ct);
        }

        return (payment, receipt, allocations);
    }

    public async Task<(Payment Payment, Receipt? Receipt)> ConfirmGatewayVerifiedPaymentIdempotentAsync(
        string paymentReference,
        decimal verifiedAmount,
        string currency,
        string providerTxId,
        Guid actorUserId,
        CancellationToken ct = default)
    {
        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.PaymentReference == paymentReference, ct)
                      ?? throw new InvalidOperationException($"Payment reference '{paymentReference}' not found.");

        // Idempotency check (SRS FR-PAY-008)
        if (payment.Status == PaymentStatus.Verified)
        {
            var existingReceipt = payment.OrganisationId.HasValue
                ? await _db.Receipts.FirstOrDefaultAsync(r => r.PaymentId == payment.Id, ct)
                : null;
            return (payment, existingReceipt);
        }

        if (decimal.Round(verifiedAmount, 2) != decimal.Round(payment.Amount, 2) ||
            !string.Equals(currency, payment.Currency, StringComparison.OrdinalIgnoreCase))
        {
            payment.Status = PaymentStatus.Failed;
            payment.FulfilmentStatus = "Failed";
            payment.FailureReason = $"Amount or currency mismatch (expected {payment.Currency} {payment.Amount:N2}, gateway reported {currency} {verifiedAmount:N2}).";
            _audit.LogSecurityEvent("PaymentAmountMismatch", "Critical",
                $"Expected {payment.Currency} {payment.Amount:N2} but gateway reported {currency} {verifiedAmount:N2} for ref {paymentReference}", payment.PayerUserId);
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("Gateway payment amount or currency mismatch.");
        }

        bool isTestTx = !string.Equals(payment.ActualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase);
        payment.ActualProviderMode = isTestTx ? "TEST" : "LIVE";
        payment.Status = PaymentStatus.Verified;
        payment.SourceType = PaymentSourceType.GatewayVerified;
        payment.ProviderTransactionId = providerTxId;
        payment.VerifiedAtUtc = DateTime.UtcNow;
        payment.FailureReason = null;
        payment.UpdatedAtUtc = DateTime.UtcNow;

        string modePrefix = isTestTx ? "[TEST PAYMENT MODE — NO REAL MONEY] " : string.Empty;
        _db.FinancialTransactions.Add(new FinancialTransaction
        {
            OrganisationId = payment.OrganisationId,
            PropertyId = payment.PropertyId,
            TenancyId = payment.TenancyId,
            PaymentId = payment.Id,
            LedgerType = TransactionLedgerType.PaymentReceived,
            Purpose = payment.Purpose,
            Amount = payment.Amount,
            IsCredit = true,
            Description = $"{modePrefix}Gateway-verified {payment.Purpose} via {payment.Provider} ({payment.PaymentReference})",
            ActorUserId = actorUserId
        });

        Receipt? receipt = null;
        if (payment.Purpose == PaymentPurpose.RentalPayment && payment.OrganisationId.HasValue && payment.TenancyId.HasValue)
        {
            var allocations = await AllocateRentalPaymentInternalAsync(payment.OrganisationId.Value, payment, null, actorUserId, ct);
            receipt = await GenerateReceiptInternalAsync(payment.OrganisationId.Value, payment, allocations.FirstOrDefault()?.RentObligationId, ct);
            _audit.EnqueueOutboxEvent(EventRoutingKeys.RentPaymentVerified, payment.Id, payment.OrganisationId, actorUserId);
        }

        _audit.EnqueueAudit("Payment.GatewayVerified", nameof(Payment), payment.Id.ToString(), payment.OrganisationId, actorUserId);
        await _db.SaveChangesAsync(ct);

        if (_email is not null)
        {
            var payer = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == payment.PayerUserId, ct);
            var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == payment.PayerUserId, ct);
            if (payer is not null && !string.IsNullOrWhiteSpace(payer.Email))
            {
                string propSummary = payment.Purpose == PaymentPurpose.HouseHuntingFee
                    ? "Nigeria-Wide Uniform AI House-Hunting Pass"
                    : payment.Purpose == PaymentPurpose.LandlordSubscription
                        ? "Oga-Landlord Landlord SaaS Subscription"
                        : "Tenancy Rental / Service Charge Payment";

                if (payment.PropertyId.HasValue)
                {
                    var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == payment.PropertyId.Value, ct);
                    var unit = payment.UnitId.HasValue ? await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == payment.UnitId.Value, ct) : null;
                    propSummary = $"{prop?.Name} — {unit?.UnitNumber}";
                }

                await _email.SendTemplatedEmailAsync(
                    payer.Email,
                    $"Oga-Landlord Official Receipt — {receipt?.ReceiptNumber ?? payment.PaymentReference}",
                    "payment-receipt.html",
                    new Dictionary<string, string>
                    {
                        ["RecipientName"] = profile is not null ? $"{profile.FirstName} {profile.LastName}" : payer.Email,
                        ["ReceiptNumber"] = receipt?.ReceiptNumber ?? payment.PaymentReference,
                        ["PaymentDate"] = (payment.VerifiedAtUtc ?? DateTime.UtcNow).ToString("dd MMM yyyy HH:mm 'UTC'"),
                        ["FormattedAmount"] = $"₦{payment.Amount:N2}",
                        ["VerificationStatus"] = "GatewayVerified",
                        ["PaymentPurpose"] = payment.Purpose.ToString(),
                        ["PropertyAndUnit"] = propSummary,
                        ["PaymentMethod"] = payment.PaymentMethod,
                        ["PaymentReference"] = payment.PaymentReference,
                        ["ActionUrl"] = BuildPortalActionUrl("/tenant")
                    }, ct);
            }
        }

        return (payment, receipt);
    }

    private async Task<List<PaymentAllocation>> AllocateRentalPaymentInternalAsync(
        Guid orgId,
        Payment payment,
        Guid? preferredObligationId,
        Guid actorUserId,
        CancellationToken ct)
    {
        var allocations = new List<PaymentAllocation>();
        if (!payment.TenancyId.HasValue) return allocations;

        var openObligations = await _db.RentObligations
            .Where(o => o.OrganisationId == orgId
                        && o.TenancyId == payment.TenancyId.Value
                        && o.BalanceAmount > 0m
                        && o.Status != ObligationStatus.Waived
                        && o.Status != ObligationStatus.Reversed)
            .OrderByDescending(o => preferredObligationId.HasValue && o.Id == preferredObligationId.Value)
            .ThenBy(o => o.DueDateUtc)
            .ToListAsync(ct);

        decimal remaining = payment.Amount - payment.AllocatedAmount;
        foreach (var ob in openObligations)
        {
            if (remaining <= 0m) break;
            decimal toAllocate = Math.Min(remaining, ob.BalanceAmount);
            toAllocate = decimal.Round(toAllocate, 2);

            ob.AmountPaid = decimal.Round(ob.AmountPaid + toAllocate, 2);
            ob.BalanceAmount = decimal.Round(ob.TotalAmount - ob.AmountPaid, 2);
            ob.Status = ob.BalanceAmount <= 0m ? ObligationStatus.Paid : ObligationStatus.PartiallyPaid;
            ob.UpdatedAtUtc = DateTime.UtcNow;

            var alloc = new PaymentAllocation
            {
                OrganisationId = orgId,
                PaymentId = payment.Id,
                RentObligationId = ob.Id,
                AllocatedAmount = toAllocate
            };
            _db.PaymentAllocations.Add(alloc);
            allocations.Add(alloc);

            _db.FinancialTransactions.Add(new FinancialTransaction
            {
                OrganisationId = orgId,
                PropertyId = payment.PropertyId,
                TenancyId = payment.TenancyId,
                PaymentId = payment.Id,
                LedgerType = TransactionLedgerType.PaymentAllocated,
                Purpose = PaymentPurpose.RentalPayment,
                Amount = toAllocate,
                IsCredit = true,
                Description = $"Allocated ₦{toAllocate:N2} to obligation '{ob.Title}'",
                ActorUserId = actorUserId
            });

            remaining = decimal.Round(remaining - toAllocate, 2);
            payment.AllocatedAmount = decimal.Round(payment.AllocatedAmount + toAllocate, 2);
        }

        return allocations;
    }

    private async Task<Receipt> GenerateReceiptInternalAsync(
        Guid orgId,
        Payment payment,
        Guid? obligationId,
        CancellationToken ct)
    {
        var orgSettings = await _db.OrganisationSettings.AsNoTracking()
            .FirstOrDefaultAsync(s => s.OrganisationId == orgId, ct);
        string prefix = orgSettings?.ReceiptPrefix ?? "OGL-RCP";
        string receiptNo = $"{prefix}-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}";

        var receipt = new Receipt
        {
            OrganisationId = orgId,
            ReceiptNumber = receiptNo,
            PaymentId = payment.Id,
            RentObligationId = obligationId,
            TenantId = payment.TenantId ?? Guid.Empty,
            PropertyId = payment.PropertyId ?? Guid.Empty,
            UnitId = payment.UnitId ?? Guid.Empty,
            Amount = payment.Amount,
            Currency = payment.Currency,
            PaymentDateUtc = payment.PaidAtUtc,
            PaymentMethod = payment.PaymentMethod,
            PaymentReference = payment.PaymentReference,
            VerificationSource = payment.SourceType
        };
        _db.Receipts.Add(receipt);
        return receipt;
    }

    /// <summary>
    /// Auditable payment reversal (SRS FR-FIN-013): NEVER deletes or overwrites prior FinancialTransaction rows.
    /// Appends a ReversalAdjustment ledger transaction, voids receipt, and restores obligation balances.
    /// </summary>
    public async Task<FinancialTransaction> ReverseRentalPaymentAsync(
        Guid orgId,
        Guid paymentId,
        Guid actorUserId,
        string reason,
        CancellationToken ct = default)
    {
        var payment = await _db.Payments.FirstOrDefaultAsync(p => p.Id == paymentId && p.OrganisationId == orgId, ct)
                      ?? throw new InvalidOperationException("Payment not found.");

        if (payment.IsReversed)
            throw new InvalidOperationException("Payment has already been reversed.");

        var allocations = await _db.PaymentAllocations
            .Where(a => a.PaymentId == payment.Id && !a.IsReversed)
            .ToListAsync(ct);

        foreach (var alloc in allocations)
        {
            alloc.IsReversed = true;
            alloc.ReversedAtUtc = DateTime.UtcNow;

            var ob = await _db.RentObligations.FirstAsync(o => o.Id == alloc.RentObligationId, ct);
            ob.AmountPaid = Math.Max(0m, decimal.Round(ob.AmountPaid - alloc.AllocatedAmount, 2));
            ob.BalanceAmount = decimal.Round(ob.TotalAmount - ob.AmountPaid, 2);
            ob.Status = ob.AmountPaid > 0m ? ObligationStatus.PartiallyPaid :
                        (ob.DueDateUtc < DateTime.UtcNow ? ObligationStatus.Overdue : ObligationStatus.Pending);
            ob.UpdatedAtUtc = DateTime.UtcNow;
        }

        var receipt = await _db.Receipts.FirstOrDefaultAsync(r => r.PaymentId == payment.Id, ct);
        if (receipt is not null)
        {
            receipt.IsVoidedByReversal = true;
            receipt.UpdatedAtUtc = DateTime.UtcNow;
        }

        var originalLedger = await _db.FinancialTransactions.AsNoTracking()
            .FirstOrDefaultAsync(t => t.PaymentId == payment.Id && t.LedgerType == TransactionLedgerType.PaymentReceived, ct);

        var reversalTx = new FinancialTransaction
        {
            OrganisationId = orgId,
            PropertyId = payment.PropertyId,
            TenancyId = payment.TenancyId,
            PaymentId = payment.Id,
            ReferenceTransactionId = originalLedger?.Id,
            LedgerType = TransactionLedgerType.ReversalAdjustment,
            Purpose = payment.Purpose,
            Amount = payment.Amount,
            IsCredit = false,
            Description = $"Auditable reversal of payment {payment.PaymentReference}: {reason}",
            ActorUserId = actorUserId
        };
        _db.FinancialTransactions.Add(reversalTx);

        payment.IsReversed = true;
        payment.Status = PaymentStatus.Reversed;
        payment.ReversalTransactionId = reversalTx.Id;
        payment.UpdatedAtUtc = DateTime.UtcNow;

        _audit.EnqueueAudit("Payment.Reversed", nameof(Payment), payment.Id.ToString(), orgId, actorUserId, new { reason, payment.Amount });
        await _db.SaveChangesAsync(ct);
        return reversalTx;
    }

    public async Task<decimal> CalculateTenancyArrearsAsync(Guid orgId, Guid tenancyId, DateTime? asOfUtc = null, CancellationToken ct = default)
    {
        var now = asOfUtc ?? DateTime.UtcNow;
        var obligations = await _db.RentObligations.AsNoTracking()
            .Where(o => o.OrganisationId == orgId
                        && o.TenancyId == tenancyId
                        && o.DueDateUtc < now
                        && o.BalanceAmount > 0m
                        && o.Status != ObligationStatus.Waived
                        && o.Status != ObligationStatus.Reversed)
            .Select(o => o.BalanceAmount)
            .ToListAsync(ct);

        return decimal.Round(obligations.Sum(), 2);
    }
}
