using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Valuation;

namespace OgaLandLord.Application.Modules.Valuation;

public record ValuationSubjectInput(
    string SubjectTitle,
    string State,
    string CityOrLga,
    string Neighbourhood,
    string? EstateName,
    PropertyType PropertyType,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    int Bedrooms,
    int Bathrooms,
    decimal? FloorAreaSqm,
    decimal AskingRent,
    RentFrequency RentFrequency,
    double? Latitude,
    double? Longitude,
    bool Has24HrSecurity = false,
    bool HasStandbyGenerator = false,
    Guid? InternalListingId = null,
    Guid? ExternalListingId = null,
    Guid? PropertyId = null,
    Guid? UnitId = null);

public record CandidateComparableRecord(
    Guid? InternalListingId,
    Guid? ExternalListingId,
    Guid? TenancyId,
    string Title,
    string State,
    string CityOrLga,
    string Neighbourhood,
    string? EstateName,
    PropertyType PropertyType,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    int Bedrooms,
    int Bathrooms,
    decimal? FloorAreaSqm,
    decimal AnnualisedRent,
    double? Latitude,
    double? Longitude,
    DateTime FreshnessDateUtc,
    string DataSourceName,
    DataPriceBasis PriceBasis);

/// <summary>
/// Deterministic Comparable Selection, Benchmark Calculation, Price Deviation & Confidence Scoring Engine (SRS §5.3–5.6, §22).
/// Never allows AI to invent benchmarks or override classification formulas.
/// </summary>
public class DeterministicValuationEngine
{
    private readonly IAppDbContext _db;

    public DeterministicValuationEngine(IAppDbContext db)
    {
        _db = db;
    }

    public static decimal AnnualiseRent(decimal amount, RentFrequency frequency)
    {
        if (amount <= 0) return 0m;
        return frequency switch
        {
            RentFrequency.Monthly => decimal.Round(amount * 12m, 2),
            RentFrequency.Quarterly => decimal.Round(amount * 4m, 2),
            RentFrequency.Biannual => decimal.Round(amount * 2m, 2),
            RentFrequency.Annual => decimal.Round(amount, 2),
            _ => decimal.Round(amount, 2)
        };
    }

    public static double CalculateDistanceMeters(double lat1, double lon1, double lat2, double lon2)
    {
        const double EarthRadiusMeters = 6371000.0;
        var dLat = DegreesToRadians(lat2 - lat1);
        var dLon = DegreesToRadians(lon2 - lon1);
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(DegreesToRadians(lat1)) * Math.Cos(DegreesToRadians(lat2)) *
                Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        var c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
        return EarthRadiusMeters * c;
    }

    private static double DegreesToRadians(double deg) => deg * (Math.PI / 180.0);

    public static bool ArePropertyTiersCompatible(
        PropertyType subjectType, PropertyCondition subjectCond, FurnishingType subjectFurn,
        PropertyType candType, PropertyCondition candCond, FurnishingType candFurn)
    {
        // PRD §7.5: Never compare an ordinary apartment with a luxury serviced apartment merely because both have two bedrooms.
        bool subjectIsLuxuryServiced = subjectType == PropertyType.ServicedApartment ||
                                       subjectCond == PropertyCondition.LuxuryServiced ||
                                       subjectFurn == FurnishingType.Serviced;

        bool candIsLuxuryServiced = candType == PropertyType.ServicedApartment ||
                                    candCond == PropertyCondition.LuxuryServiced ||
                                    candFurn == FurnishingType.Serviced;

        if (subjectIsLuxuryServiced != candIsLuxuryServiced)
            return false;

        return GetPropertyFamily(subjectType) == GetPropertyFamily(candType);
    }

    private static string GetPropertyFamily(PropertyType type) => type switch
    {
        PropertyType.FlatApartment or PropertyType.ServicedApartment => "Apartment",
        PropertyType.StudioSelfContain => "Studio",
        PropertyType.Duplex or PropertyType.SemiDetachedHouse or PropertyType.DetachedHouse or PropertyType.Bungalow => "House",
        PropertyType.Mansion => "Mansion",
        PropertyType.Shop or PropertyType.Office or PropertyType.Warehouse or PropertyType.CommercialPremises => "Commercial",
        _ => "Other"
    };

    public async Task<PropertyValuation> EvaluateAsync(
        ValuationSubjectInput subject,
        CancellationToken ct = default,
        bool includeExternalMarketSources = true)
    {
        var rule = await _db.ValuationRules.AsNoTracking()
            .Where(r => r.IsActive)
            .OrderByDescending(r => r.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct) ?? new ValuationRule();

        var cutoffUtc = DateTime.UtcNow.AddDays(-rule.MaxListingFreshnessDays);
        var subjectAnnualRent = AnnualiseRent(subject.AskingRent, subject.RentFrequency);

        // Gather candidates from published internal listings, active external authorised feeds (when enabled), and verified tenancies
        var internalCandidates = await _db.PropertyListings.AsNoTracking()
            .Where(l => l.Status == ListingStatus.Published
                        && l.State.ToLower() == subject.State.ToLower()
                        && l.LastVerifiedFreshAtUtc >= cutoffUtc
                        && (subject.InternalListingId == null || l.Id != subject.InternalListingId.Value)
                        && !l.IsFlaggedPotentialDuplicate)
            .Select(l => new CandidateComparableRecord(
                l.Id, null, null,
                l.Title, l.State, l.CityOrLga, l.Neighbourhood, l.EstateName,
                l.PropertyType, l.Condition, l.Furnishing,
                l.Bedrooms, l.Bathrooms, l.FloorAreaSqm,
                l.RentFrequency == RentFrequency.Monthly ? l.AskingRent * 12m :
                l.RentFrequency == RentFrequency.Quarterly ? l.AskingRent * 4m :
                l.RentFrequency == RentFrequency.Biannual ? l.AskingRent * 2m : l.AskingRent,
                l.Latitude, l.Longitude, l.LastVerifiedFreshAtUtc,
                "Oga-Landlord Marketplace", DataPriceBasis.AdvertisedAskingRent))
            .ToListAsync(ct);

        List<CandidateComparableRecord> externalCandidates;
        if (includeExternalMarketSources)
        {
            var activeExternalSourceIds = (await (
                from sc in _db.SourceConnectors.AsNoTracking()
                join src in _db.ListingSources.AsNoTracking() on sc.ListingSourceId equals src.Id
                where !sc.IsDisabled && sc.ExtractionEnabled && src.IsEnabled && src.PermissionStatus == "ApprovedAuthorised"
                select src.Id).Distinct().ToListAsync(ct)).ToHashSet();

            externalCandidates = await _db.ExternalListings.AsNoTracking()
                .Where(e => e.IsActive
                            && activeExternalSourceIds.Contains(e.ListingSourceId)
                            && e.State.ToLower() == subject.State.ToLower()
                            && e.RetrievedAtUtc >= cutoffUtc
                            && (subject.ExternalListingId == null || e.Id != subject.ExternalListingId.Value))
                .Select(e => new CandidateComparableRecord(
                    null, e.Id, null,
                    e.Title, e.State, e.CityOrLga, e.Neighbourhood, e.EstateName,
                    e.PropertyType, e.Condition, e.Furnishing,
                    e.Bedrooms, e.Bathrooms, e.FloorAreaSqm,
                    e.RentFrequency == RentFrequency.Monthly ? e.AskingRent * 12m :
                    e.RentFrequency == RentFrequency.Quarterly ? e.AskingRent * 4m :
                    e.RentFrequency == RentFrequency.Biannual ? e.AskingRent * 2m : e.AskingRent,
                    e.Latitude, e.Longitude, e.RetrievedAtUtc,
                    e.AttributionText, DataPriceBasis.AdvertisedAskingRent))
                .ToListAsync(ct);
        }
        else
        {
            externalCandidates = new List<CandidateComparableRecord>();
        }

        var verifiedTenancyCandidates = await (
            from t in _db.Tenancies.AsNoTracking()
            join u in _db.Units.AsNoTracking() on t.UnitId equals u.Id
            join p in _db.Properties.AsNoTracking() on t.PropertyId equals p.Id
            where (t.Status == TenancyStatus.Active || t.Status == TenancyStatus.ExpiringSoon)
                  && p.State.ToLower() == subject.State.ToLower()
                  && t.StartDateUtc >= DateTime.UtcNow.AddDays(-365)
                  && (subject.UnitId == null || u.Id != subject.UnitId.Value)
            select new CandidateComparableRecord(
                null, null, t.Id,
                $"{u.Bedrooms}-Bed Verified Tenancy ({p.Neighbourhood})",
                p.State, p.CityOrLga, p.Neighbourhood, p.EstateOrLandmark,
                u.UnitType, u.Condition, u.Furnishing,
                u.Bedrooms, u.Bathrooms, u.FloorAreaSqm,
                t.RentFrequency == RentFrequency.Monthly ? t.RentAmount * 12m :
                t.RentFrequency == RentFrequency.Quarterly ? t.RentAmount * 4m :
                t.RentFrequency == RentFrequency.Biannual ? t.RentAmount * 2m : t.RentAmount,
                p.Latitude, p.Longitude, t.StartDateUtc,
                "Oga-Landlord Verified Tenancy Record", DataPriceBasis.VerifiedTransactionRent)
        ).ToListAsync(ct);

        var allCandidates = internalCandidates
            .Concat(externalCandidates)
            .Concat(verifiedTenancyCandidates)
            .Where(c => c.AnnualisedRent > 0)
            .Where(c => ArePropertyTiersCompatible(
                subject.PropertyType, subject.Condition, subject.Furnishing,
                c.PropertyType, c.Condition, c.Furnishing))
            .Where(c => Math.Abs(c.Bedrooms - subject.Bedrooms) <= 1)
            .ToList();

        return ComputeValuationFromCandidates(subject, subjectAnnualRent, allCandidates, rule);
    }

    public PropertyValuation ComputeValuationFromCandidates(
        ValuationSubjectInput subject,
        decimal subjectAnnualRent,
        IReadOnlyList<CandidateComparableRecord> compatibleCandidates,
        ValuationRule rule)
    {
        var missingAttributes = new List<string>();
        if (subject.FloorAreaSqm is null or <= 0) missingAttributes.Add("Floor area (sqm)");
        if (subject.Latitude is null || subject.Longitude is null) missingAttributes.Add("Exact GPS coordinates");
        if (string.IsNullOrWhiteSpace(subject.EstateName)) missingAttributes.Add("Specific estate/street landmark");

        // Tiered Geographical Selection (SRS §5.3: Same estate/neighbourhood -> Nearby city expansion)
        var scoredAll = compatibleCandidates.Select(c =>
        {
            double? dist = (subject.Latitude.HasValue && subject.Longitude.HasValue && c.Latitude.HasValue && c.Longitude.HasValue)
                ? CalculateDistanceMeters(subject.Latitude.Value, subject.Longitude.Value, c.Latitude.Value, c.Longitude.Value)
                : null;

            bool sameEstate = !string.IsNullOrWhiteSpace(subject.EstateName) &&
                              !string.IsNullOrWhiteSpace(c.EstateName) &&
                              string.Equals(subject.EstateName.Trim(), c.EstateName.Trim(), StringComparison.OrdinalIgnoreCase);

            bool sameNeighbourhood = string.Equals(subject.Neighbourhood.Trim(), c.Neighbourhood.Trim(), StringComparison.OrdinalIgnoreCase) ||
                                     (dist.HasValue && dist.Value <= rule.SameNeighbourhoodRadiusMeters);

            bool sameCityOrNearby = string.Equals(subject.CityOrLga.Trim(), c.CityOrLga.Trim(), StringComparison.OrdinalIgnoreCase) ||
                                    (dist.HasValue && dist.Value <= rule.NearbyExpansionRadiusMeters);

            return (Candidate: c, Distance: dist, SameEstate: sameEstate, SameNeighbourhood: sameNeighbourhood, Nearby: sameCityOrNearby);
        }).ToList();

        var localTier = scoredAll.Where(x => x.SameEstate || x.SameNeighbourhood).ToList();
        string locationScope;
        List<(CandidateComparableRecord Candidate, double? Distance, bool SameEstate, bool SameNeighbourhood, bool Nearby)> selectedPool;

        if (localTier.Count >= rule.MinimumComparableSampleCount)
        {
            selectedPool = localTier;
            locationScope = localTier.Count(x => x.SameEstate) >= rule.MinimumComparableSampleCount
                ? $"Same Estate/Immediate Area ({subject.Neighbourhood})"
                : $"Same Neighbourhood ({subject.Neighbourhood}, {subject.CityOrLga})";
        }
        else
        {
            selectedPool = scoredAll.Where(x => x.SameEstate || x.SameNeighbourhood || x.Nearby).ToList();
            locationScope = $"Expanded Local District ({subject.Neighbourhood} & nearby {subject.CityOrLga})";
        }

        var comparables = selectedPool.Select(item =>
        {
            var c = item.Candidate;
            decimal weight = 0.45m;
            var reasons = new List<string>();

            if (item.SameEstate) { weight += 0.25m; reasons.Add("Same estate"); }
            else if (item.SameNeighbourhood) { weight += 0.20m; reasons.Add($"Same neighbourhood ({c.Neighbourhood})"); }
            else { weight += 0.08m; reasons.Add($"Nearby district ({c.Neighbourhood})"); }

            if (c.Bedrooms == subject.Bedrooms) { weight += 0.15m; reasons.Add($"Exact {c.Bedrooms}-bedroom match"); }
            else { weight -= 0.10m; reasons.Add($"Adjacent bedroom count ({c.Bedrooms} bed)"); }

            if (c.PropertyType == subject.PropertyType) { weight += 0.08m; reasons.Add($"Matching {c.PropertyType}"); }
            if (c.Condition == subject.Condition) { weight += 0.05m; reasons.Add($"Similar {c.Condition} condition"); }
            if (c.Furnishing == subject.Furnishing) { weight += 0.04m; }

            var ageDays = Math.Max(0, (DateTime.UtcNow - c.FreshnessDateUtc).TotalDays);
            if (ageDays <= 30) { weight += 0.05m; reasons.Add("Fresh (<30d)"); }
            else if (ageDays > 75) { weight -= 0.05m; }

            if (c.PriceBasis == DataPriceBasis.VerifiedTransactionRent)
            {
                weight += 0.10m;
                reasons.Add("Verified tenancy transaction");
            }

            weight = Math.Clamp(decimal.Round(weight, 2), 0.15m, 1.00m);

            return new ValuationComparable
            {
                ComparableInternalListingId = c.InternalListingId,
                ComparableExternalListingId = c.ExternalListingId,
                ComparableTenancyId = c.TenancyId,
                Title = c.Title,
                Neighbourhood = c.Neighbourhood,
                CityOrLga = c.CityOrLga,
                PropertyType = c.PropertyType,
                Condition = c.Condition,
                Furnishing = c.Furnishing,
                Bedrooms = c.Bedrooms,
                Bathrooms = c.Bathrooms,
                AnnualisedRent = c.AnnualisedRent,
                DistanceMeters = item.Distance.HasValue ? Math.Round(item.Distance.Value, 0) : null,
                SimilarityWeight = weight,
                SelectionRationale = string.Join("; ", reasons),
                DataSourceName = c.DataSourceName,
                PriceBasis = c.PriceBasis,
                WasExcludedAsOutlier = false
            };
        }).OrderByDescending(c => c.SimilarityWeight).Take(20).ToList();

        // IQR Outlier Trimming when sample >= 4 (PRD §7.5)
        int outliersExcluded = 0;
        if (comparables.Count >= 4)
        {
            var sortedPrices = comparables.Select(c => c.AnnualisedRent).OrderBy(p => p).ToList();
            decimal q1 = Percentile(sortedPrices, 0.25m);
            decimal q3 = Percentile(sortedPrices, 0.75m);
            decimal iqr = Math.Max(q3 - q1, q1 * 0.10m);
            decimal lowerFence = q1 - (rule.OutlierIqrMultiplier * iqr);
            decimal upperFence = q3 + (rule.OutlierIqrMultiplier * iqr);

            foreach (var comp in comparables)
            {
                if (comp.AnnualisedRent < lowerFence || comp.AnnualisedRent > upperFence)
                {
                    comp.WasExcludedAsOutlier = true;
                    comp.SelectionRationale += " [Excluded: Statistical price outlier]";
                    outliersExcluded++;
                }
            }
        }

        var activeComparables = comparables.Where(c => !c.WasExcludedAsOutlier).ToList();

        // Honest Insufficient Market Data Handling (SRS FR-VAL-010)
        if (activeComparables.Count < rule.MinimumComparableSampleCount || subjectAnnualRent <= 0)
        {
            return new PropertyValuation
            {
                InternalListingId = subject.InternalListingId,
                ExternalListingId = subject.ExternalListingId,
                PropertyId = subject.PropertyId,
                UnitId = subject.UnitId,
                SubjectTitle = subject.SubjectTitle,
                State = subject.State,
                CityOrLga = subject.CityOrLga,
                Neighbourhood = subject.Neighbourhood,
                PropertyType = subject.PropertyType,
                Condition = subject.Condition,
                Furnishing = subject.Furnishing,
                Bedrooms = subject.Bedrooms,
                Bathrooms = subject.Bathrooms,
                AskingRentAnnualised = subjectAnnualRent,
                OriginalAskingRent = subject.AskingRent,
                OriginalRentFrequency = subject.RentFrequency,
                ComparableSampleCount = activeComparables.Count,
                OutliersExcludedCount = outliersExcluded,
                BenchmarkLocationScope = locationScope,
                Classification = PriceClassification.InsufficientData,
                Confidence = ValuationConfidence.InsufficientData,
                ConfidenceScore = 0m,
                PriceBasis = DetermineBasis(activeComparables),
                AlgorithmVersion = rule.AlgorithmVersion,
                MissingAttributesJson = JsonSerializer.Serialize(missingAttributes),
                MajorPriceFactorsJson = JsonSerializer.Serialize(new[] { $"Only {activeComparables.Count} suitable comparable(s) found; minimum {rule.MinimumComparableSampleCount} required." }),
                GroundedExplanation = $"There are not enough similar properties in {subject.Neighbourhood}, {subject.CityOrLga} yet ({activeComparables.Count} found; at least {rule.MinimumComparableSampleCount} needed) to give a reliable local price rating.",
                NegotiationGuidance = "Ask for a clear breakdown of service charges and inspect similar homes on nearby streets before making payment.",
                Comparables = comparables
            };
        }

        decimal weightedMedian = WeightedPercentile(activeComparables, 0.50m);
        decimal rangeLow = WeightedPercentile(activeComparables, 0.25m);
        decimal rangeHigh = WeightedPercentile(activeComparables, 0.75m);
        decimal meanRent = decimal.Round(activeComparables.Average(c => c.AnnualisedRent), 2);

        // Formula: D = ((A - B) / B) * 100 (SRS §5.4)
        decimal deviationPercent = decimal.Round(((subjectAnnualRent - weightedMedian) / weightedMedian) * 100m, 2);

        PriceClassification classification =
            deviationPercent < rule.LowDeviationThresholdPercent ? PriceClassification.Low :
            deviationPercent <= rule.ModerateUpperThresholdPercent ? PriceClassification.Moderate :
            deviationPercent <= rule.HighUpperThresholdPercent ? PriceClassification.High :
            PriceClassification.VeryHigh;

        var (confidence, confidenceScore) = CalculateConfidence(activeComparables, localTier.Count >= rule.MinimumComparableSampleCount, missingAttributes.Count, weightedMedian, rangeLow, rangeHigh, rule);
        var priceBasis = DetermineBasis(activeComparables);

        var factors = BuildMajorFactors(subject, deviationPercent, classification, locationScope, priceBasis, activeComparables.Count);
        var (explanation, negotiation) = BuildDeterministicGroundedSummary(
            subject, subjectAnnualRent, weightedMedian, rangeLow, rangeHigh, deviationPercent,
            classification, confidence, activeComparables.Count, locationScope, priceBasis, missingAttributes);

        return new PropertyValuation
        {
            InternalListingId = subject.InternalListingId,
            ExternalListingId = subject.ExternalListingId,
            PropertyId = subject.PropertyId,
            UnitId = subject.UnitId,
            SubjectTitle = subject.SubjectTitle,
            State = subject.State,
            CityOrLga = subject.CityOrLga,
            Neighbourhood = subject.Neighbourhood,
            PropertyType = subject.PropertyType,
            Condition = subject.Condition,
            Furnishing = subject.Furnishing,
            Bedrooms = subject.Bedrooms,
            Bathrooms = subject.Bathrooms,
            AskingRentAnnualised = subjectAnnualRent,
            OriginalAskingRent = subject.AskingRent,
            OriginalRentFrequency = subject.RentFrequency,
            BenchmarkMedianRent = weightedMedian,
            EstimatedRangeLow = rangeLow,
            EstimatedRangeHigh = rangeHigh,
            MeanComparableRent = meanRent,
            PriceDeviationPercent = deviationPercent,
            ComparableSampleCount = activeComparables.Count,
            OutliersExcludedCount = outliersExcluded,
            BenchmarkLocationScope = locationScope,
            Classification = classification,
            Confidence = confidence,
            ConfidenceScore = confidenceScore,
            PriceBasis = priceBasis,
            AlgorithmVersion = rule.AlgorithmVersion,
            MissingAttributesJson = JsonSerializer.Serialize(missingAttributes),
            MajorPriceFactorsJson = JsonSerializer.Serialize(factors),
            GroundedExplanation = explanation,
            NegotiationGuidance = negotiation,
            Comparables = comparables
        };
    }

    private static DataPriceBasis DetermineBasis(IReadOnlyList<ValuationComparable> comps)
    {
        if (comps.Count == 0) return DataPriceBasis.AdvertisedAskingRent;
        bool anyVerified = comps.Any(c => c.PriceBasis == DataPriceBasis.VerifiedTransactionRent);
        bool anyAdvertised = comps.Any(c => c.PriceBasis == DataPriceBasis.AdvertisedAskingRent);
        if (anyVerified && anyAdvertised) return DataPriceBasis.MixedMarketEvidence;
        return anyVerified ? DataPriceBasis.VerifiedTransactionRent : DataPriceBasis.AdvertisedAskingRent;
    }

    private static (ValuationConfidence Level, decimal Score) CalculateConfidence(
        IReadOnlyList<ValuationComparable> comps,
        bool usedLocalNeighbourhoodOnly,
        int missingAttributeCount,
        decimal median,
        decimal q1,
        decimal q3,
        ValuationRule rule)
    {
        // Multi-factor deterministic scoring (PRD §7.6: never based solely on listing count!)
        decimal samplePoints = comps.Count >= rule.HighConfidenceMinSampleCount ? 30m :
                               comps.Count >= 4 ? 22m : 14m;

        decimal avgSimilarity = comps.Average(c => c.SimilarityWeight); // 0.15 - 1.00
        decimal similarityPoints = decimal.Round(avgSimilarity * 25m, 2);

        decimal proximityPoints = usedLocalNeighbourhoodOnly ? 20m : 10m;

        decimal spreadRatio = median > 0 ? (q3 - q1) / median : 1m;
        decimal consistencyPoints = spreadRatio <= 0.25m ? 15m :
                                    spreadRatio <= 0.45m ? 10m : 4m;

        decimal completenessPoints = Math.Max(0m, 10m - (missingAttributeCount * 3m));

        decimal totalScore = Math.Clamp(samplePoints + similarityPoints + proximityPoints + consistencyPoints + completenessPoints, 10m, 98m);

        // Enforce PRD §7.6: High confidence requires strong similarity AND local proximity AND sample size
        ValuationConfidence level;
        if (totalScore >= 76m && usedLocalNeighbourhoodOnly && avgSimilarity >= 0.70m && comps.Count >= rule.MinimumComparableSampleCount + 1)
            level = ValuationConfidence.High;
        else if (totalScore >= 52m)
            level = ValuationConfidence.Medium;
        else
            level = ValuationConfidence.Low;

        return (level, decimal.Round(totalScore, 1));
    }

    private static decimal Percentile(IReadOnlyList<decimal> sorted, decimal p)
    {
        if (sorted.Count == 0) return 0m;
        if (sorted.Count == 1) return sorted[0];
        decimal pos = (sorted.Count - 1) * p;
        int lower = (int)Math.Floor(pos);
        int upper = (int)Math.Ceiling(pos);
        if (lower == upper) return sorted[lower];
        decimal fraction = pos - lower;
        return decimal.Round(sorted[lower] + fraction * (sorted[upper] - sorted[lower]), 2);
    }

    private static decimal WeightedPercentile(IReadOnlyList<ValuationComparable> items, decimal percentile)
    {
        var ordered = items.OrderBy(x => x.AnnualisedRent).ToList();
        decimal totalWeight = ordered.Sum(x => x.SimilarityWeight);
        if (totalWeight <= 0) return Percentile(ordered.Select(x => x.AnnualisedRent).ToList(), percentile);

        decimal target = totalWeight * percentile;
        decimal cumulative = 0m;
        for (int i = 0; i < ordered.Count; i++)
        {
            cumulative += ordered[i].SimilarityWeight;
            if (cumulative >= target)
            {
                return decimal.Round(ordered[i].AnnualisedRent, 2);
            }
        }
        return decimal.Round(ordered[^1].AnnualisedRent, 2);
    }

    private static List<string> BuildMajorFactors(
        ValuationSubjectInput s, decimal dev, PriceClassification cls, string scope, DataPriceBasis basis, int count)
    {
        var list = new List<string>
        {
            $"Evaluated against {count} comparable {s.Bedrooms}-bedroom properties in {scope}",
            $"Property condition ({s.Condition}) and furnishing ({s.Furnishing}) matched within compatible property tier",
            basis == DataPriceBasis.AdvertisedAskingRent
                ? "Evidence derived from authorised advertised asking rents (not confirmed closed transactions)"
                : basis == DataPriceBasis.VerifiedTransactionRent
                    ? "Evidence derived from verified Oga-Landlord tenancy records"
                    : "Evidence combines advertised asking rents and verified Oga-Landlord tenancies"
        };
        if (s.Has24HrSecurity || s.HasStandbyGenerator)
            list.Add("Estate security / backup power profile contributes to upper-quartile positioning");
        return list;
    }

    private static (string Explanation, string Negotiation) BuildDeterministicGroundedSummary(
        ValuationSubjectInput s,
        decimal askingAnnual,
        decimal median,
        decimal low,
        decimal high,
        decimal dev,
        PriceClassification cls,
        ValuationConfidence conf,
        int count,
        string scope,
        DataPriceBasis basis,
        List<string> missing)
    {
        string basisLabel = basis == DataPriceBasis.AdvertisedAskingRent
            ? "advertised asking prices"
            : basis == DataPriceBasis.VerifiedTransactionRent
                ? "verified tenancy rents"
                : "verified tenancy rents and advertised listings";

        string sign = dev >= 0 ? $"+{dev:0.0}%" : $"{dev:0.0}%";
        string explanation =
            $"This {s.Bedrooms}-bedroom home in {s.Neighbourhood}, {s.CityOrLga} is listed at ₦{askingAnnual:N0}/year, " +
            $"which is rated {cls} ({sign} compared to the typical local rent of ₦{median:N0}/year). " +
            $"Similar homes across {count} properties in {scope} typically rent between ₦{low:N0} and ₦{high:N0} based on {basisLabel}." +
            (missing.Count > 0 ? $" Note: {string.Join(", ", missing)} was not listed." : string.Empty);

        string negotiation = cls switch
        {
            PriceClassification.Low =>
                $"This rent is {Math.Abs(dev):0.0}% below the typical local price (₦{median:N0}). Inspect the property condition, water and power setup, service charges, and landlord/agent authority carefully before paying.",
            PriceClassification.Moderate =>
                $"This rent sits comfortably within the typical local range (₦{low:N0} – ₦{high:N0}). Focus your discussion on total move-in costs (service charge, caution deposit, agency and legal fees).",
            PriceClassification.High =>
                $"This rent is {dev:0.0}% above the typical local rent of ₦{median:N0}. Ask what extras (new finishes, 24hr power, serviced facilities, or larger space) justify the higher price, or negotiate closer to ₦{high:N0}.",
            PriceClassification.VeryHigh =>
                $"This rent is {dev:0.0}% above similar homes nearby (typical rent ₦{median:N0}). Ask for a clear breakdown justifying the higher price and compare other options between ₦{low:N0} and ₦{high:N0}.",
            _ => "Inspect the property and compare a few nearby options in person before paying."
        };

        return (explanation, negotiation);
    }
}
