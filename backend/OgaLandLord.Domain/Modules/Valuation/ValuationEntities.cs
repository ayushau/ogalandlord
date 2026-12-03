using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Valuation;

public class ValuationRule : BaseEntity
{
    public string RuleSetName { get; set; } = "Nigeria Default v2.0";
    public string AlgorithmVersion { get; set; } = "OGL-VAL-2.0.0";
    public decimal LowDeviationThresholdPercent { get; set; } = -15.00m; // D < -15% => Low
    public decimal ModerateUpperThresholdPercent { get; set; } = 15.00m; // -15% <= D <= +15% => Moderate
    public decimal HighUpperThresholdPercent { get; set; } = 30.00m;     // +15% < D <= +30% => High; > +30% => VeryHigh
    public int MinimumComparableSampleCount { get; set; } = 3;
    public int HighConfidenceMinSampleCount { get; set; } = 6;
    public int MaxListingFreshnessDays { get; set; } = 120;
    public double SameNeighbourhoodRadiusMeters { get; set; } = 3500;
    public double NearbyExpansionRadiusMeters { get; set; } = 10000;
    public decimal OutlierIqrMultiplier { get; set; } = 1.75m;
    public bool IsActive { get; set; } = true;
}

public class ValuationModel : BaseEntity
{
    public string Version { get; set; } = "OGL-VAL-2.0.0";
    public string Methodology { get; set; } = "Weighted Median Comparable Analysis with IQR Outlier Trimming";
    public bool IsActive { get; set; } = true;
}

public class PropertyValuation : BaseEntity
{
    public Guid? InternalListingId { get; set; }
    public Guid? ExternalListingId { get; set; }
    public Guid? PropertyId { get; set; }
    public Guid? UnitId { get; set; }
    public string SubjectTitle { get; set; } = string.Empty;
    public string State { get; set; } = "Lagos";
    public string CityOrLga { get; set; } = string.Empty;
    public string Neighbourhood { get; set; } = string.Empty;
    public PropertyType PropertyType { get; set; }
    public PropertyCondition Condition { get; set; }
    public FurnishingType Furnishing { get; set; }
    public int Bedrooms { get; set; }
    public int Bathrooms { get; set; }
    public decimal AskingRentAnnualised { get; set; } // NUMERIC(18,2)
    public RentFrequency OriginalRentFrequency { get; set; } = RentFrequency.Annual;
    public decimal OriginalAskingRent { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";

    // Deterministic Benchmark Outputs (SRS §5.4)
    public decimal? BenchmarkMedianRent { get; set; } // NUMERIC(18,2)
    public decimal? EstimatedRangeLow { get; set; } // 25th percentile / lower benchmark
    public decimal? EstimatedRangeHigh { get; set; } // 75th percentile / upper benchmark
    public decimal? MeanComparableRent { get; set; }
    public decimal? PriceDeviationPercent { get; set; } // ((A - B) / B) * 100
    public int ComparableSampleCount { get; set; }
    public int OutliersExcludedCount { get; set; }
    public string BenchmarkLocationScope { get; set; } = string.Empty; // SameEstate, SameNeighbourhood, NearbyCityExpansion
    public PriceClassification Classification { get; set; } = PriceClassification.InsufficientData;
    public ValuationConfidence Confidence { get; set; } = ValuationConfidence.InsufficientData;
    public decimal ConfidenceScore { get; set; } // Transparent deterministic score 0-100
    public DataPriceBasis PriceBasis { get; set; } = DataPriceBasis.AdvertisedAskingRent;
    public string AlgorithmVersion { get; set; } = "OGL-VAL-2.0.0";

    // Grounded Explanation & Missing Info Disclosure
    public string GroundedExplanation { get; set; } = string.Empty;
    public string? NegotiationGuidance { get; set; }
    public string? MissingAttributesJson { get; set; } // JSONB string[]
    public string? MajorPriceFactorsJson { get; set; } // JSONB string[]
    public DateTime AssessedAtUtc { get; set; } = DateTime.UtcNow;

    public ICollection<ValuationComparable> Comparables { get; set; } = new List<ValuationComparable>();
}

public class ValuationComparable : BaseEntity
{
    public Guid PropertyValuationId { get; set; }
    public Guid? ComparableInternalListingId { get; set; }
    public Guid? ComparableExternalListingId { get; set; }
    public Guid? ComparableTenancyId { get; set; } // When verified transaction rent is available
    public string Title { get; set; } = string.Empty;
    public string Neighbourhood { get; set; } = string.Empty;
    public string CityOrLga { get; set; } = string.Empty;
    public PropertyType PropertyType { get; set; }
    public PropertyCondition Condition { get; set; }
    public FurnishingType Furnishing { get; set; }
    public int Bedrooms { get; set; }
    public int Bathrooms { get; set; }
    public decimal AnnualisedRent { get; set; } // NUMERIC(18,2)
    public double? DistanceMeters { get; set; }
    public decimal SimilarityWeight { get; set; } // 0.00 - 1.00
    public string SelectionRationale { get; set; } = string.Empty;
    public string DataSourceName { get; set; } = "Oga-Landlord Marketplace";
    public DataPriceBasis PriceBasis { get; set; } = DataPriceBasis.AdvertisedAskingRent;
    public bool WasExcludedAsOutlier { get; set; }
}

public class LocationBenchmark : BaseEntity
{
    public string State { get; set; } = "Lagos";
    public string CityOrLga { get; set; } = string.Empty;
    public string Neighbourhood { get; set; } = string.Empty;
    public PropertyType PropertyType { get; set; }
    public int Bedrooms { get; set; }
    public decimal MedianAnnualRent { get; set; }
    public decimal LowerQuartileRent { get; set; }
    public decimal UpperQuartileRent { get; set; }
    public int SampleSize { get; set; }
    public DataPriceBasis PriceBasis { get; set; } = DataPriceBasis.AdvertisedAskingRent;
    public DateTime CalculatedAtUtc { get; set; } = DateTime.UtcNow;
}

public class ValuationHistory : BaseEntity
{
    public Guid? InternalListingId { get; set; }
    public Guid PropertyValuationId { get; set; }
    public decimal AskingRent { get; set; }
    public decimal? BenchmarkMedianRent { get; set; }
    public PriceClassification Classification { get; set; }
    public ValuationConfidence Confidence { get; set; }
    public string AlgorithmVersion { get; set; } = string.Empty;
    public DateTime RecordedAtUtc { get; set; } = DateTime.UtcNow;
}

public class MarketDataSnapshot : BaseEntity
{
    public string State { get; set; } = "Lagos";
    public int TotalActiveListings { get; set; }
    public int VerifiedTransactionCount { get; set; }
    public string CoverageSummaryJson { get; set; } = "{}";
}
