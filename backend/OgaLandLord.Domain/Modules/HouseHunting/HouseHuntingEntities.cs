using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.HouseHunting;

public class HouseHuntingFeeConfig : BaseEntity
{
    public string PackageName { get; set; } = "Standard Nigeria-Wide AI House-Hunting Pass";
    public decimal UniformFeeAmount { get; set; } = 15000.00m; // NUMERIC(18,2) — uniform regardless of rent/location/bedrooms!
    public string Currency { get; set; } = "NGN";
    public int ValidityDays { get; set; } = 30;
    public int IncludedActiveRequests { get; set; } = 1;
    public int DailyDiscoveryRunsPerDay { get; set; } = 1;
    public int MaxMatchesPerDiscovery { get; set; } = 25;
    public int MaxAiComparisons { get; set; } = 30;
    public decimal? PromotionalFeeAmount { get; set; }
    public bool IsPromotionalActive { get; set; }
    public bool IsActive { get; set; } = true;
}

public class HouseHuntingPurchase : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid FeeConfigId { get; set; }
    public Guid? PaymentId { get; set; }
    public string PaymentReference { get; set; } = string.Empty;
    public decimal AmountPaid { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public PaymentStatus PaymentStatus { get; set; } = PaymentStatus.Initiated;
    public DateTime? VerifiedAtUtc { get; set; }
}

public class HouseHuntingEntitlement : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid PurchaseId { get; set; }
    public DateTime StartsAtUtc { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public int AllowedActiveRequests { get; set; } = 1;
    public int AllowedAiComparisons { get; set; } = 30;
    public int UsedAiComparisons { get; set; }
    public int MaxResultsPerRun { get; set; } = 25;
    public bool IsActive { get; set; } = true;
    public bool IsCancelledOrRefunded { get; set; }
}

public class HouseHuntingRequest : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid? EntitlementId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? NaturalLanguagePrompt { get; set; }
    public HouseHuntingRequestStatus Status { get; set; } = HouseHuntingRequestStatus.Draft;
    public DateTime? LastDiscoveryRunAtUtc { get; set; }
    public DateTime? NextScheduledDiscoveryAtUtc { get; set; }
    public string NotificationFrequency { get; set; } = "DailyDigest";

    public HouseHuntingCriteria? Criteria { get; set; }
    public ICollection<HouseHuntingLocation> PreferredLocations { get; set; } = new List<HouseHuntingLocation>();
    public ICollection<HouseHuntingAmenity> RequiredAmenities { get; set; } = new List<HouseHuntingAmenity>();
    public ICollection<HouseHuntingMatch> Matches { get; set; } = new List<HouseHuntingMatch>();
}

public class HouseHuntingCriteria : BaseEntity
{
    public Guid HouseHuntingRequestId { get; set; }
    public string? LettingCategory { get; set; } // ResidentialRent, CommercialRent, ShortLet
    public PropertyType? PropertyType { get; set; }
    public string? PropertySubtype { get; set; }
    public string? Keywords { get; set; }
    public int? MinBedrooms { get; set; }
    public int? MaxBedrooms { get; set; }
    public int? MinBathrooms { get; set; }
    public int? MinToilets { get; set; }
    public int? MinParkingSpaces { get; set; }
    public decimal? MinFloorAreaSqm { get; set; } // NUMERIC(18,2)
    public decimal? MinBudget { get; set; } // NUMERIC(18,2)
    public decimal? MaxBudget { get; set; } // NUMERIC(18,2)
    public decimal? MaxTotalPackage { get; set; } // NUMERIC(18,2)
    public decimal? MaxServiceCharge { get; set; } // NUMERIC(18,2)
    public RentFrequency PreferredFrequency { get; set; } = RentFrequency.Annual;
    public FurnishingType? FurnishingPreference { get; set; }
    public PropertyCondition? MinimumCondition { get; set; }
    public string? FloorLevelPreference { get; set; }
    public int? AddedWithinDays { get; set; }
    public string? MarketedByPreference { get; set; } // DirectLandlord, VerifiedAgent
    public DateTime? TargetMoveInDateUtc { get; set; }
    public bool RequireServiced { get; set; }
    public bool RequireFurnished { get; set; }
    public bool RequireNewlyBuilt { get; set; }
    public bool RequireBoysQuarters { get; set; }
    public bool RequireAllRoomsEnSuite { get; set; }
    public bool RequireGatedEstate { get; set; }
    public bool RequirePrepaidMeter { get; set; }
    public bool Require24HrSecurity { get; set; }
    public bool RequireParking { get; set; }
    public bool RequireConstantWater { get; set; }
    public bool RequireWaterTreatment { get; set; }
    public bool RequireBackupPower { get; set; }
    public bool RequireSolarInverter { get; set; }
    public bool RequireFittedKitchen { get; set; }
    public bool RequireSwimmingPool { get; set; }
    public bool RequireGym { get; set; }
    public bool RequireElevator { get; set; }
    public bool RequireCctv { get; set; }
    public bool RequireVideoTour { get; set; }
    public bool RequirePetFriendly { get; set; }
    public bool RequireVerifiedDirectLandlord { get; set; }
    public string? ClarificationQuestionsJson { get; set; } // JSONB if NL parser spotted missing essentials
}

public class HouseHuntingLocation : BaseEntity
{
    public Guid HouseHuntingRequestId { get; set; }
    public string State { get; set; } = "Lagos";
    public string CityOrLga { get; set; } = string.Empty;
    public string Neighbourhood { get; set; } = string.Empty;
    public int PriorityRank { get; set; } = 1;
}

public class HouseHuntingAmenity : BaseEntity
{
    public Guid HouseHuntingRequestId { get; set; }
    public string AmenityName { get; set; } = string.Empty;
    public bool IsMustHave { get; set; } = true;
}

public class HouseHuntingMatch : BaseEntity
{
    public Guid HouseHuntingRequestId { get; set; }
    public Guid? InternalListingId { get; set; }
    public Guid? ExternalListingId { get; set; }
    public Guid? ValuationId { get; set; }
    public Guid? DiscoveryRunId { get; set; }
    public decimal MatchScore { get; set; } // Deterministic 0-100 score
    public PriceClassification PriceClassification { get; set; } = PriceClassification.InsufficientData;
    public ValuationConfidence ValuationConfidence { get; set; } = ValuationConfidence.InsufficientData;
    public string SourceAttribution { get; set; } = "Oga-Landlord Marketplace";
    public bool AlertSent { get; set; }
    public HouseHuntingActionType? CurrentUserAction { get; set; }
}

public class HouseHuntingAction : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid HouseHuntingRequestId { get; set; }
    public Guid? MatchId { get; set; }
    public Guid? InternalListingId { get; set; }
    public HouseHuntingActionType ActionType { get; set; }
    public string? Notes { get; set; }
}

public class HouseHuntingShortlist : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid? HouseHuntingRequestId { get; set; }
    public Guid PropertyListingId { get; set; }
    public string? PersonalNotes { get; set; }
}
