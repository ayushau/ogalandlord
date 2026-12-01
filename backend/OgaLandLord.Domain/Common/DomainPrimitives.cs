namespace OgaLandLord.Domain.Common;

public abstract class BaseEntity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}

public interface IOrganisationScoped
{
    Guid OrganisationId { get; set; }
}

public abstract class OrgScopedEntity : BaseEntity, IOrganisationScoped
{
    public Guid OrganisationId { get; set; }
}

public abstract class SoftDeletableOrgEntity : OrgScopedEntity
{
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAtUtc { get; set; }
}

public enum SystemRole
{
    PlatformAdministrator = 1,
    SupportAdministrator = 2,
    OrganisationOwner = 3,
    OrganisationAdministrator = 4,
    PropertyManager = 5,
    FinanceOfficer = 6,
    MaintenanceOfficer = 7,
    PropertyAgent = 8,
    Tenant = 9,
    ProspectiveTenant = 10
}

public enum PropertyType
{
    FlatApartment = 1,
    Duplex = 2,
    DetachedHouse = 3,
    SemiDetachedHouse = 4,
    Bungalow = 5,
    Mansion = 6,
    Shop = 7,
    Office = 8,
    Warehouse = 9,
    CommercialPremises = 10,
    StudioSelfContain = 11,
    ServicedApartment = 12,
    Other = 99
}

public enum PropertyCondition
{
    NewlyBuilt = 1,
    Renovated = 2,
    Good = 3,
    Fair = 4,
    NeedsWork = 5,
    LuxuryServiced = 6
}

public enum PropertyStatus
{
    Draft = 1,
    Active = 2,
    UnderMaintenance = 3,
    Archived = 4
}

public enum RentFrequency
{
    Monthly = 1,
    Quarterly = 3,
    Biannual = 6,
    Annual = 12
}

public enum FurnishingType
{
    Unfurnished = 1,
    SemiFurnished = 2,
    FullyFurnished = 3,
    Serviced = 4
}

public enum TenancyStatus
{
    PendingInvitation = 1,
    Active = 2,
    ExpiringSoon = 3,
    Expired = 4,
    Renewed = 5,
    Terminated = 6
}

public enum AgreementStatus
{
    Draft = 1,
    UnderReview = 2,
    Acknowledged = 3,
    Signed = 4,
    Expired = 5,
    Superseded = 6
}

public enum ObligationType
{
    Rent = 1,
    ServiceCharge = 2,
    SecurityDeposit = 3,
    CautionFee = 4,
    AgreementFee = 5,
    Other = 99
}

public enum ObligationStatus
{
    Pending = 1,
    PartiallyPaid = 2,
    Paid = 3,
    Overdue = 4,
    Waived = 5,
    Reversed = 6
}

public enum PaymentSourceType
{
    ManualRecord = 1,
    GatewayVerified = 2
}

public enum PaymentPurpose
{
    RentalPayment = 1,
    LandlordSubscription = 2,
    HouseHuntingFee = 3,
    TenantAiCredits = 4
}

public enum PaymentStatus
{
    Initiated = 1,
    PendingVerification = 2,
    Verified = 3,
    Failed = 4,
    Reversed = 5,
    Refunded = 6,
    Cancelled = 7,
    Abandoned = 8
}

public enum TransactionLedgerType
{
    ObligationCreated = 1,
    PaymentReceived = 2,
    PaymentAllocated = 3,
    DepositReceived = 4,
    DepositRefunded = 5,
    ExpenseRecorded = 6,
    ReversalAdjustment = 7
}

public enum MaintenanceStatus
{
    Submitted = 1,
    UnderReview = 2,
    Assigned = 3,
    InProgress = 4,
    Resolved = 5,
    TenantConfirmation = 6,
    Reopened = 7,
    Disputed = 8
}

public enum MaintenancePriority
{
    Low = 1,
    Medium = 2,
    High = 3,
    SafetyCritical = 4
}

public enum MaintenanceCategory
{
    Plumbing = 1,
    Electrical = 2,
    Structural = 3,
    Roofing = 4,
    HVAC = 5,
    Carpentry = 6,
    Appliance = 7,
    Security = 8,
    WaterSupply = 9,
    PowerGenerator = 10,
    General = 99
}

public enum ConversationType
{
    PrivateLandlordTenant = 1,
    PropertySpecific = 2,
    GroupChatroom = 3,
    StaffCommunication = 4,
    MarketplaceEnquiry = 5,
    PeerTenantChat = 6
}

public enum AnnouncementTargetType
{
    AllTenants = 1,
    SelectedProperties = 2,
    SelectedUnits = 3,
    IndividualTenants = 4
}

public enum NotificationChannel
{
    InApp = 1,
    Push = 2,
    Email = 3,
    Sms = 4,
    WhatsApp = 5
}

public enum ListingStatus
{
    Draft = 1,
    PendingModeration = 2,
    Published = 3,
    Paused = 4,
    Rented = 5,
    Flagged = 6,
    Rejected = 7,
    Expired = 8
}

public enum HouseHuntingRequestStatus
{
    Draft = 1,
    PendingPayment = 2,
    Active = 3,
    Paused = 4,
    Expired = 5,
    Cancelled = 6
}

public enum HouseHuntingActionType
{
    Shortlisted = 1,
    Rejected = 2,
    Interested = 3,
    Contacted = 4,
    AlreadyRented = 5,
    RequestedInfo = 6,
    Shared = 7,
    Reported = 8
}

public enum PriceClassification
{
    Low = 1,
    Moderate = 2,
    High = 3,
    VeryHigh = 4,
    InsufficientData = 5
}

public enum ValuationConfidence
{
    High = 1,
    Medium = 2,
    Low = 3,
    InsufficientData = 4
}

public enum DataPriceBasis
{
    AdvertisedAskingRent = 1,
    VerifiedTransactionRent = 2,
    MixedMarketEvidence = 3
}

public enum ConnectorType
{
    InternalDatabase = 1,
    PartnerApi = 2,
    ApprovedPortalApi = 3,
    LicensedFeed = 4,
    AgencyCsvFeed = 5,
    AgencyXmlFeed = 6,
    AgencyJsonFeed = 7,
    ApprovedUserLink = 8
}

public enum ConnectorHealthStatus
{
    Healthy = 1,
    Degraded = 2,
    Failing = 3,
    Disabled = 4
}
