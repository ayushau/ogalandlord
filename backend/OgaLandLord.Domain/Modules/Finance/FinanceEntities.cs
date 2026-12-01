using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Finance;

public class RentSchedule : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid TenantId { get; set; }
    public RentFrequency Frequency { get; set; } = RentFrequency.Annual;
    public decimal BaseAmount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public DateTime StartDateUtc { get; set; }
    public DateTime NextDueDateUtc { get; set; }
    public bool IsActive { get; set; } = true;
}

public class RentObligation : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public Guid? RentScheduleId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid TenantId { get; set; }
    public ObligationType ObligationType { get; set; } = ObligationType.Rent;
    public string Title { get; set; } = string.Empty; // e.g., "2026/2027 Annual Rent"
    public DateTime PeriodStartUtc { get; set; }
    public DateTime PeriodEndUtc { get; set; }
    public DateTime DueDateUtc { get; set; }
    public decimal TotalAmount { get; set; } // NUMERIC(18,2)
    public decimal AmountPaid { get; set; } // NUMERIC(18,2)
    public decimal BalanceAmount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public ObligationStatus Status { get; set; } = ObligationStatus.Pending;
}

public class Payment : BaseEntity
{
    public Guid? OrganisationId { get; set; } // Set for Rental & LandlordSubscription; null for ProspectiveTenant HouseHuntingFee
    public Guid PayerUserId { get; set; }
    public Guid? TenancyId { get; set; }
    public Guid? PropertyId { get; set; }
    public Guid? UnitId { get; set; }
    public Guid? TenantId { get; set; }
    public PaymentPurpose Purpose { get; set; } = PaymentPurpose.RentalPayment;
    public PaymentSourceType SourceType { get; set; } = PaymentSourceType.GatewayVerified;
    public PaymentStatus Status { get; set; } = PaymentStatus.Initiated;
    public string Provider { get; set; } = "Paystack"; // Paystack, Flutterwave, ManualLedger
    public string PaymentMethod { get; set; } = "Card/Transfer";
    public string PaymentReference { get; set; } = string.Empty; // Unique idempotency key
    public string? IdempotencyKey { get; set; } // Optional client initiation idempotency token
    public string? ProviderTransactionId { get; set; }
    public string ApplicationMode { get; set; } = "TEST"; // TEST | LIVE (resolved server-side at initiation)
    public string ActualProviderMode { get; set; } = "TEST"; // TEST | LIVE (never represent TEST as LIVE!)
    public bool IsFallbackToTest { get; set; }
    public string? FallbackReason { get; set; }
    public string FulfilmentStatus { get; set; } = "Pending"; // Pending, Fulfilled, TestFulfilled, TestOnlyNoLiveEntitlement, Failed, NotApplicable, Reversed
    public DateTime? FulfilledAtUtc { get; set; }
    public string ClientPlatform { get; set; } = "Web"; // Web | Android | iOS
    public string? CheckoutUrl { get; set; }
    public string? FailureReason { get; set; }
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public decimal AllocatedAmount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public DateTime PaidAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? VerifiedAtUtc { get; set; }
    public Guid? RecordedByUserId { get; set; }
    public string? Notes { get; set; }
    public bool IsReversed { get; set; }
    public Guid? ReversalTransactionId { get; set; }
}

public class PaymentAllocation : OrgScopedEntity
{
    public Guid PaymentId { get; set; }
    public Guid RentObligationId { get; set; }
    public decimal AllocatedAmount { get; set; } // NUMERIC(18,2)
    public bool IsReversed { get; set; }
    public DateTime? ReversedAtUtc { get; set; }
}

/// <summary>
/// Strictly append-only immutable financial ledger record (SRS §4.8 & §7.3).
/// Corrections create new ReversalAdjustment rows rather than mutating prior rows.
/// </summary>
public class FinancialTransaction : BaseEntity
{
    public Guid? OrganisationId { get; set; }
    public Guid? PropertyId { get; set; }
    public Guid? TenancyId { get; set; }
    public Guid? PaymentId { get; set; }
    public Guid? ReferenceTransactionId { get; set; } // Points to original tx when reversing/adjusting
    public TransactionLedgerType LedgerType { get; set; }
    public PaymentPurpose Purpose { get; set; } = PaymentPurpose.RentalPayment;
    public decimal Amount { get; set; } // NUMERIC(18,2) - signed or directional via IsCredit
    public bool IsCredit { get; set; }
    public string Currency { get; set; } = "NGN";
    public string Description { get; set; } = string.Empty;
    public Guid ActorUserId { get; set; }
}

public class Receipt : OrgScopedEntity
{
    public string ReceiptNumber { get; set; } = string.Empty;
    public Guid PaymentId { get; set; }
    public Guid? RentObligationId { get; set; }
    public Guid TenantId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public DateTime PaymentDateUtc { get; set; }
    public string PaymentMethod { get; set; } = string.Empty;
    public string PaymentReference { get; set; } = string.Empty;
    public PaymentSourceType VerificationSource { get; set; }
    public bool IsVoidedByReversal { get; set; }
}

public class Deposit : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public Guid TenantId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public decimal AmountHeld { get; set; } // NUMERIC(18,2)
    public decimal AmountRefunded { get; set; } // NUMERIC(18,2)
    public decimal DeductionsAmount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public string Status { get; set; } = "Held"; // Held, PartiallyRefunded, Refunded
    public string? DeductionNotes { get; set; }
}

public class Refund : BaseEntity
{
    public Guid? OrganisationId { get; set; }
    public Guid? DepositId { get; set; }
    public Guid? PaymentId { get; set; }
    public Guid RecipientUserId { get; set; }
    public PaymentPurpose Purpose { get; set; } = PaymentPurpose.RentalPayment;
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public string Reason { get; set; } = string.Empty;
    public string Status { get; set; } = "Completed";
    public Guid ApprovedByUserId { get; set; }
}

public class Expense : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public Guid? UnitId { get; set; }
    public Guid? MaintenanceRequestId { get; set; }
    public string Category { get; set; } = "Maintenance"; // Maintenance, Diesel/Power, Security, Waste, Legal, Tax, Agency
    public string VendorName { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public DateTime IncurredDateUtc { get; set; } = DateTime.UtcNow;
    public Guid RecordedByUserId { get; set; }
}

public class PaymentReconciliation : BaseEntity
{
    public string Provider { get; set; } = "Paystack";
    public string PaymentReference { get; set; } = string.Empty;
    public string EventId { get; set; } = string.Empty; // Idempotent webhook event ID
    public string ActualProviderMode { get; set; } = "TEST"; // TEST | LIVE
    public decimal ExpectedAmount { get; set; }
    public decimal ProviderReportedAmount { get; set; }
    public string Currency { get; set; } = "NGN";
    public bool SignatureValid { get; set; }
    public bool IsMatched { get; set; }
    public string DiscrepancyNote { get; set; } = string.Empty;
}

/// <summary>
/// Tracks upcoming and overdue off-platform service charges & recurring apartment bills per running tenancy,
/// supporting tenant multi-bill receipt upload, landlord confirmation/direct-paid initiation, and chat+email disputes.
/// </summary>
public class TenancyBill : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid TenantId { get; set; }
    public Guid? UnitBillId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Category { get; set; } = "ServiceCharge"; // ServiceCharge, Water, Security, Waste, Power, Cleaning, Internet, General
    public string BillingCycle { get; set; } = "Monthly";   // Monthly, Quarterly, Biannual, Annual, OneOff
    public string PeriodLabel { get; set; } = string.Empty;
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public DateTime DueDateUtc { get; set; }
    public string Status { get; set; } = "Unpaid"; // Unpaid, PendingConfirmation, Disputed, Paid

    // Tenant payment proof submission
    public Guid? SubmissionBatchId { get; set; }
    public Guid? ReceiptStoredFileId { get; set; }
    public string? ReceiptObjectKey { get; set; }
    public string? ReceiptFileName { get; set; }
    public string? ReceiptContentType { get; set; }
    public string? TenantPaymentNote { get; set; }
    public DateTime? MarkedPaidByTenantAtUtc { get; set; }
    public Guid? MarkedPaidByUserId { get; set; }

    // Landlord confirmation or direct "Paid" initiation
    public DateTime? ConfirmedAtUtc { get; set; }
    public Guid? ConfirmedByUserId { get; set; }
    public string? ConfirmationNote { get; set; }
    public bool PaidInitiatedByLandlord { get; set; }

    // Landlord dispute review
    public string? DisputeComment { get; set; }
    public DateTime? DisputedAtUtc { get; set; }
    public Guid? DisputedByUserId { get; set; }
}
