using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Marketplace;

public class PropertyListing : BaseEntity
{
    public Guid? OrganisationId { get; set; }
    public Guid? PropertyId { get; set; }
    public Guid? UnitId { get; set; }
    public Guid? AgentId { get; set; }
    public Guid PublishedByUserId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string PropertyRef { get; set; } = string.Empty; // e.g., OGL-RNT-1001 (NPC Property Ref standard)
    public string LettingCategory { get; set; } = "ResidentialRent"; // ResidentialRent, CommercialRent, ShortLet
    public string PropertySubtype { get; set; } = "Standard Flat / Apartment"; // Mini Flat, Self Contain (Studio), Terraced Duplex, Semi-Detached Duplex, Detached Duplex, Penthouse, Office Space, etc.
    public string Description { get; set; } = string.Empty;
    public PropertyType PropertyType { get; set; } = PropertyType.FlatApartment;
    public PropertyCondition Condition { get; set; } = PropertyCondition.Good;
    public FurnishingType Furnishing { get; set; } = FurnishingType.Unfurnished;
    public ListingStatus Status { get; set; } = ListingStatus.Published;
    public string StreetAddress { get; set; } = string.Empty;
    public string? EstateName { get; set; }
    public string Neighbourhood { get; set; } = string.Empty;
    public string CityOrLga { get; set; } = string.Empty;
    public string State { get; set; } = "Lagos";
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public int Bedrooms { get; set; } = 2;
    public int Bathrooms { get; set; } = 2;
    public int Toilets { get; set; } = 3;
    public decimal? FloorAreaSqm { get; set; }
    public decimal? PlotSizeSqm { get; set; }
    public string? FloorLevel { get; set; } // Ground Floor, Upstairs (1st Floor), 2nd Floor+, Penthouse, Entire Building
    public int? TotalFloorsInBuilding { get; set; }
    public int BoysQuartersRooms { get; set; }
    public decimal AskingRent { get; set; } // NUMERIC(18,2)
    public decimal ServiceCharge { get; set; } // NUMERIC(18,2)
    public string? ServiceChargeBreakdown { get; set; }
    public decimal CautionDeposit { get; set; } // NUMERIC(18,2)
    public decimal LegalFeeAmount { get; set; } // NUMERIC(18,2)
    public decimal AgencyFeeAmount { get; set; } // NUMERIC(18,2)
    public decimal TotalInitialPackage { get; set; } // NUMERIC(18,2)
    public int MinimumTenancyMonths { get; set; } = 12;
    public RentFrequency RentFrequency { get; set; } = RentFrequency.Annual;
    public string Currency { get; set; } = "NGN";
    public string? FacilitiesJson { get; set; } // JSONB string[]
    public bool IsServiced { get; set; }
    public bool IsNewlyBuilt { get; set; }
    public bool HasBoysQuarters { get; set; }
    public bool AllRoomsEnSuite { get; set; } = true;
    public bool IsGatedEstate { get; set; } = true;
    public bool HasPrepaidMeter { get; set; } = true;
    public bool HasBoreholeWater { get; set; } = true;
    public bool HasWaterTreatment { get; set; } = true;
    public bool Has24HrSecurity { get; set; }
    public bool HasStandbyGenerator { get; set; }
    public bool HasSolarInverter { get; set; }
    public bool HasFittedKitchen { get; set; } = true;
    public bool HasPopCeiling { get; set; } = true;
    public bool HasSwimmingPool { get; set; }
    public bool HasGym { get; set; }
    public bool HasElevator { get; set; }
    public bool HasCctv { get; set; }
    public bool HasBalcony { get; set; } = true;
    public bool HasFibreInternet { get; set; }
    public bool IsTarredRoadAccess { get; set; } = true;
    public bool IsPetFriendly { get; set; }
    public string? VideoTourUrl { get; set; }
    public int ParkingSpaces { get; set; } = 1;
    public string AttributionType { get; set; } = "DirectLandlord"; // DirectLandlord, VerifiedAgent, AuthorisedPartnerFeed
    public string AttributionName { get; set; } = string.Empty;
    public bool IsVerifiedSource { get; set; } = true;
    public bool AvailabilityConfirmed { get; set; } = true;
    public DateTime LastVerifiedFreshAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime PublishedAtUtc { get; set; } = DateTime.UtcNow;
    public string? PotentialDuplicateSignature { get; set; }
    public bool IsFlaggedPotentialDuplicate { get; set; }
    public string? VerificationWarningsJson { get; set; } // JSONB array of transparent risk/verification indicators
    public Guid? LatestValuationId { get; set; }

    public ICollection<ListingImage> Images { get; set; } = new List<ListingImage>();
    public ICollection<ListingEnquiry> Enquiries { get; set; } = new List<ListingEnquiry>();
    public ICollection<ListingReport> Reports { get; set; } = new List<ListingReport>();
}

public class ListingImage : BaseEntity
{
    public Guid PropertyListingId { get; set; }
    public string Url { get; set; } = string.Empty;
    public string? Caption { get; set; }
    public bool IsCover { get; set; }
    public int SortOrder { get; set; }
}

public class ListingEnquiry : BaseEntity
{
    public Guid PropertyListingId { get; set; }
    public Guid? ProspectiveTenantUserId { get; set; }
    public string EnquirerName { get; set; } = string.Empty;
    public string EnquirerEmail { get; set; } = string.Empty;
    public string EnquirerPhone { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public DateTime? PreferredInspectionDateUtc { get; set; }
    public string Status { get; set; } = "Open"; // Open, Responded, Closed
    public Guid? ConversationId { get; set; }
}

public class ListingReport : BaseEntity
{
    public Guid PropertyListingId { get; set; }
    public Guid? ReporterUserId { get; set; }
    public string ReasonCategory { get; set; } = "AlreadyRented"; // AlreadyRented, InaccuratePrice, Duplicate, UnverifiedAgent, MisleadingPhotos
    public string Details { get; set; } = string.Empty;
    public string Status { get; set; } = "PendingReview"; // PendingReview, ActionTaken, Dismissed
    public Guid? ReviewedByAdminUserId { get; set; }
    public string? ResolutionNote { get; set; }
}

public class Agent : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid? OrganisationId { get; set; }
    public string AgencyName { get; set; } = string.Empty;
    public string? LicenseOrLasreraNumber { get; set; }
    public bool IsVerified { get; set; }
    public DateTime? VerifiedAtUtc { get; set; }
    public bool CanPublishDirectly { get; set; }
}

public class ListingModerationRecord : BaseEntity
{
    public Guid PropertyListingId { get; set; }
    public Guid ModeratorUserId { get; set; }
    public ListingStatus PreviousStatus { get; set; }
    public ListingStatus NewStatus { get; set; }
    public string Notes { get; set; } = string.Empty;
}
