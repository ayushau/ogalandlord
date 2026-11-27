using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Discovery;

public class ListingSource : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public ConnectorType ConnectorType { get; set; }
    public string PermissionStatus { get; set; } = "ApprovedAuthorised"; // ApprovedAuthorised, PendingReview, Revoked
    public string LicenseReference { get; set; } = string.Empty;
    public string AttributionRequirement { get; set; } = string.Empty;
    public int RetentionDaysLimit { get; set; } = 90;
    public int RateLimitRequestsPerMinute { get; set; } = 60;
    public bool IsRealtimeVerified { get; set; }
    public bool IsEnabled { get; set; } = true;
}

public class SourceConnector : BaseEntity
{
    public Guid ListingSourceId { get; set; }
    public string ConnectorImplementationKey { get; set; } = string.Empty; // InternalMarketplace, PartnerJsonFeed, ApprovedUserLink
    public string? EndpointOrFeedPath { get; set; }
    public ConnectorHealthStatus HealthStatus { get; set; } = ConnectorHealthStatus.Healthy;
    public DateTime? LastSuccessfulSyncAtUtc { get; set; }
    public DateTime? LastFailureAtUtc { get; set; }
    public string? LastErrorMessage { get; set; }
    public int ConsecutiveFailures { get; set; }
    public bool IsDisabled { get; set; }
    public bool ExtractionEnabled { get; set; } = true;
    public string ExtractionMode { get; set; } = "ApprovedPortalFeed"; // ApprovedPortalFeed, PartnerJsonApi, PublicRssXmlFeed, StructuredCatalogSync
    public int SyncIntervalMinutes { get; set; } = 360;
    public int MaxRecordsPerSync { get; set; } = 50;
    public string TargetStatesCsv { get; set; } = "All 36 States + FCT";
    public int TotalRecordsExtracted { get; set; }

    public ListingSource? Source { get; set; }
}

public class ExternalListing : BaseEntity
{
    public Guid ListingSourceId { get; set; }
    public string ExternalRecordId { get; set; } = string.Empty;
    public string SourceUrl { get; set; } = string.Empty;
    public string AttributionText { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string RawDescriptionUntrusted { get; set; } = string.Empty; // Treated strictly as untrusted input per SRS §6.3
    public PropertyType PropertyType { get; set; } = PropertyType.FlatApartment;
    public PropertyCondition Condition { get; set; } = PropertyCondition.Good;
    public FurnishingType Furnishing { get; set; } = FurnishingType.Unfurnished;
    public string? EstateName { get; set; }
    public string Neighbourhood { get; set; } = string.Empty;
    public string CityOrLga { get; set; } = string.Empty;
    public string State { get; set; } = "Lagos";
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public int Bedrooms { get; set; }
    public int Bathrooms { get; set; }
    public decimal? FloorAreaSqm { get; set; }
    public decimal AskingRent { get; set; } // NUMERIC(18,2)
    public RentFrequency RentFrequency { get; set; } = RentFrequency.Annual;
    public string Currency { get; set; } = "NGN";
    public string? FacilitiesJson { get; set; }
    public string? CoverImageUrl { get; set; }
    public string? MediaUrlsJson { get; set; }
    public DateTime RetrievedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime ExpiresRetentionAtUtc { get; set; } = DateTime.UtcNow.AddDays(90);
    public bool IsActive { get; set; } = true;
}

public class ListingSourceSnapshot : BaseEntity
{
    public Guid ListingSourceId { get; set; }
    public int RecordsRetrieved { get; set; }
    public int RecordsNormalised { get; set; }
    public int DuplicatesDetected { get; set; }
    public string Summary { get; set; } = string.Empty;
}

public class ListingDuplicate : BaseEntity
{
    public Guid PrimaryListingId { get; set; }
    public Guid? DuplicateInternalListingId { get; set; }
    public Guid? DuplicateExternalListingId { get; set; }
    public decimal SimilarityScore { get; set; }
    public string DetectionReason { get; set; } = string.Empty;
    public string ReviewStatus { get; set; } = "Flagged"; // Flagged, ConfirmedDuplicate, Distinct
}

public class DiscoveryRun : BaseEntity
{
    public Guid HouseHuntingRequestId { get; set; }
    public Guid TriggeredByUserId { get; set; }
    public string TriggerMode { get; set; } = "ScheduledDaily"; // ScheduledDaily, ManualEntitlementRun
    public DateTime StartedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? CompletedAtUtc { get; set; }
    public int InternalCandidatesScanned { get; set; }
    public int ExternalCandidatesScanned { get; set; }
    public int NewMatchesSaved { get; set; }
    public string Status { get; set; } = "Completed";
}

public class DiscoveryRunItem : BaseEntity
{
    public Guid DiscoveryRunId { get; set; }
    public Guid? InternalListingId { get; set; }
    public Guid? ExternalListingId { get; set; }
    public bool PassedHardFilters { get; set; }
    public string FilterOutcomeReason { get; set; } = string.Empty;
}
