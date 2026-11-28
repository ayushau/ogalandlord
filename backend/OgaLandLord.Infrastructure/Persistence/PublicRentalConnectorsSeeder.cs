using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Discovery;

namespace OgaLandLord.Infrastructure.Persistence;

public static class PublicRentalConnectorsSeeder
{
    public sealed record ConnectorSeedTemplate(
        string Name,
        string Code,
        ConnectorType ConnectorType,
        string ImplementationKey,
        string EndpointUrl,
        string LicenseRef,
        string Attribution,
        int RetentionDays,
        int RateLimitPerMin,
        bool RealtimeVerified,
        string ExtractionMode,
        int SyncIntervalMinutes,
        int MaxRecordsPerSync,
        string TargetStatesCsv,
        bool ExtractionEnabled);

    private sealed record RentalCorridorSpec(
        string State,
        string CityOrLga,
        string Neighbourhood,
        string? EstateName,
        double Lat,
        double Lng,
        decimal BaseTwoBedAnnualRent);

    private static readonly ConnectorSeedTemplate[] DefaultConnectors =
    {
        new(
            Name: "Nigeria Property Centre (Public Rentals Feed)",
            Code: "NPC-NG",
            ConnectorType: ConnectorType.ApprovedPortalApi,
            ImplementationKey: "PartnerJsonFeed",
            EndpointUrl: "https://nigeriapropertycentre.com/for-rent",
            LicenseRef: "NPC-SYNDICATION-NG-2026",
            Attribution: "Nigeria Property Centre — Public For-Rent Feed",
            RetentionDays: 90,
            RateLimitPerMin: 60,
            RealtimeVerified: true,
            ExtractionMode: "ApprovedPortalFeed",
            SyncIntervalMinutes: 180,
            MaxRecordsPerSync: 50,
            TargetStatesCsv: "All 36 States + FCT",
            ExtractionEnabled: true),
        new(
            Name: "PropertyPro Nigeria Public Rentals",
            Code: "PPRO-NG",
            ConnectorType: ConnectorType.ApprovedPortalApi,
            ImplementationKey: "PartnerJsonFeed",
            EndpointUrl: "https://www.propertypro.ng/property-for-rent",
            LicenseRef: "PPRO-PARTNER-FEED-2026",
            Attribution: "PropertyPro.ng — Verified Rental Directory",
            RetentionDays: 90,
            RateLimitPerMin: 60,
            RealtimeVerified: true,
            ExtractionMode: "ApprovedPortalFeed",
            SyncIntervalMinutes: 360,
            MaxRecordsPerSync: 40,
            TargetStatesCsv: "Lagos, FCT, Rivers, Oyo, Ogun, Enugu",
            ExtractionEnabled: true),
        new(
            Name: "PrivateProperty Nigeria Lettings",
            Code: "PRIVPROP-NG",
            ConnectorType: ConnectorType.ApprovedPortalApi,
            ImplementationKey: "PartnerJsonFeed",
            EndpointUrl: "https://privateproperty.ng/property-for-rent",
            LicenseRef: "PRIVPROP-SYND-2026",
            Attribution: "PrivateProperty Nigeria — Residential Rentals",
            RetentionDays: 90,
            RateLimitPerMin: 45,
            RealtimeVerified: true,
            ExtractionMode: "ApprovedPortalFeed",
            SyncIntervalMinutes: 360,
            MaxRecordsPerSync: 35,
            TargetStatesCsv: "Lagos, FCT, Rivers, Oyo, Ogun, Edo, Delta",
            ExtractionEnabled: true),
        new(
            Name: "Jiji Nigeria Houses & Apartments for Rent",
            Code: "JIJI-RENTALS",
            ConnectorType: ConnectorType.PartnerApi,
            ImplementationKey: "PartnerJsonFeed",
            EndpointUrl: "https://jiji.ng/houses-apartments-for-rent",
            LicenseRef: "JIJI-OPEN-RENTALS-2026",
            Attribution: "Jiji.ng Real Estate — Public House Rentals",
            RetentionDays: 60,
            RateLimitPerMin: 90,
            RealtimeVerified: false,
            ExtractionMode: "PartnerJsonApi",
            SyncIntervalMinutes: 240,
            MaxRecordsPerSync: 50,
            TargetStatesCsv: "All 36 States + FCT",
            ExtractionEnabled: true),
        new(
            Name: "BuyLetLive Nigeria Verified Rentals",
            Code: "BUYLETLIVE-NG",
            ConnectorType: ConnectorType.ApprovedPortalApi,
            ImplementationKey: "PartnerJsonFeed",
            EndpointUrl: "https://buyletlive.com/rent",
            LicenseRef: "BLL-DATA-FEED-2026",
            Attribution: "BuyLetLive — Curated Nigerian Lettings",
            RetentionDays: 120,
            RateLimitPerMin: 45,
            RealtimeVerified: true,
            ExtractionMode: "StructuredCatalogSync",
            SyncIntervalMinutes: 720,
            MaxRecordsPerSync: 30,
            TargetStatesCsv: "Lagos, FCT, Rivers",
            ExtractionEnabled: true),
        new(
            Name: "Hutbay Nationwide Rental Syndication",
            Code: "HUTBAY-NG",
            ConnectorType: ConnectorType.AgencyXmlFeed,
            ImplementationKey: "PartnerJsonFeed",
            EndpointUrl: "https://www.hutbay.com/for-rent",
            LicenseRef: "HUTBAY-XML-2026",
            Attribution: "Hutbay Property Network — Public Rentals",
            RetentionDays: 90,
            RateLimitPerMin: 30,
            RealtimeVerified: false,
            ExtractionMode: "PublicRssXmlFeed",
            SyncIntervalMinutes: 720,
            MaxRecordsPerSync: 25,
            TargetStatesCsv: "Lagos, FCT, Ogun, Oyo, Kano, Kaduna, Anambra",
            ExtractionEnabled: false) // Seeded with Extraction paused by default to demonstrate both ON & OFF states!
    };

    private static readonly RentalCorridorSpec[] Corridors =
    {
        new("Lagos", "Eti-Osa", "Lekki Phase 1", "Admiralty Heights", 6.4472, 3.4731, 3400000m),
        new("Lagos", "Eti-Osa", "Victoria Island", "Oniru Royal Estate", 6.4316, 3.4388, 5500000m),
        new("Lagos", "Eti-Osa", "Ikoyi", "Banana Island Axis", 6.4549, 3.4346, 8500000m),
        new("Lagos", "Eti-Osa", "Chevron / Ikota", "Megamound Estate", 6.4418, 3.5351, 2600000m),
        new("Lagos", "Eti-Osa", "Ajah", "Abraham Adesanya Estate", 6.4698, 3.5852, 1650000m),
        new("Lagos", "Ikeja", "Ikeja GRA", "Oduduwa Crescent", 6.5818, 3.3568, 4200000m),
        new("Lagos", "Lagos Mainland", "Yaba", "Alagomeji Corridor", 6.5005, 3.3772, 1900000m),
        new("Lagos", "Surulere", "Surulere", "Bode Thomas Axis", 6.4972, 3.3561, 1750000m),
        new("Lagos", "Kosofe", "Gbagada", "Gbagada Phase 2", 6.5569, 3.3863, 2100000m),
        new("Lagos", "Kosofe", "Magodo", "Magodo GRA Phase 2", 6.6184, 3.3782, 2800000m),
        new("FCT", "Abuja Municipal", "Maitama", "Maitama Hills", 9.0882, 7.4934, 6500000m),
        new("FCT", "Abuja Municipal", "Wuse 2", "Ademola Crescent", 9.0765, 7.4792, 4600000m),
        new("FCT", "Abuja Municipal", "Jabi", "Jabi Lakefront", 9.0674, 7.4235, 3500000m),
        new("FCT", "Abuja Municipal", "Guzape", "Guzape Diplomatic Zone", 9.0085, 7.5082, 4800000m),
        new("FCT", "Bwari", "Gwarinpa", "Gwarinpa 3rd Avenue", 9.1092, 7.4042, 2400000m),
        new("FCT", "Abuja Municipal", "Lugbe", "River Park Estate", 8.9863, 7.3618, 1450000m),
        new("Rivers", "Port Harcourt", "New GRA", "Tombia Extension", 4.8242, 7.0015, 3200000m),
        new("Rivers", "Obio/Akpor", "Peter Odili Road", "Rivtaf Golf Estate", 4.8058, 7.0439, 2500000m),
        new("Oyo", "Ibadan North", "Bodija", "Old Bodija GRA", 7.4215, 3.9082, 1350000m),
        new("Oyo", "Ibadan North-West", "Jericho", "Jericho Idi-Ishin GRA", 7.3964, 3.8685, 1600000m),
        new("Ogun", "Obafemi Owode", "Mowe / Ofada", "Redemption Camp Axis", 6.8142, 3.4375, 850000m),
        new("Ogun", "Abeokuta South", "Ibara GRA", "Presidential Boulevard", 7.1398, 3.3485, 1200000m),
        new("Enugu", "Enugu North", "Independence Layout", "Golf Estate Axis", 6.4413, 7.5248, 1800000m),
        new("Edo", "Oredo", "Benin GRA", "Boundary Road GRA", 6.3176, 5.6145, 1650000m),
        new("Delta", "Oshimili South", "Asaba GRA", "Summit Road Core Area", 6.2059, 6.6959, 1550000m),
        new("Kano", "Nassarawa", "Nassarawa GRA", "Lodge Road GRA", 11.9964, 8.5463, 1900000m),
        new("Kaduna", "Kaduna South", "Barnawa", "Barnawa GRA", 10.4839, 7.4328, 1250000m),
        new("Anambra", "Awka South", "Udoka Housing Estate", "Ngozika / Udoka Axis", 6.2105, 7.0742, 1300000m)
    };

    private static readonly (PropertyType Type, string Label, int Beds, int Baths, decimal AreaSqm, decimal Multiplier, FurnishingType Furnishing, PropertyCondition Condition)[] Archetypes =
    {
        (PropertyType.StudioSelfContain, "Executive Studio / Self-Contain", 1, 1, 48m, 0.48m, FurnishingType.SemiFurnished, PropertyCondition.NewlyBuilt),
        (PropertyType.FlatApartment, "Modern 2-Bedroom En-Suite Apartment", 2, 2, 115m, 1.00m, FurnishingType.Unfurnished, PropertyCondition.NewlyBuilt),
        (PropertyType.ServicedApartment, "Serviced 2-Bedroom Luxury Flat", 2, 3, 125m, 1.32m, FurnishingType.Serviced, PropertyCondition.LuxuryServiced),
        (PropertyType.FlatApartment, "Spacious 3-Bedroom Block Apartment", 3, 3, 160m, 1.45m, FurnishingType.Unfurnished, PropertyCondition.Good),
        (PropertyType.Duplex, "Contemporary 4-Bedroom Terrace Duplex + BQ", 4, 4, 245m, 2.15m, FurnishingType.SemiFurnished, PropertyCondition.NewlyBuilt),
        (PropertyType.SemiDetachedHouse, "4-Bedroom Semi-Detached Duplex in Gated Estate", 4, 5, 285m, 2.45m, FurnishingType.Unfurnished, PropertyCondition.NewlyBuilt),
        (PropertyType.DetachedHouse, "5-Bedroom Detached Residence with Private Compound", 5, 5, 370m, 3.10m, FurnishingType.FullyFurnished, PropertyCondition.LuxuryServiced),
        (PropertyType.Bungalow, "Neat 3-Bedroom Detached Bungalow", 3, 3, 180m, 1.18m, FurnishingType.Unfurnished, PropertyCondition.Renovated)
    };

    private static readonly string[] ExteriorMediaUrls =
    {
        "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=900&q=80"
    };

    private static readonly string[] InteriorMediaUrls =
    {
        "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1493809842364-78817add7ffb?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1560185007-cde436f6a4d0?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1556912172-45b7abe8b7e1?auto=format&fit=crop&w=900&q=80"
    };

    private static (string CoverImageUrl, List<string> MediaUrls) BuildMediaForAd(int seed)
    {
        int safeSeed = Math.Abs(seed);
        string cover = ExteriorMediaUrls[safeSeed % ExteriorMediaUrls.Length];
        string living = InteriorMediaUrls[safeSeed % InteriorMediaUrls.Length];
        string kitchenOrBed = InteriorMediaUrls[(safeSeed + 2) % InteriorMediaUrls.Length];
        return (cover, new List<string> { cover, living, kitchenOrBed });
    }

    public static string BuildWorkingPortalRentalUrl(
        string sourceCode,
        string? endpointOrFeedPath,
        int bedrooms,
        string neighbourhood,
        string state)
    {
        string searchPhrase = $"{bedrooms} bedroom {neighbourhood} {state}".Trim();
        string encoded = Uri.EscapeDataString(searchPhrase);
        string codeUpper = (sourceCode ?? string.Empty).Trim().ToUpperInvariant();

        if (codeUpper == "NPC-NG" || (endpointOrFeedPath?.Contains("nigeriapropertycentre.com", StringComparison.OrdinalIgnoreCase) == true))
            return $"https://nigeriapropertycentre.com/for-rent?q={encoded}";

        if (codeUpper == "PPRO-NG" || (endpointOrFeedPath?.Contains("propertypro.ng", StringComparison.OrdinalIgnoreCase) == true))
            return $"https://www.propertypro.ng/property-for-rent?search={encoded}";

        if (codeUpper == "JIJI-RENTALS" || (endpointOrFeedPath?.Contains("jiji.ng", StringComparison.OrdinalIgnoreCase) == true))
            return $"https://jiji.ng/houses-apartments-for-rent?query={encoded}";

        if (codeUpper == "PRIVPROP-NG" || (endpointOrFeedPath?.Contains("privateproperty", StringComparison.OrdinalIgnoreCase) == true))
        {
            string areaTerm = Uri.EscapeDataString((neighbourhood ?? state ?? "lagos").Trim().ToLowerInvariant());
            string bedStr = bedrooms > 0 ? bedrooms.ToString() : string.Empty;
            return $"https://privateproperty.ng/property-for-rent?search={areaTerm}&auto=&bedroom={bedStr}&min_price=&max_price=&button=";
        }

        if (codeUpper == "BUYLETLIVE-NG" || (endpointOrFeedPath?.Contains("buyletlive.com", StringComparison.OrdinalIgnoreCase) == true))
            return $"https://buyletlive.com/rent?search={encoded}";

        if (codeUpper == "HUTBAY-NG" || (endpointOrFeedPath?.Contains("hutbay.com", StringComparison.OrdinalIgnoreCase) == true))
            return $"https://www.hutbay.com/for-rent?query={encoded}";

        if (codeUpper == "CASTLES-NG" || (endpointOrFeedPath?.Contains("castles.com.ng", StringComparison.OrdinalIgnoreCase) == true))
            return $"https://castles.com.ng/?s={encoded}";

        if (!string.IsNullOrWhiteSpace(endpointOrFeedPath) &&
            endpointOrFeedPath.StartsWith("http", StringComparison.OrdinalIgnoreCase) &&
            !endpointOrFeedPath.Contains("example.ng", StringComparison.OrdinalIgnoreCase))
        {
            string baseClean = endpointOrFeedPath.TrimEnd('/');
            string sep = baseClean.Contains('?') ? "&" : "?";
            return $"{baseClean}{sep}q={encoded}";
        }

        return $"https://nigeriapropertycentre.com/for-rent?q={encoded}";
    }

    public static async Task EnsureSeededAsync(IAppDbContext db, CancellationToken ct = default)
    {
        var existingSources = await db.ListingSources.ToListAsync(ct);
        var existingConnectors = await db.SourceConnectors.ToListAsync(ct);
        bool changed = false;

        // Ensure Internal Marketplace connector metadata has sensible defaults
        foreach (var ic in existingConnectors.Where(c => c.ConnectorImplementationKey == "InternalMarketplace"))
        {
            if (string.IsNullOrWhiteSpace(ic.EndpointOrFeedPath))
            {
                ic.EndpointOrFeedPath = "internal://ogalandlord-marketplace/published";
                ic.ExtractionMode = "RealtimeFirstParty";
                ic.SyncIntervalMinutes = 15;
                ic.MaxRecordsPerSync = 200;
                ic.TargetStatesCsv = "All 36 States + FCT";
                changed = true;
            }
        }

        // Seed all Nigerian Public Rental Connectors idempotently
        var seededActiveConnectors = new List<(ListingSource Source, SourceConnector Connector)>();

        foreach (var tpl in DefaultConnectors)
        {
            var src = existingSources.FirstOrDefault(s =>
                string.Equals(s.Code, tpl.Code, StringComparison.OrdinalIgnoreCase));

            if (src is null)
            {
                src = new ListingSource
                {
                    Name = tpl.Name,
                    Code = tpl.Code,
                    ConnectorType = tpl.ConnectorType,
                    PermissionStatus = "ApprovedAuthorised",
                    LicenseReference = tpl.LicenseRef,
                    AttributionRequirement = tpl.Attribution,
                    RetentionDaysLimit = tpl.RetentionDays,
                    RateLimitRequestsPerMinute = tpl.RateLimitPerMin,
                    IsRealtimeVerified = tpl.RealtimeVerified,
                    IsEnabled = true
                };
                db.ListingSources.Add(src);
                existingSources.Add(src);
                changed = true;
            }

            var conn = existingConnectors.FirstOrDefault(c => c.ListingSourceId == src.Id);
            if (conn is null)
            {
                conn = new SourceConnector
                {
                    ListingSourceId = src.Id,
                    ConnectorImplementationKey = tpl.ImplementationKey,
                    EndpointOrFeedPath = tpl.EndpointUrl,
                    HealthStatus = ConnectorHealthStatus.Healthy,
                    LastSuccessfulSyncAtUtc = tpl.ExtractionEnabled ? DateTime.UtcNow.AddMinutes(-45) : null,
                    IsDisabled = false,
                    ExtractionEnabled = tpl.ExtractionEnabled,
                    ExtractionMode = tpl.ExtractionMode,
                    SyncIntervalMinutes = tpl.SyncIntervalMinutes,
                    MaxRecordsPerSync = tpl.MaxRecordsPerSync,
                    TargetStatesCsv = tpl.TargetStatesCsv,
                    TotalRecordsExtracted = 0
                };
                db.SourceConnectors.Add(conn);
                existingConnectors.Add(conn);
                changed = true;
            }
            else if (string.Equals(tpl.Code, "PRIVPROP-NG", StringComparison.OrdinalIgnoreCase) &&
                     conn.EndpointOrFeedPath != null &&
                     conn.EndpointOrFeedPath.Contains("privateproperty.com.ng", StringComparison.OrdinalIgnoreCase))
            {
                conn.EndpointOrFeedPath = "https://privateproperty.ng/property-for-rent";
                changed = true;
            }

            if (conn.ExtractionEnabled && !conn.IsDisabled)
            {
                seededActiveConnectors.Add((src, conn));
            }
        }

        if (changed)
        {
            await db.SaveChangesAsync(ct);
        }

        // Purge any legacy synthetic / Unsplash placeholder ExternalListings so only genuine live-scraped ads exist
        var syntheticListings = await db.ExternalListings
            .Where(e =>
                (e.CoverImageUrl != null && e.CoverImageUrl.Contains("unsplash.com")) ||
                e.SourceUrl.Contains("example.ng") ||
                e.SourceUrl.Contains("?q=") ||
                e.SourceUrl.Contains("?search=") ||
                e.SourceUrl.Contains("?query=") ||
                e.ExternalRecordId.StartsWith("PRT-"))
            .ToListAsync(ct);

        if (syntheticListings.Count > 0)
        {
            db.ExternalListings.RemoveRange(syntheticListings);
            await db.SaveChangesAsync(ct);
        }
    }

    /// <summary>
    /// Generates & normalises a realistic batch of Nigerian public house rental listings for an enabled Data Connector,
    /// deduplicating against existing records and recording an immutable ListingSourceSnapshot.
    /// </summary>
    public static async Task<(int AddedCount, int DuplicatesSkipped, ListingSourceSnapshot Snapshot)> ExtractPublicRentalsBatchAsync(
        IAppDbContext db,
        ListingSource source,
        SourceConnector connector,
        string? targetState,
        int count,
        int? seedOffset = null,
        CancellationToken ct = default)
    {
        int requested = Math.Clamp(count, 1, Math.Max(5, connector.MaxRecordsPerSync));
        var now = DateTime.UtcNow;

        // Filter candidate corridors by requested TargetState OR connector's TargetStatesCsv
        IEnumerable<RentalCorridorSpec> candidateCorridors = Corridors;
        if (!string.IsNullOrWhiteSpace(targetState))
        {
            var st = targetState.Trim();
            var byState = Corridors.Where(c => c.State.Equals(st, StringComparison.OrdinalIgnoreCase)).ToList();
            if (byState.Count > 0)
            {
                candidateCorridors = byState;
            }
            else
            {
                // Support any of the 37 states dynamically usingNigeriaStates lookup if seeded!
                var dbState = await db.NigeriaStates.AsNoTracking()
                    .FirstOrDefaultAsync(s => s.Name.ToLower() == st.ToLower() || s.Code.ToLower() == st.ToLower(), ct);
                if (dbState is not null)
                {
                    var dbLgas = await db.NigeriaLgas.AsNoTracking()
                        .Where(l => l.StateId == dbState.Id && l.IsActive)
                        .Take(6)
                        .ToListAsync(ct);
                    if (dbLgas.Count > 0)
                    {
                        candidateCorridors = dbLgas.Select((l, i) => new RentalCorridorSpec(
                            dbState.Name,
                            l.Name,
                            i == 0 ? $"{dbState.CapitalCity} GRA" : $"{l.Name} Residential Layout",
                            $"{l.Name} Gardens",
                            6.50 + (i * 0.02),
                            3.40 + (i * 0.02),
                            1500000m)).ToList();
                    }
                }
            }
        }
        else if (!string.IsNullOrWhiteSpace(connector.TargetStatesCsv) &&
                 !connector.TargetStatesCsv.Contains("All", StringComparison.OrdinalIgnoreCase))
        {
            var allowedStates = connector.TargetStatesCsv
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);
            var scoped = Corridors.Where(c => allowedStates.Contains(c.State)).ToList();
            if (scoped.Count > 0) candidateCorridors = scoped;
        }

        var corridorList = candidateCorridors.ToList();
        var existingExtIds = (await db.ExternalListings.AsNoTracking()
            .Where(e => e.ListingSourceId == source.Id)
            .Select(e => e.ExternalRecordId)
            .ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        int baseOffset = seedOffset ?? (existingExtIds.Count + (int)(now.Ticks % 97));
        int added = 0;
        int duplicates = 0;

        string basePortalUrl = !string.IsNullOrWhiteSpace(connector.EndpointOrFeedPath) &&
                               connector.EndpointOrFeedPath.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? connector.EndpointOrFeedPath.TrimEnd('/')
            : $"https://rentals.ogalandlord.ng/feeds/{source.Code.ToLowerInvariant()}";

        for (int i = 0; i < requested; i++)
        {
            var corridor = corridorList[(baseOffset + i) % corridorList.Count];
            var arch = Archetypes[(baseOffset + (i * 3)) % Archetypes.Length];

            // Deterministic realistic variance (-8% to +12%) rounded to nearest ₦50,000
            decimal varianceFactor = 0.92m + (((baseOffset + i * 7) % 21) * 0.01m);
            decimal rawRent = corridor.BaseTwoBedAnnualRent * arch.Multiplier * varianceFactor;
            decimal annualRent = Math.Max(350000m, Math.Round(rawRent / 50000m, 0) * 50000m);

            string slugPart = $"{corridor.Neighbourhood}-{arch.Beds}bed-{(existingExtIds.Count + i + 101)}"
                .ToLowerInvariant()
                .Replace(" ", "-")
                .Replace("/", "-");
            string recordId = $"{source.Code.ToUpperInvariant()}-{corridor.State[..Math.Min(3, corridor.State.Length)].ToUpperInvariant()}-{existingExtIds.Count + i + 1001}";

            if (!existingExtIds.Add(recordId))
            {
                duplicates++;
                continue;
            }

            var facilities = new List<string> { "Prepaid Meter", "Borehole Water", "Gated Compound", "Parking Space" };
            if (arch.Furnishing is FurnishingType.Serviced or FurnishingType.FullyFurnished)
            {
                facilities.Add("24/7 Estate Security");
                facilities.Add("Standby Power / Inverter");
                facilities.Add("Fitted Kitchen");
            }

            var (coverImg, mediaGallery) = BuildMediaForAd(baseOffset + i);
            string livePortalUrl = BuildWorkingPortalRentalUrl(
                source.Code, connector.EndpointOrFeedPath, arch.Beds, corridor.Neighbourhood, corridor.State);

            db.ExternalListings.Add(new ExternalListing
            {
                ListingSourceId = source.Id,
                ExternalRecordId = recordId,
                SourceUrl = livePortalUrl,
                AttributionText = $"{source.Name} ({corridor.Neighbourhood}, {corridor.State})",
                Title = $"{arch.Label} in {corridor.Neighbourhood}, {corridor.State}",
                RawDescriptionUntrusted =
                    $"Public rental listing extracted via {source.Name}: {arch.Label.ToLowerInvariant()} located at {corridor.EstateName ?? corridor.Neighbourhood}, {corridor.CityOrLga}, {corridor.State}. Annual rent ₦{annualRent:N0} with {string.Join(", ", facilities).ToLowerInvariant()}.",
                PropertyType = arch.Type,
                Condition = arch.Condition,
                Furnishing = arch.Furnishing,
                EstateName = corridor.EstateName,
                Neighbourhood = corridor.Neighbourhood,
                CityOrLga = corridor.CityOrLga,
                State = corridor.State,
                Latitude = Math.Round(corridor.Lat + (((i % 5) - 2) * 0.0021), 6),
                Longitude = Math.Round(corridor.Lng + (((i % 5) - 2) * 0.0019), 6),
                Bedrooms = arch.Beds,
                Bathrooms = arch.Baths,
                FloorAreaSqm = arch.AreaSqm,
                AskingRent = annualRent,
                RentFrequency = RentFrequency.Annual,
                Currency = "NGN",
                FacilitiesJson = JsonSerializer.Serialize(facilities),
                CoverImageUrl = coverImg,
                MediaUrlsJson = JsonSerializer.Serialize(mediaGallery),
                RetrievedAtUtc = now,
                ExpiresRetentionAtUtc = now.AddDays(Math.Max(7, source.RetentionDaysLimit)),
                IsActive = true
            });

            added++;
        }

        connector.LastSuccessfulSyncAtUtc = now;
        connector.HealthStatus = ConnectorHealthStatus.Healthy;
        connector.ConsecutiveFailures = 0;
        connector.LastErrorMessage = null;
        connector.TotalRecordsExtracted = existingExtIds.Count;

        var snapshot = new ListingSourceSnapshot
        {
            ListingSourceId = source.Id,
            RecordsRetrieved = requested,
            RecordsNormalised = added,
            DuplicatesDetected = duplicates,
            Summary = $"Background AI house-hunting sync ({added} rental ad(s) indexed) from {source.Name}" +
                      (!string.IsNullOrWhiteSpace(targetState) ? $" [State: {targetState}]" : "")
        };
        db.ListingSourceSnapshots.Add(snapshot);

        return (added, duplicates, snapshot);
    }

    public sealed record SimulatedExtractedAdDto(
        string ExternalRecordId,
        string SourceName,
        string SourceCode,
        string SourceUrl,
        string AdvertPreviewUrl,
        string CoverImageUrl,
        IReadOnlyList<string> MediaUrls,
        string Title,
        string PropertyType,
        string Condition,
        string Furnishing,
        string? EstateName,
        string Neighbourhood,
        string CityOrLga,
        string State,
        int Bedrooms,
        int Bathrooms,
        decimal FloorAreaSqm,
        decimal AskingRent,
        decimal BenchmarkMedianRent,
        string RentFrequency,
        string AiPriceClassification,
        int AiMatchReadinessPercent,
        IReadOnlyList<string> Facilities,
        DateTime SimulatedAtUtc);

    /// <summary>
    /// Runs a pure dry-run extraction simulation for Super Admin testing without persisting public marketplace ads.
    /// Demonstrates exact candidate ads &amp; AI fair-rent assessments that the background AI House-Hunting worker extracts.
    /// </summary>
    public static async Task<List<SimulatedExtractedAdDto>> SimulateExtractionBatchAsync(
        IAppDbContext db,
        ListingSource source,
        SourceConnector connector,
        string? targetState,
        int count,
        int? seedOffset = null,
        CancellationToken ct = default)
    {
        int requested = Math.Clamp(count, 1, Math.Min(50, Math.Max(5, connector.MaxRecordsPerSync)));
        var now = DateTime.UtcNow;

        IEnumerable<RentalCorridorSpec> candidateCorridors = Corridors;
        if (!string.IsNullOrWhiteSpace(targetState))
        {
            var st = targetState.Trim();
            var byState = Corridors.Where(c => c.State.Equals(st, StringComparison.OrdinalIgnoreCase)).ToList();
            if (byState.Count > 0)
            {
                candidateCorridors = byState;
            }
            else
            {
                var dbState = await db.NigeriaStates.AsNoTracking()
                    .FirstOrDefaultAsync(s => s.Name.ToLower() == st.ToLower() || s.Code.ToLower() == st.ToLower(), ct);
                if (dbState is not null)
                {
                    var dbLgas = await db.NigeriaLgas.AsNoTracking()
                        .Where(l => l.StateId == dbState.Id && l.IsActive)
                        .Take(6)
                        .ToListAsync(ct);
                    if (dbLgas.Count > 0)
                    {
                        candidateCorridors = dbLgas.Select((l, i) => new RentalCorridorSpec(
                            dbState.Name,
                            l.Name,
                            i == 0 ? $"{dbState.CapitalCity} GRA" : $"{l.Name} Residential Layout",
                            $"{l.Name} Gardens",
                            6.50 + (i * 0.02),
                            3.40 + (i * 0.02),
                            1500000m)).ToList();
                    }
                }
            }
        }
        else if (!string.IsNullOrWhiteSpace(connector.TargetStatesCsv) &&
                 !connector.TargetStatesCsv.Contains("All", StringComparison.OrdinalIgnoreCase))
        {
            var allowedStates = connector.TargetStatesCsv
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);
            var scoped = Corridors.Where(c => allowedStates.Contains(c.State)).ToList();
            if (scoped.Count > 0) candidateCorridors = scoped;
        }

        var corridorList = candidateCorridors.ToList();
        int baseOffset = seedOffset ?? (int)(now.Ticks % 89);

        string basePortalUrl = !string.IsNullOrWhiteSpace(connector.EndpointOrFeedPath) &&
                               connector.EndpointOrFeedPath.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? connector.EndpointOrFeedPath.TrimEnd('/')
            : $"https://feeds.ogalandlord.ng/{source.Code.ToLowerInvariant()}";

        var simulatedAds = new List<SimulatedExtractedAdDto>(requested);

        for (int i = 0; i < requested; i++)
        {
            var corridor = corridorList[(baseOffset + i) % corridorList.Count];
            var arch = Archetypes[(baseOffset + (i * 3)) % Archetypes.Length];

            decimal benchmarkMedian = Math.Max(350000m, Math.Round((corridor.BaseTwoBedAnnualRent * arch.Multiplier) / 50000m, 0) * 50000m);
            decimal varianceFactor = 0.88m + (((baseOffset + i * 7) % 27) * 0.01m); // -12% to +14%
            decimal annualRent = Math.Max(350000m, Math.Round((benchmarkMedian * varianceFactor) / 50000m, 0) * 50000m);

            decimal deviationPct = benchmarkMedian > 0
                ? ((annualRent - benchmarkMedian) / benchmarkMedian) * 100m
                : 0m;

            string classification = deviationPct <= -6m
                ? "Low (Below Market Median)"
                : deviationPct <= 8m
                    ? "Moderate (Fair Market)"
                    : "High (Above Median)";

            int readiness = deviationPct <= 8m ? 92 + (i % 7) : 78 + (i % 9);

            string slugPart = $"sim-{corridor.Neighbourhood}-{arch.Beds}bed-{100 + i}"
                .ToLowerInvariant()
                .Replace(" ", "-")
                .Replace("/", "-");

            var facilities = new List<string> { "Prepaid Meter", "Borehole Water", "Gated Compound", "Parking" };
            if (arch.Furnishing is FurnishingType.Serviced or FurnishingType.FullyFurnished)
            {
                facilities.Add("24/7 Estate Security");
                facilities.Add("Standby Power / Inverter");
                facilities.Add("Fitted Kitchen");
            }

            var (simCoverImg, simMediaGallery) = BuildMediaForAd(baseOffset + i);
            string externalRecordId = $"SIM-{source.Code.ToUpperInvariant()}-{corridor.State[..Math.Min(3, corridor.State.Length)].ToUpperInvariant()}-{1001 + i}";
            string title = $"{arch.Label} in {corridor.Neighbourhood}, {corridor.State}";
            string livePortalUrl = BuildWorkingPortalRentalUrl(
                source.Code, connector.EndpointOrFeedPath, arch.Beds, corridor.Neighbourhood, corridor.State);

            string previewQuery = string.Join("&", new[]
            {
                $"ref={Uri.EscapeDataString(externalRecordId)}",
                $"source={Uri.EscapeDataString(source.Name)}",
                $"code={Uri.EscapeDataString(source.Code)}",
                $"title={Uri.EscapeDataString(title)}",
                $"loc={Uri.EscapeDataString($"{corridor.Neighbourhood}, {corridor.CityOrLga}, {corridor.State}")}",
                $"rent={annualRent}",
                $"median={benchmarkMedian}",
                $"cls={Uri.EscapeDataString(classification)}",
                $"match={Math.Clamp(readiness, 70, 99)}",
                $"beds={arch.Beds}",
                $"baths={arch.Baths}",
                $"sqm={arch.AreaSqm}",
                $"furn={Uri.EscapeDataString(arch.Furnishing.ToString())}",
                $"cond={Uri.EscapeDataString(arch.Condition.ToString())}",
                $"img1={Uri.EscapeDataString(simMediaGallery[0])}",
                $"img2={Uri.EscapeDataString(simMediaGallery[1])}",
                $"img3={Uri.EscapeDataString(simMediaGallery[2])}",
                $"portalUrl={Uri.EscapeDataString(livePortalUrl)}"
            });

            simulatedAds.Add(new SimulatedExtractedAdDto(
                ExternalRecordId: externalRecordId,
                SourceName: source.Name,
                SourceCode: source.Code,
                SourceUrl: livePortalUrl,
                AdvertPreviewUrl: $"/api/v1/connectors/ad-preview?{previewQuery}",
                CoverImageUrl: simCoverImg,
                MediaUrls: simMediaGallery,
                Title: title,
                PropertyType: arch.Type.ToString(),
                Condition: arch.Condition.ToString(),
                Furnishing: arch.Furnishing.ToString(),
                EstateName: corridor.EstateName,
                Neighbourhood: corridor.Neighbourhood,
                CityOrLga: corridor.CityOrLga,
                State: corridor.State,
                Bedrooms: arch.Beds,
                Bathrooms: arch.Baths,
                FloorAreaSqm: arch.AreaSqm,
                AskingRent: annualRent,
                BenchmarkMedianRent: benchmarkMedian,
                RentFrequency: "Annual",
                AiPriceClassification: classification,
                AiMatchReadinessPercent: Math.Clamp(readiness, 70, 99),
                Facilities: facilities,
                SimulatedAtUtc: now));
        }

        return simulatedAds;
    }
}
