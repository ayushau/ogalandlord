using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Properties;

public class Property : SoftDeletableOrgEntity
{
    public string Name { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public PropertyType PropertyType { get; set; } = PropertyType.FlatApartment;
    public string? PropertyTypeLabel { get; set; }
    public PropertyCondition Condition { get; set; } = PropertyCondition.Good;
    public string? ConditionLabel { get; set; }
    public PropertyStatus Status { get; set; } = PropertyStatus.Active;
    public string Description { get; set; } = string.Empty;
    public string StreetAddress { get; set; } = string.Empty;
    public string? EstateOrLandmark { get; set; }
    public string Neighbourhood { get; set; } = string.Empty;
    public string CityOrLga { get; set; } = string.Empty;
    public string State { get; set; } = "Lagos";
    public string Country { get; set; } = "Nigeria";
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public decimal? TotalLandAreaSqm { get; set; }
    public int YearBuilt { get; set; } = 2022;
    public string? OwnershipType { get; set; } = "DirectOwner";
    public string? OwnerDisplayName { get; set; }
    public bool HasBoreholeWater { get; set; } = true;
    public bool Has24HrSecurity { get; set; }
    public bool HasStandbyGenerator { get; set; }
    public int ParkingSpaces { get; set; } = 1;
    public string? ExtraAttributesJson { get; set; }

    public ICollection<Building> Buildings { get; set; } = new List<Building>();
    public ICollection<Unit> Units { get; set; } = new List<Unit>();
    public ICollection<PropertyAmenity> Amenities { get; set; } = new List<PropertyAmenity>();
    public ICollection<PropertyImage> Images { get; set; } = new List<PropertyImage>();
    public ICollection<PropertyDocument> Documents { get; set; } = new List<PropertyDocument>();
}

public class Building : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public string Name { get; set; } = "Main Block";
    public int Floors { get; set; } = 2;
    public string? Notes { get; set; }

    public Property? Property { get; set; }
    public ICollection<Unit> Units { get; set; } = new List<Unit>();
}

public class Unit : SoftDeletableOrgEntity
{
    public Guid PropertyId { get; set; }
    public Guid? BuildingId { get; set; }
    public string UnitNumber { get; set; } = string.Empty; // e.g., Flat 2B
    public PropertyType UnitType { get; set; } = PropertyType.FlatApartment;
    public string? UnitTypeLabel { get; set; }
    public PropertyCondition Condition { get; set; } = PropertyCondition.Good;
    public string? ConditionLabel { get; set; }
    public FurnishingType Furnishing { get; set; } = FurnishingType.Unfurnished;
    public string? FurnishingLabel { get; set; }
    public int Bedrooms { get; set; } = 2;
    public int Bathrooms { get; set; } = 2;
    public int Toilets { get; set; } = 3;
    public decimal? FloorAreaSqm { get; set; }

    // Rent & Core Apartment Charges — NUMERIC(18,2)
    public decimal StandardRentAmount { get; set; }
    public decimal AnnualServiceCharge { get; set; }
    public decimal CautionDepositAmount { get; set; } // Security / Damages deposit
    public decimal LegalFeeAmount { get; set; }
    public decimal AgencyFeeAmount { get; set; }

    public RentFrequency RentFrequency { get; set; } = RentFrequency.Annual;
    public string Currency { get; set; } = "NGN";

    // Operational State & Vacancy Controls
    public bool IsEnabled { get; set; } = true;
    public bool IsMarkedVacant { get; set; }
    public DateTime? VacantDateUtc { get; set; }
    public bool IsAvailableForListing { get; set; } = true;
    public bool AllowSharedOccupancy { get; set; }
    public string? CoverImageUrl { get; set; }

    public Property? Property { get; set; }
    public Building? Building { get; set; }
    public ICollection<UnitAmenity> Amenities { get; set; } = new List<UnitAmenity>();
    public ICollection<UnitOtherCharge> OtherCharges { get; set; } = new List<UnitOtherCharge>();
    public ICollection<UnitBill> Bills { get; set; } = new List<UnitBill>();
}

public class UnitOtherCharge : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public string ChargeName { get; set; } = string.Empty; // e.g., Legal & Agreement, Security/Damages, Caution, Development Levy
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public bool IsRefundable { get; set; }
    public string? Notes { get; set; }

    public Unit? Unit { get; set; }
}

public class UnitBill : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public string BillName { get; set; } = string.Empty; // e.g., Water, Estate Security, Waste (LAWMA)
    public string Category { get; set; } = "General";    // Water, Security, Waste, Power, Cleaning, Internet, General
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public RentFrequency Cycle { get; set; } = RentFrequency.Monthly; // Monthly, Quarterly, Biannual, Annual
    public bool IsMandatory { get; set; } = true;
    public bool IsActive { get; set; } = true;
    public string? Notes { get; set; }

    public Unit? Unit { get; set; }
}

public class PropertyAmenity : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Category { get; set; } = "General";
}

public class UnitAmenity : OrgScopedEntity
{
    public Guid UnitId { get; set; }
    public string Name { get; set; } = string.Empty;
}

public class PropertyImage : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public Guid? UnitId { get; set; }
    public Guid? StorageFileId { get; set; }
    public string Url { get; set; } = string.Empty;
    public string? Caption { get; set; }
    public bool IsPrimary { get; set; }
    public int SortOrder { get; set; }
}

public class PropertyDocument : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public Guid? StorageFileId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string DocumentCategory { get; set; } = "ManagementAuthority";
    public string FileUrl { get; set; } = string.Empty;
    public bool IsPrivate { get; set; } = true;
}
