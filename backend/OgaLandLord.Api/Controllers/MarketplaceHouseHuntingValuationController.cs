using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.AI;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Communications;
using OgaLandLord.Domain.Modules.HouseHunting;
using OgaLandLord.Domain.Modules.Marketplace;
using OgaLandLord.Domain.Modules.Subscriptions;
using OgaLandLord.Domain.Modules.Valuation;

namespace OgaLandLord.Api.Controllers;

public record ApproveTenantMessageRequest(
    string? Subject = null,
    string? Body = null,
    List<string>? Channels = null,
    Guid? OrganisationId = null,
    Guid? TenantId = null);

[ApiController]
[Route("api/v1")]
public class MarketplaceHouseHuntingValuationController : ControllerBase
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;
    private readonly DeterministicValuationEngine _valuationEngine;
    private readonly HouseHuntingDiscoveryService _houseHunting;
    private readonly GroundedAIOrchestrator _ai;
    private readonly IAuditService _audit;
    private readonly OgaLandLord.Infrastructure.Connectors.ILiveConnectorWebScraperService? _liveScraper;
    private readonly IFileStorageService? _storage;
    private readonly IEmailService? _email;
    private readonly INotificationService? _notifications;
    private readonly IRealtimeMessenger? _realtime;

    public MarketplaceHouseHuntingValuationController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        DeterministicValuationEngine valuationEngine,
        HouseHuntingDiscoveryService houseHunting,
        GroundedAIOrchestrator ai,
        IAuditService audit,
        OgaLandLord.Infrastructure.Connectors.ILiveConnectorWebScraperService? liveScraper = null,
        IFileStorageService? storage = null,
        IEmailService? email = null,
        INotificationService? notifications = null,
        IRealtimeMessenger? realtime = null)
    {
        _db = db;
        _currentUser = currentUser;
        _valuationEngine = valuationEngine;
        _houseHunting = houseHunting;
        _ai = ai;
        _audit = audit;
        _liveScraper = liveScraper;
        _storage = storage;
        _email = email;
        _notifications = notifications;
        _realtime = realtime;
    }

    private async Task<string> ResolveListingImageReadUrlAsync(string rawUrl, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(rawUrl) || _storage is null)
            return rawUrl;
        if (rawUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            rawUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            return rawUrl;
        return await _storage.SignObjectReadUrlAsync(rawUrl, 120, ct);
    }

    // --- Registered-Tenant & Landlord Rental Directory (Restricted from Anonymous Public) ---
    [Authorize]
    [HttpGet("listings/search")]
    [HttpGet("listings")]
    public async Task<ActionResult<ApiEnvelope<object>>> SearchListings([FromQuery] ListingSearchQuery q, CancellationToken ct)
    {
        await SubscriptionAccessGuard.RequireTenantFeatureAsync(
            _db, _currentUser, _currentUser.UserId!.Value, SubscriptionFeatureCatalog.TenantMarketplaceSearch, ct);

        bool isPostgres = _db is DbContext efCtx &&
                          efCtx.Database.ProviderName?.Contains("Npgsql", StringComparison.OrdinalIgnoreCase) == true;

        var query = _db.PropertyListings.AsNoTracking()
            .Where(l => l.Status == ListingStatus.Published);

        if (!string.IsNullOrWhiteSpace(q.PropertyRef))
        {
            var refTerm = q.PropertyRef.Trim();
            query = isPostgres
                ? query.Where(l => EF.Functions.ILike(l.PropertyRef, $"%{refTerm}%"))
                : query.Where(l => l.PropertyRef.ToLower().Contains(refTerm.ToLower()));
        }

        if (!string.IsNullOrWhiteSpace(q.Query))
        {
            var term = q.Query.Trim();
            if (isPostgres)
            {
                var pattern = $"%{term}%";
                query = query.Where(l =>
                    EF.Functions.ILike(l.Title, pattern) ||
                    EF.Functions.ILike(l.PropertyRef, pattern) ||
                    EF.Functions.ILike(l.PropertySubtype, pattern) ||
                    EF.Functions.ILike(l.Description, pattern) ||
                    (l.EstateName != null && EF.Functions.ILike(l.EstateName, pattern)) ||
                    EF.Functions.ILike(l.StreetAddress, pattern) ||
                    EF.Functions.ILike(l.Neighbourhood, pattern) ||
                    EF.Functions.ILike(l.CityOrLga, pattern) ||
                    EF.Functions.ILike(l.State, pattern) ||
                    (l.FacilitiesJson != null && EF.Functions.ILike(l.FacilitiesJson, pattern)));
            }
            else
            {
                var lowerTerm = term.ToLowerInvariant();
                query = query.Where(l =>
                    l.Title.ToLower().Contains(lowerTerm) ||
                    l.PropertyRef.ToLower().Contains(lowerTerm) ||
                    l.PropertySubtype.ToLower().Contains(lowerTerm) ||
                    l.Description.ToLower().Contains(lowerTerm) ||
                    (l.EstateName != null && l.EstateName.ToLower().Contains(lowerTerm)) ||
                    l.StreetAddress.ToLower().Contains(lowerTerm) ||
                    l.Neighbourhood.ToLower().Contains(lowerTerm) ||
                    l.CityOrLga.ToLower().Contains(lowerTerm) ||
                    l.State.ToLower().Contains(lowerTerm) ||
                    (l.FacilitiesJson != null && l.FacilitiesJson.ToLower().Contains(lowerTerm)));
            }
        }

        if (!string.IsNullOrWhiteSpace(q.LettingCategory))
        {
            var cat = q.LettingCategory.Trim();
            query = isPostgres ? query.Where(l => EF.Functions.ILike(l.LettingCategory, cat)) : query.Where(l => l.LettingCategory.ToLower() == cat.ToLower());
        }
        if (!string.IsNullOrWhiteSpace(q.State))
        {
            var st = q.State.Trim();
            query = isPostgres ? query.Where(l => EF.Functions.ILike(l.State, st)) : query.Where(l => l.State.ToLower() == st.ToLower());
        }
        if (!string.IsNullOrWhiteSpace(q.CityOrLga))
        {
            var city = q.CityOrLga.Trim();
            query = isPostgres ? query.Where(l => EF.Functions.ILike(l.CityOrLga, $"%{city}%")) : query.Where(l => l.CityOrLga.ToLower().Contains(city.ToLower()));
        }
        if (!string.IsNullOrWhiteSpace(q.Neighbourhood))
        {
            var nb = q.Neighbourhood.Trim();
            query = isPostgres ? query.Where(l => EF.Functions.ILike(l.Neighbourhood, $"%{nb}%")) : query.Where(l => l.Neighbourhood.ToLower().Contains(nb.ToLower()));
        }
        if (!string.IsNullOrWhiteSpace(q.EstateName))
        {
            var est = q.EstateName.Trim();
            query = isPostgres
                ? query.Where(l => l.EstateName != null && EF.Functions.ILike(l.EstateName, $"%{est}%"))
                : query.Where(l => l.EstateName != null && l.EstateName.ToLower().Contains(est.ToLower()));
        }
        if (q.PropertyType.HasValue)
            query = query.Where(l => l.PropertyType == q.PropertyType.Value);
        if (!string.IsNullOrWhiteSpace(q.PropertySubtype))
        {
            var sub = q.PropertySubtype.Trim();
            query = isPostgres ? query.Where(l => EF.Functions.ILike(l.PropertySubtype, $"%{sub}%")) : query.Where(l => l.PropertySubtype.ToLower().Contains(sub.ToLower()));
        }
        if (q.Bedrooms.HasValue)
            query = query.Where(l => l.Bedrooms == q.Bedrooms.Value);
        if (q.MinBedrooms.HasValue)
            query = query.Where(l => l.Bedrooms >= q.MinBedrooms.Value);
        if (q.MaxBedrooms.HasValue)
            query = query.Where(l => l.Bedrooms <= q.MaxBedrooms.Value);
        if (q.MinBathrooms.HasValue)
            query = query.Where(l => l.Bathrooms >= q.MinBathrooms.Value);
        if (q.MinToilets.HasValue)
            query = query.Where(l => l.Toilets >= q.MinToilets.Value);
        if (q.MinParkingSpaces.HasValue)
            query = query.Where(l => l.ParkingSpaces >= q.MinParkingSpaces.Value);
        if (q.MinFloorAreaSqm.HasValue)
            query = query.Where(l => l.FloorAreaSqm != null && l.FloorAreaSqm >= q.MinFloorAreaSqm.Value);
        if (q.MinRent.HasValue)
            query = query.Where(l => l.AskingRent >= q.MinRent.Value);
        if (q.MaxRent.HasValue)
            query = query.Where(l => l.AskingRent <= q.MaxRent.Value);
        if (q.MaxTotalPackage.HasValue)
            query = query.Where(l => l.TotalInitialPackage <= q.MaxTotalPackage.Value);
        if (q.MaxServiceCharge.HasValue)
            query = query.Where(l => l.ServiceCharge <= q.MaxServiceCharge.Value);
        if (q.RentFrequency.HasValue)
            query = query.Where(l => l.RentFrequency == q.RentFrequency.Value);
        if (q.Furnishing.HasValue)
            query = query.Where(l => l.Furnishing == q.Furnishing.Value);
        if (q.Condition.HasValue)
            query = query.Where(l => l.Condition == q.Condition.Value);
        if (!string.IsNullOrWhiteSpace(q.FloorLevel))
        {
            var fl = q.FloorLevel.Trim();
            query = isPostgres
                ? query.Where(l => l.FloorLevel != null && EF.Functions.ILike(l.FloorLevel, $"%{fl}%"))
                : query.Where(l => l.FloorLevel != null && l.FloorLevel.ToLower().Contains(fl.ToLower()));
        }
        if (q.IsServiced == true)
            query = query.Where(l => l.IsServiced || l.PropertyType == PropertyType.ServicedApartment || l.Furnishing == FurnishingType.Serviced);
        if (q.IsFurnished == true)
            query = query.Where(l => l.Furnishing == FurnishingType.FullyFurnished || l.Furnishing == FurnishingType.SemiFurnished);
        if (q.IsNewlyBuilt == true)
            query = query.Where(l => l.IsNewlyBuilt || l.Condition == PropertyCondition.NewlyBuilt);
        if (q.HasBoysQuarters == true)
            query = query.Where(l => l.HasBoysQuarters || l.BoysQuartersRooms > 0);
        if (q.AllRoomsEnSuite == true)
            query = query.Where(l => l.AllRoomsEnSuite);
        if (q.IsGatedEstate == true)
            query = query.Where(l => l.IsGatedEstate);
        if (q.Has24HrSecurity == true)
            query = query.Where(l => l.Has24HrSecurity);
        if (q.HasStandbyGenerator == true)
            query = query.Where(l => l.HasStandbyGenerator);
        if (q.HasSolarInverter == true)
            query = query.Where(l => l.HasSolarInverter);
        if (q.HasPrepaidMeter == true)
            query = query.Where(l => l.HasPrepaidMeter);
        if (q.HasBoreholeWater == true)
            query = query.Where(l => l.HasBoreholeWater);
        if (q.HasWaterTreatment == true)
            query = query.Where(l => l.HasWaterTreatment);
        if (q.HasFittedKitchen == true)
            query = query.Where(l => l.HasFittedKitchen);
        if (q.HasSwimmingPool == true)
            query = query.Where(l => l.HasSwimmingPool);
        if (q.HasGym == true)
            query = query.Where(l => l.HasGym);
        if (q.HasElevator == true)
            query = query.Where(l => l.HasElevator);
        if (q.HasCctv == true)
            query = query.Where(l => l.HasCctv);
        if (q.HasBalcony == true)
            query = query.Where(l => l.HasBalcony);
        if (q.HasFibreInternet == true)
            query = query.Where(l => l.HasFibreInternet);
        if (q.IsTarredRoadAccess == true)
            query = query.Where(l => l.IsTarredRoadAccess);
        if (q.IsPetFriendly == true)
            query = query.Where(l => l.IsPetFriendly);
        if (q.HasVideoTour == true)
            query = query.Where(l => l.VideoTourUrl != null && l.VideoTourUrl != "");
        if (q.AddedWithinDays.HasValue && q.AddedWithinDays.Value > 0)
        {
            var cutoff = DateTime.UtcNow.AddDays(-q.AddedWithinDays.Value);
            query = query.Where(l => l.PublishedAtUtc >= cutoff);
        }
        if (!string.IsNullOrWhiteSpace(q.AttributionType))
        {
            var attr = q.AttributionType.Trim();
            query = isPostgres ? query.Where(l => EF.Functions.ILike(l.AttributionType, attr)) : query.Where(l => l.AttributionType.ToLower() == attr.ToLower());
        }
        if (q.VerifiedOnly == true)
            query = query.Where(l => l.IsVerifiedSource);

        if (q.Classification.HasValue)
        {
            var targetClass = q.Classification.Value;
            query = from l in query
                    join v in _db.PropertyValuations.AsNoTracking() on l.LatestValuationId equals v.Id
                    where v.Classification == targetClass
                    select l;
        }

        int page = Math.Max(1, q.Page);
        int pageSize = Math.Clamp(q.PageSize, 1, 50);
        int total = await query.CountAsync(ct);

        string sortKey = q.SortBy?.Trim().ToLowerInvariant() ?? string.Empty;
        IQueryable<PropertyListing> orderedQuery;
        if (sortKey == "bestvaluerating")
        {
            orderedQuery = from l in query
                           join v in _db.PropertyValuations.AsNoTracking() on l.LatestValuationId equals v.Id into vjoin
                           from val in vjoin.DefaultIfEmpty()
                           orderby (val != null && val.PriceDeviationPercent != null ? val.PriceDeviationPercent.Value : 999m) ascending, l.PublishedAtUtc descending
                           select l;
        }
        else
        {
            orderedQuery = sortKey switch
            {
                "lowestrent" => query.OrderBy(l => l.AskingRent).ThenByDescending(l => l.PublishedAtUtc),
                "highestrent" => query.OrderByDescending(l => l.AskingRent).ThenByDescending(l => l.PublishedAtUtc),
                "lowesttotalpackage" => query.OrderBy(l =>
                    l.TotalInitialPackage > 0
                        ? l.TotalInitialPackage
                        : (l.AskingRent + l.ServiceCharge + l.CautionDeposit + l.LegalFeeAmount + l.AgencyFeeAmount)),
                "mostbedrooms" => query.OrderByDescending(l => l.Bedrooms).ThenBy(l => l.AskingRent),
                _ => query.OrderByDescending(l => l.PublishedAtUtc)
            };
        }

        var pageListings = await orderedQuery
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var pageListingIds = pageListings.Select(l => l.Id).ToList();
        var pageImagesList = pageListingIds.Count == 0
            ? new List<ListingImage>()
            : await _db.ListingImages.AsNoTracking()
                .Where(img => pageListingIds.Contains(img.PropertyListingId))
                .OrderBy(img => img.SortOrder)
                .ToListAsync(ct);
        foreach (var img in pageImagesList)
        {
            img.Url = await ResolveListingImageReadUrlAsync(img.Url, ct);
        }
        var imagesLookup = pageImagesList.ToLookup(img => img.PropertyListingId);

        var valIds = pageListings.Where(l => l.LatestValuationId.HasValue).Select(l => l.LatestValuationId!.Value).Distinct().ToList();
        var valuationsMap = valIds.Count == 0
            ? new Dictionary<Guid, PropertyValuation>()
            : await _db.PropertyValuations.AsNoTracking()
                .Where(v => valIds.Contains(v.Id))
                .ToDictionaryAsync(v => v.Id, ct);

        var paged = pageListings.Select(l =>
        {
            var val = l.LatestValuationId.HasValue ? valuationsMap.GetValueOrDefault(l.LatestValuationId.Value) : null;
            var imgs = imagesLookup[l.Id].ToList();
            decimal computedTotal = l.TotalInitialPackage > 0
                ? l.TotalInitialPackage
                : l.AskingRent + l.ServiceCharge + l.CautionDeposit + l.LegalFeeAmount + l.AgencyFeeAmount;
            return new
            {
                l.Id,
                l.Slug,
                l.PropertyRef,
                l.LettingCategory,
                l.PropertySubtype,
                l.Title,
                l.Description,
                PropertyType = l.PropertyType.ToString(),
                Condition = l.Condition.ToString(),
                Furnishing = l.Furnishing.ToString(),
                l.StreetAddress,
                l.EstateName,
                l.Neighbourhood,
                l.CityOrLga,
                l.State,
                l.Latitude,
                l.Longitude,
                l.Bedrooms,
                l.Bathrooms,
                l.Toilets,
                l.FloorAreaSqm,
                l.PlotSizeSqm,
                l.FloorLevel,
                l.TotalFloorsInBuilding,
                l.BoysQuartersRooms,
                l.AskingRent,
                l.ServiceCharge,
                l.ServiceChargeBreakdown,
                l.CautionDeposit,
                l.LegalFeeAmount,
                l.AgencyFeeAmount,
                TotalInitialPackage = computedTotal,
                l.MinimumTenancyMonths,
                RentFrequency = l.RentFrequency.ToString(),
                l.IsServiced,
                l.IsNewlyBuilt,
                l.HasBoysQuarters,
                l.AllRoomsEnSuite,
                l.IsGatedEstate,
                l.HasPrepaidMeter,
                l.HasBoreholeWater,
                l.HasWaterTreatment,
                l.Has24HrSecurity,
                l.HasStandbyGenerator,
                l.HasSolarInverter,
                l.HasFittedKitchen,
                l.HasPopCeiling,
                l.HasSwimmingPool,
                l.HasGym,
                l.HasElevator,
                l.HasCctv,
                l.HasBalcony,
                l.HasFibreInternet,
                l.IsTarredRoadAccess,
                l.IsPetFriendly,
                l.VideoTourUrl,
                l.ParkingSpaces,
                l.AttributionType,
                l.AttributionName,
                l.IsVerifiedSource,
                l.AvailabilityConfirmed,
                l.PublishedAtUtc,
                l.LastVerifiedFreshAtUtc,
                CoverImage = imgs.FirstOrDefault()?.Url,
                Images = imgs.Select(i => i.Url).ToList(),
                Facilities = string.IsNullOrWhiteSpace(l.FacilitiesJson) ? new List<string>() : JsonSerializer.Deserialize<List<string>>(l.FacilitiesJson) ?? new List<string>(),
                VerificationWarnings = BuildVerificationIndicators(l),
                Valuation = val is null ? null : new
                {
                    val.Id,
                    Classification = val.Classification.ToString(),
                    Confidence = val.Confidence.ToString(),
                    val.ConfidenceScore,
                    val.BenchmarkMedianRent,
                    val.EstimatedRangeLow,
                    val.EstimatedRangeHigh,
                    val.PriceDeviationPercent,
                    val.ComparableSampleCount,
                    PriceBasis = val.PriceBasis.ToString(),
                    val.GroundedExplanation,
                    val.NegotiationGuidance,
                    val.AssessedAtUtc
                }
            };
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = paged,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize)
        }));
    }

    [Authorize]
    [HttpGet("listings/{idOrSlug}")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetListingDetail(string idOrSlug, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        await SubscriptionAccessGuard.RequireTenantFeatureAsync(
            _db, _currentUser, uid, SubscriptionFeatureCatalog.TenantMarketplaceSearch, ct);

        PropertyListing? listing = Guid.TryParse(idOrSlug, out var gid)
            ? await _db.PropertyListings.AsNoTracking().Include(l => l.Images).FirstOrDefaultAsync(l => l.Id == gid, ct)
            : await _db.PropertyListings.AsNoTracking().Include(l => l.Images).FirstOrDefaultAsync(l => l.Slug == idOrSlug, ct);

        if (listing is null)
            throw new KeyNotFoundException("Listing not found.");

        if (listing.Status != ListingStatus.Published && !_currentUser.IsAdminOrSupport)
        {
            bool isOrgMember = await _db.UserOrganisationMemberships.AsNoTracking()
                .AnyAsync(m => m.OrganisationId == listing.OrganisationId && m.UserId == uid && m.IsActive, ct);
            if (!isOrgMember)
                throw new KeyNotFoundException("Listing not found.");
        }

        foreach (var img in listing.Images)
        {
            img.Url = await ResolveListingImageReadUrlAsync(img.Url, ct);
        }

        PropertyValuation? val = null;
        if (listing.LatestValuationId.HasValue)
        {
            val = await _db.PropertyValuations.AsNoTracking()
                .Include(v => v.Comparables)
                .FirstOrDefaultAsync(v => v.Id == listing.LatestValuationId.Value, ct);
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            Listing = listing,
            VerificationWarnings = BuildVerificationIndicators(listing),
            Valuation = val
        }));
    }

    [Authorize]
    [HttpPost("listings")]
    public async Task<ActionResult<ApiEnvelope<object>>> PublishListing([FromBody] PublishListingRequest req, CancellationToken ct)
    {
        if (req.AskingRent <= 0)
            throw new InvalidOperationException("Asking rent must be greater than zero.");

        Guid? targetPropId = req.PropertyId.HasValue && req.PropertyId.Value != Guid.Empty ? req.PropertyId : null;
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.ListingStaff, null, targetPropId, ct);
        var orgId = access.OrganisationId;
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.MarketplacePublishing, ct);
        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);

        if (req.PropertyId.HasValue && req.PropertyId.Value != Guid.Empty)
        {
            bool propOwned = await _db.Properties.AsNoTracking()
                .AnyAsync(p => p.Id == req.PropertyId.Value && p.OrganisationId == orgId && !p.IsDeleted, ct);
            if (!propOwned)
                throw new UnauthorizedAccessException("Selected property does not belong to your organisation.");
        }

        if (req.UnitId.HasValue && req.UnitId.Value != Guid.Empty)
        {
            bool unitOwned = await _db.Units.AsNoTracking()
                .AnyAsync(u => u.Id == req.UnitId.Value && u.OrganisationId == orgId && !u.IsDeleted, ct);
            if (!unitOwned)
                throw new UnauthorizedAccessException("Selected apartment does not belong to your organisation.");
        }

        // Potential duplicate detection (SRS FR-MKT-014)
        string dupSig = $"{req.State.Trim().ToLowerInvariant()}|{req.Neighbourhood.Trim().ToLowerInvariant()}|{req.StreetAddress.Trim().ToLowerInvariant()}|{req.Bedrooms}|{Math.Round(req.AskingRent)}";
        bool potentialDuplicate = await _db.PropertyListings.AsNoTracking()
            .AnyAsync(l => l.PotentialDuplicateSignature == dupSig && l.Status == ListingStatus.Published, ct);

        var listing = new PropertyListing
        {
            OrganisationId = orgId,
            PropertyId = req.PropertyId,
            UnitId = req.UnitId,
            PublishedByUserId = _currentUser.UserId!.Value,
            Title = req.Title.Trim(),
            Slug = $"{req.Title.Trim().ToLowerInvariant().Replace(" ", "-")}-{Guid.NewGuid().ToString("N")[..6]}",
            Description = req.Description.Trim(),
            PropertyType = req.PropertyType,
            Condition = req.Condition,
            Furnishing = req.Furnishing,
            Status = potentialDuplicate ? ListingStatus.PendingModeration : ListingStatus.Published,
            StreetAddress = req.StreetAddress,
            EstateName = req.EstateName,
            Neighbourhood = req.Neighbourhood.Trim(),
            CityOrLga = req.CityOrLga.Trim(),
            State = req.State.Trim(),
            Latitude = req.Latitude,
            Longitude = req.Longitude,
            Bedrooms = req.Bedrooms,
            Bathrooms = req.Bathrooms,
            Toilets = req.Toilets,
            FloorAreaSqm = req.FloorAreaSqm,
            AskingRent = decimal.Round(req.AskingRent, 2),
            ServiceCharge = decimal.Round(req.ServiceCharge, 2),
            CautionDeposit = decimal.Round(req.CautionDeposit, 2),
            RentFrequency = req.RentFrequency,
            FacilitiesJson = req.Facilities is null ? null : JsonSerializer.Serialize(req.Facilities),
            AttributionType = "DirectLandlord",
            AttributionName = org.Name,
            IsVerifiedSource = org.IsVerified,
            PotentialDuplicateSignature = dupSig,
            IsFlaggedPotentialDuplicate = potentialDuplicate
        };
        _db.PropertyListings.Add(listing);

        if (req.ImageUrls is not null && req.ImageUrls.Count > 0)
        {
            int idx = 0;
            foreach (var img in req.ImageUrls.Where(x => !string.IsNullOrWhiteSpace(x)))
            {
                string trimmed = img.Trim();
                if (trimmed.EndsWith('/') || trimmed.Contains("..", StringComparison.Ordinal))
                    throw new InvalidOperationException("Invalid listing image URL or storage key.");
                if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var imgUri))
                {
                    if (!trimmed.StartsWith($"organisations/{orgId:N}/", StringComparison.Ordinal))
                        throw new UnauthorizedAccessException("Access denied: Listing image key does not belong to your organisation.");
                }
                else if (!string.Equals(imgUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidOperationException("External listing image URLs must use HTTPS.");
                }

                _db.ListingImages.Add(new ListingImage
                {
                    PropertyListingId = listing.Id,
                    Url = trimmed,
                    Caption = listing.Title,
                    IsCover = idx == 0,
                    SortOrder = ++idx
                });
            }
        }

        var val = await _valuationEngine.EvaluateAsync(new ValuationSubjectInput(
            listing.Title, listing.State, listing.CityOrLga, listing.Neighbourhood, listing.EstateName,
            listing.PropertyType, listing.Condition, listing.Furnishing, listing.Bedrooms, listing.Bathrooms,
            listing.FloorAreaSqm, listing.AskingRent, listing.RentFrequency, listing.Latitude, listing.Longitude,
            listing.Has24HrSecurity, listing.HasStandbyGenerator, listing.Id), ct);
        _db.PropertyValuations.Add(val);
        listing.LatestValuationId = val.Id;

        _audit.EnqueueOutboxEvent(EventRoutingKeys.PropertyListingPublished, listing.Id, orgId);
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { Listing = listing, Valuation = val },
            potentialDuplicate ? "Listing submitted and queued for duplicate moderation review." : "Listing published with AI rental assessment."));
    }

    [Authorize]
    [HttpPost("listings/{id:guid}/enquiries")]
    public async Task<ActionResult<ApiEnvelope<object>>> SubmitEnquiry(Guid id, [FromBody] CreateListingEnquiryRequest req, CancellationToken ct)
    {
        var listing = await _db.PropertyListings.AsNoTracking()
                          .FirstOrDefaultAsync(l => l.Id == id && l.Status == ListingStatus.Published, ct)
                      ?? throw new KeyNotFoundException("Listing not found.");

        var enq = new ListingEnquiry
        {
            PropertyListingId = listing.Id,
            ProspectiveTenantUserId = _currentUser.UserId,
            EnquirerName = req.Name.Trim(),
            EnquirerEmail = req.Email.Trim(),
            EnquirerPhone = req.Phone.Trim(),
            Message = req.Message.Trim(),
            PreferredInspectionDateUtc = req.PreferredInspectionDateUtc
        };
        _db.ListingEnquiries.Add(enq);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, enq, "Enquiry delivered to verified landlord/agent."));
    }

    [Authorize]
    [HttpPost("listings/{id:guid}/report")]
    public async Task<ActionResult<ApiEnvelope<object>>> ReportListing(Guid id, [FromBody] ReportListingRequest req, CancellationToken ct)
    {
        var report = new ListingReport
        {
            PropertyListingId = id,
            ReporterUserId = _currentUser.UserId,
            ReasonCategory = req.ReasonCategory,
            Details = req.Details.Trim()
        };
        _db.ListingReports.Add(report);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, report, "Listing flagged for moderation review."));
    }

    // --- Tenant Pay-As-You-Go AI Credits & AI House Hunting ---
    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("ai-credits/config")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenantAiCreditConfig(CancellationToken ct)
    {
        var (pricePerCredit, minCredits) = await _houseHunting.GetTenantAiCreditPricingAsync(ct);
        int[] presetQuantities = [25, 50, 100, 250, 500];
        var bundles = presetQuantities.Select(q => new
        {
            Credits = q,
            PricePerCreditNgn = pricePerCredit,
            TotalAmountNgn = decimal.Round(q * pricePerCredit, 2)
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            PricePerCreditNgn = pricePerCredit,
            MinCreditPurchase = minCredits,
            Currency = "NGN",
            SuggestedBundles = bundles
        }));
    }

    [Authorize]
    [HttpGet("ai-credits/my-wallet")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMyAiCreditWalletAndUsage(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var (pricePerCredit, minCredits) = await _houseHunting.GetTenantAiCreditPricingAsync(ct);

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;

        var wallet = await _db.TenantAiCreditWallets.AsNoTracking()
            .FirstOrDefaultAsync(w => w.UserId == uid, ct);

        var purchases = await _db.TenantAiCreditPurchases.AsNoTracking()
            .Where(p => p.UserId == uid)
            .OrderByDescending(p => p.CreatedAtUtc)
            .Take(100)
            .Select(p => new
            {
                p.Id,
                Reference = p.PaymentReference,
                p.PaymentReference,
                p.CreditsPurchased,
                p.PricePerCreditNgn,
                p.AmountPaidNgn,
                p.Currency,
                p.ApplicationMode,
                p.ActualProviderMode,
                p.IsTestEntitlement,
                Status = p.PaymentStatus.ToString(),
                CompletedAtUtc = p.VerifiedAtUtc,
                p.VerifiedAtUtc,
                p.CreatedAtUtc
            })
            .ToListAsync(ct);

        var rawReqs = await _db.AIRequests.AsNoTracking()
            .Where(r => r.UserId == uid &&
                        r.OrganisationId == null &&
                        r.AssistantDomain.ToLower() != "agreement" &&
                        r.AssistantDomain.ToLower() != "maintenance" &&
                        r.AssistantDomain.ToLower() != "repair")
            .OrderByDescending(r => r.CreatedAtUtc)
            .Take(200)
            .ToListAsync(ct);

        var reqIds = rawReqs.Select(r => r.Id).ToList();
        var usageByReq = reqIds.Count == 0
            ? new Dictionary<Guid, Domain.Modules.AI.AIUsageRecord>()
            : (await _db.AIUsageRecords.AsNoTracking()
                .Where(u => reqIds.Contains(u.AIRequestId))
                .ToListAsync(ct))
                .GroupBy(u => u.AIRequestId)
                .ToDictionary(g => g.Key, g => g.First());

        // Never expose token counts, provider spend, profit margin %, or internal charge calculations to tenants
        var usageLogs = rawReqs.Select(r =>
        {
            var u = usageByReq.GetValueOrDefault(r.Id);
            decimal creditsDeducted = u?.CreditsUsed ?? 0m;
            return new
            {
                r.Id,
                r.CreatedAtUtc,
                r.AssistantDomain,
                PromptSummary = r.RedactedInputSummary,
                CreditsUsed = creditsDeducted,
                CreditsBalanceAfter = u?.CreditsBalanceAfter
            };
        }).ToList();

        decimal effectiveBalance = wallet is null
            ? 0m
            : (isLiveMode
                ? (wallet.LiveBalanceCredits > 0m || wallet.TestBalanceCredits > 0m ? wallet.LiveBalanceCredits : wallet.BalanceCredits)
                : wallet.BalanceCredits);

        return Ok(new ApiEnvelope<object>(true, new
        {
            BalanceCredits = effectiveBalance,
            LiveBalanceCredits = wallet?.LiveBalanceCredits ?? 0m,
            TestBalanceCredits = wallet?.TestBalanceCredits ?? 0m,
            ActiveEnvironmentMode = isLiveMode ? "LIVE" : "TEST",
            TotalCreditsPurchased = wallet?.TotalCreditsPurchased ?? 0m,
            TotalCreditsUsed = wallet?.TotalCreditsUsed ?? usageLogs.Sum(x => x.CreditsUsed),
            TotalAmountSpentNgn = isLiveMode ? (wallet?.TotalLiveAmountSpentNgn ?? 0m) : (wallet?.TotalAmountSpentNgn ?? 0m),
            TotalLiveAmountSpentNgn = wallet?.TotalLiveAmountSpentNgn ?? 0m,
            LastTopUpAtUtc = wallet?.LastTopUpAtUtc,
            LastUsedAtUtc = wallet?.LastUsedAtUtc,
            TotalRequests = usageLogs.Count,
            TotalAiCalls = usageLogs.Count,
            PricePerCreditNgn = pricePerCredit,
            MinCreditPurchase = minCredits,
            Purchases = purchases,
            UsageLogs = usageLogs
        }));
    }

    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("house-hunting/fee-config")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetUniformFeeConfig(CancellationToken ct)
    {
        var (pricePerCredit, minCredits) = await _houseHunting.GetTenantAiCreditPricingAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new
        {
            BillingModel = "AiCredits",
            PricePerCreditNgn = pricePerCredit,
            MinCreditPurchase = minCredits,
            InputTokensPerCredit = Domain.Modules.AI.AiCreditCalculator.InputTokensPerCredit,
            OutputTokensPerCredit = Domain.Modules.AI.AiCreditCalculator.OutputTokensPerCredit,
            OutputToInputWeight = Domain.Modules.AI.AiCreditCalculator.OutputToInputWeight
        }));
    }

    [Authorize]
    [HttpGet("house-hunting/purchases")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMyHouseHuntingEntitlements(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var wallet = await _db.TenantAiCreditWallets.AsNoTracking().FirstOrDefaultAsync(w => w.UserId == uid, ct);
        var creditPurchases = await _db.TenantAiCreditPurchases.AsNoTracking()
            .Where(p => p.UserId == uid)
            .OrderByDescending(p => p.CreatedAtUtc)
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Wallet = wallet,
            BalanceCredits = wallet?.BalanceCredits ?? 0m,
            CreditPurchases = creditPurchases
        }));
    }

    [Authorize]
    [HttpPost("house-hunting/parse-nl")]
    public async Task<ActionResult<ApiEnvelope<object>>> ParseNaturalLanguageRequirements([FromBody] AIChatRequest req, CancellationToken ct)
    {
        if (_currentUser.UserId.HasValue && !_currentUser.IsPlatformAdmin)
        {
            await _ai.EnsureTenantHasPositiveCreditsAsync(_currentUser.UserId.Value, ct);
        }

        var sw = System.Diagnostics.Stopwatch.StartNew();
        var (structured, questions) = await _houseHunting.ParseNaturalLanguageSearchAsync(req.Message, ct);
        sw.Stop();
        decimal? creditsUsed = null;
        decimal? balanceAfter = null;
        if (_currentUser.UserId.HasValue)
        {
            var tel = await _ai.RecordAiInteractionAsync(
                _currentUser.UserId.Value,
                null,
                "NLSearchParser",
                "parse_house_hunting_requirements",
                req.Message,
                JsonSerializer.Serialize(structured),
                false,
                (int)sw.ElapsedMilliseconds,
                "ogl-nl-parser-v2",
                ct: ct);
            creditsUsed = tel.CreditsUsed;
            balanceAfter = tel.CreditsBalanceAfter;
        }
        return Ok(new ApiEnvelope<object>(true, new
        {
            Criteria = structured,
            ClarificationQuestions = questions,
            CreditsUsed = creditsUsed,
            RemainingCreditBalance = balanceAfter
        }));
    }

    [Authorize]
    [HttpGet("house-hunting/requests")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMyHouseHuntingRequests(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var list = await _db.HouseHuntingRequests.AsNoTracking()
            .Include(r => r.Criteria)
            .Include(r => r.PreferredLocations)
            .Include(r => r.Matches)
            .Where(r => r.UserId == uid)
            .OrderByDescending(r => r.CreatedAtUtc)
            .Take(100)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpPost("house-hunting/requests")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateHouseHuntingRequest([FromBody] CreateHouseHuntingRequestDto dto, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;

        var wallet = await _db.TenantAiCreditWallets.AsNoTracking().FirstOrDefaultAsync(w => w.UserId == uid, ct);
        bool hasCredits = isLiveMode
            ? (wallet?.LiveBalanceCredits ?? 0m) > 0m
            : (wallet?.BalanceCredits ?? 0m) > 0m;

        var req = new HouseHuntingRequest
        {
            UserId = uid,
            EntitlementId = null,
            Title = string.IsNullOrWhiteSpace(dto.Title) ? "My Nigeria Property Search" : dto.Title.Trim(),
            NaturalLanguagePrompt = dto.NaturalLanguagePrompt,
            Status = hasCredits ? HouseHuntingRequestStatus.Active : HouseHuntingRequestStatus.PendingPayment,
            NextScheduledDiscoveryAtUtc = hasCredits ? DateTime.UtcNow : null
        };
        _db.HouseHuntingRequests.Add(req);

        _db.HouseHuntingCriteria.Add(new HouseHuntingCriteria
        {
            HouseHuntingRequestId = req.Id,
            LettingCategory = dto.LettingCategory,
            PropertyType = dto.PropertyType,
            PropertySubtype = dto.PropertySubtype,
            Keywords = dto.Keywords,
            MinBedrooms = dto.MinBedrooms,
            MaxBedrooms = dto.MaxBedrooms,
            MinBathrooms = dto.MinBathrooms,
            MinToilets = dto.MinToilets,
            MinParkingSpaces = dto.MinParkingSpaces,
            MinFloorAreaSqm = dto.MinFloorAreaSqm,
            MinBudget = dto.MinBudget,
            MaxBudget = dto.MaxBudget,
            MaxTotalPackage = dto.MaxTotalPackage,
            MaxServiceCharge = dto.MaxServiceCharge,
            PreferredFrequency = dto.PreferredFrequency,
            FurnishingPreference = dto.FurnishingPreference,
            MinimumCondition = dto.MinimumCondition,
            FloorLevelPreference = dto.FloorLevelPreference,
            AddedWithinDays = dto.AddedWithinDays,
            MarketedByPreference = dto.MarketedByPreference,
            RequireServiced = dto.RequireServiced,
            RequireFurnished = dto.RequireFurnished,
            RequireNewlyBuilt = dto.RequireNewlyBuilt,
            RequireBoysQuarters = dto.RequireBoysQuarters,
            RequireAllRoomsEnSuite = dto.RequireAllRoomsEnSuite,
            RequireGatedEstate = dto.RequireGatedEstate,
            RequirePrepaidMeter = dto.RequirePrepaidMeter,
            Require24HrSecurity = dto.Require24HrSecurity,
            RequireParking = dto.RequireParking,
            RequireConstantWater = dto.RequireConstantWater,
            RequireWaterTreatment = dto.RequireWaterTreatment,
            RequireBackupPower = dto.RequireBackupPower,
            RequireSolarInverter = dto.RequireSolarInverter,
            RequireFittedKitchen = dto.RequireFittedKitchen,
            RequireSwimmingPool = dto.RequireSwimmingPool,
            RequireGym = dto.RequireGym,
            RequireElevator = dto.RequireElevator,
            RequireCctv = dto.RequireCctv,
            RequireVideoTour = dto.RequireVideoTour,
            RequirePetFriendly = dto.RequirePetFriendly,
            RequireVerifiedDirectLandlord = dto.RequireVerifiedDirectLandlord
        });

        if (dto.Locations is not null)
        {
            int rank = 1;
            foreach (var loc in dto.Locations)
            {
                _db.HouseHuntingLocations.Add(new HouseHuntingLocation
                {
                    HouseHuntingRequestId = req.Id,
                    State = loc.State,
                    CityOrLga = loc.CityOrLga,
                    Neighbourhood = loc.Neighbourhood,
                    PriorityRank = rank++
                });
            }
        }

        await _db.SaveChangesAsync(ct);

        if (hasCredits)
        {
            await _houseHunting.ExecuteDiscoveryForRequestAsync(req.Id, "InitialActivationRun", ct);
        }

        return Ok(new ApiEnvelope<object>(true, req,
            hasCredits
                ? "Search profile activated and initial discovery completed."
                : "Search profile saved. Purchase AI credits to activate automated property discovery."));
    }

    [Authorize]
    [HttpGet("house-hunting/requests/{id:guid}/matches")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetRequestMatches(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var req = await _db.HouseHuntingRequests.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id && r.UserId == uid, ct)
                  ?? throw new KeyNotFoundException("Search request not found.");

        var rawMatches = await (
            from m in _db.HouseHuntingMatches.AsNoTracking()
            join l in _db.PropertyListings.AsNoTracking().Include(x => x.Images) on m.InternalListingId equals l.Id into ljoin
            from listing in ljoin.DefaultIfEmpty()
            join e in _db.ExternalListings.AsNoTracking() on m.ExternalListingId equals e.Id into ejoin
            from extListing in ejoin.DefaultIfEmpty()
            join v in _db.PropertyValuations.AsNoTracking() on m.ValuationId equals v.Id into vjoin
            from val in vjoin.DefaultIfEmpty()
            where m.HouseHuntingRequestId == req.Id
            orderby m.MatchScore descending, m.CreatedAtUtc descending
            select new
            {
                m.Id,
                m.MatchScore,
                PriceClassification = m.PriceClassification.ToString(),
                ValuationConfidence = m.ValuationConfidence.ToString(),
                m.SourceAttribution,
                IsBackgroundConnectorMatch = m.InternalListingId == null && m.ExternalListingId != null,
                CurrentUserAction = m.CurrentUserAction != null ? m.CurrentUserAction.ToString() : null,
                Listing = listing,
                ExtListing = extListing,
                Valuation = val
            }).ToListAsync(ct);

        var matches = rawMatches.Select(m =>
        {
            object? mappedListing = null;
            if (m.Listing is not null)
            {
                var imgs = m.Listing.Images.OrderBy(i => i.SortOrder).Select(i => i.Url).Where(u => !string.IsNullOrWhiteSpace(u)).ToList();
                mappedListing = new
                {
                    m.Listing.Id,
                    m.Listing.Slug,
                    m.Listing.Title,
                    m.Listing.Description,
                    PropertyType = m.Listing.PropertyType.ToString(),
                    m.Listing.PropertySubtype,
                    Condition = m.Listing.Condition.ToString(),
                    Furnishing = m.Listing.Furnishing.ToString(),
                    m.Listing.EstateName,
                    m.Listing.Neighbourhood,
                    m.Listing.CityOrLga,
                    m.Listing.State,
                    m.Listing.Bedrooms,
                    m.Listing.Bathrooms,
                    m.Listing.Toilets,
                    m.Listing.FloorAreaSqm,
                    m.Listing.AskingRent,
                    RentFrequency = m.Listing.RentFrequency.ToString(),
                    CoverImage = imgs.FirstOrDefault(),
                    Images = imgs,
                    AttributionName = m.Listing.AttributionName,
                    IsExternalConnectorAd = false
                };
            }
            else if (m.ExtListing is not null)
            {
                var extImgs = new List<string>();
                if (!string.IsNullOrWhiteSpace(m.ExtListing.MediaUrlsJson))
                {
                    try
                    {
                        var parsed = JsonSerializer.Deserialize<List<string>>(m.ExtListing.MediaUrlsJson);
                        if (parsed is not null) extImgs.AddRange(parsed.Where(u => !string.IsNullOrWhiteSpace(u)));
                    }
                    catch { }
                }
                if (extImgs.Count == 0 && !string.IsNullOrWhiteSpace(m.ExtListing.CoverImageUrl))
                    extImgs.Add(m.ExtListing.CoverImageUrl);

                mappedListing = new
                {
                    Id = m.ExtListing.Id,
                    Title = m.ExtListing.Title,
                    Description = m.ExtListing.RawDescriptionUntrusted,
                    PropertyType = m.ExtListing.PropertyType.ToString(),
                    Condition = m.ExtListing.Condition.ToString(),
                    Furnishing = m.ExtListing.Furnishing.ToString(),
                    EstateName = m.ExtListing.EstateName,
                    Neighbourhood = m.ExtListing.Neighbourhood,
                    CityOrLga = m.ExtListing.CityOrLga,
                    State = m.ExtListing.State,
                    Bedrooms = m.ExtListing.Bedrooms,
                    Bathrooms = m.ExtListing.Bathrooms,
                    FloorAreaSqm = m.ExtListing.FloorAreaSqm,
                    AskingRent = m.ExtListing.AskingRent,
                    RentFrequency = m.ExtListing.RentFrequency.ToString(),
                    SourceUrl = m.ExtListing.SourceUrl,
                    CoverImage = extImgs.FirstOrDefault() ?? m.ExtListing.CoverImageUrl,
                    Images = extImgs,
                    MediaUrlsJson = m.ExtListing.MediaUrlsJson,
                    AttributionName = m.ExtListing.AttributionText,
                    IsExternalConnectorAd = true
                };
            }

            return new
            {
                m.Id,
                m.MatchScore,
                m.PriceClassification,
                m.ValuationConfidence,
                m.SourceAttribution,
                m.IsBackgroundConnectorMatch,
                m.CurrentUserAction,
                Listing = mappedListing,
                m.Valuation
            };
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Request = req,
            LastDiscoveryRunAtUtc = req.LastDiscoveryRunAtUtc,
            Matches = matches
        }));
    }

    [Authorize]
    [HttpPost("house-hunting/requests/{id:guid}/run-discovery")]
    public async Task<ActionResult<ApiEnvelope<object>>> TriggerManualDiscovery(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var req = await _db.HouseHuntingRequests.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id && r.UserId == uid, ct)
                  ?? throw new KeyNotFoundException("Search request not found.");

        var run = await _houseHunting.ExecuteDiscoveryForRequestAsync(req.Id, "ManualEntitlementRun", ct);
        return Ok(new ApiEnvelope<object>(true, run, $"Discovery completed ({run.NewMatchesSaved} new match(es) saved)."));
    }

    [Authorize]
    [HttpPost("house-hunting/requests/{id:guid}/pause")]
    public async Task<ActionResult<ApiEnvelope<object>>> PauseRequest(Guid id, CancellationToken ct)
    {
        var req = await _db.HouseHuntingRequests.FirstOrDefaultAsync(r => r.Id == id && r.UserId == _currentUser.UserId!.Value, ct)
                  ?? throw new KeyNotFoundException("Request not found.");
        req.Status = HouseHuntingRequestStatus.Paused;
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, req, "Discovery paused."));
    }

    [Authorize]
    [HttpPost("house-hunting/requests/{id:guid}/resume")]
    public async Task<ActionResult<ApiEnvelope<object>>> ResumeRequest(Guid id, CancellationToken ct)
    {
        var req = await _db.HouseHuntingRequests.FirstOrDefaultAsync(r => r.Id == id && r.UserId == _currentUser.UserId!.Value, ct)
                  ?? throw new KeyNotFoundException("Request not found.");
        req.Status = HouseHuntingRequestStatus.Active;
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, req, "Discovery resumed."));
    }

    [Authorize]
    [HttpGet("house-hunting/shortlist")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetShortlist(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var items = await (
            from s in _db.HouseHuntingShortlists.AsNoTracking()
            join l in _db.PropertyListings.AsNoTracking() on s.PropertyListingId equals l.Id
            where s.UserId == uid
            orderby s.CreatedAtUtc descending
            select new { s.Id, s.PersonalNotes, s.CreatedAtUtc, Listing = l }
        ).ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, items));
    }

    [Authorize]
    [HttpPost("house-hunting/shortlist/{listingId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleShortlist(Guid listingId, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var existing = await _db.HouseHuntingShortlists.FirstOrDefaultAsync(s => s.UserId == uid && s.PropertyListingId == listingId, ct);
        if (existing is not null)
        {
            _db.HouseHuntingShortlists.Remove(existing);
            await _db.SaveChangesAsync(ct);
            return Ok(new ApiEnvelope<object>(true, new { Shortlisted = false }, "Removed from shortlist."));
        }

        var item = new HouseHuntingShortlist { UserId = uid, PropertyListingId = listingId };
        _db.HouseHuntingShortlists.Add(item);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { Shortlisted = true, Item = item }, "Added to shortlist."));
    }

    // --- Valuation & AI Endpoints ---
    [AllowAnonymous]
    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("expensive-public")]
    [HttpPost("valuations/evaluate")]
    [HttpPost("ai/property-assessment")]
    public async Task<ActionResult<ApiEnvelope<object>>> EvaluateCustomRent([FromBody] EvaluateCustomRentRequest req, CancellationToken ct)
    {
        if (req.AskingRent <= 0m)
            throw new InvalidOperationException("Asking rent must be greater than zero.");
        if (string.IsNullOrWhiteSpace(req.State) || string.IsNullOrWhiteSpace(req.Neighbourhood))
            throw new InvalidOperationException("State and neighbourhood are required for rental valuation.");
        if (req.Bedrooms < 0 || req.Bedrooms > 25)
            throw new InvalidOperationException("Bedrooms must be between 0 and 25.");
        var valuation = await _valuationEngine.EvaluateAsync(new ValuationSubjectInput(
            SubjectTitle: $"{req.Bedrooms}-Bedroom {req.PropertyType} in {req.Neighbourhood}",
            State: req.State,
            CityOrLga: req.CityOrLga,
            Neighbourhood: req.Neighbourhood,
            EstateName: null,
            PropertyType: req.PropertyType,
            Condition: req.Condition,
            Furnishing: req.Furnishing,
            Bedrooms: req.Bedrooms,
            Bathrooms: req.Bathrooms,
            FloorAreaSqm: null,
            AskingRent: req.AskingRent,
            RentFrequency: req.RentFrequency,
            Latitude: req.Latitude,
            Longitude: req.Longitude), ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            valuation.Id,
            Classification = valuation.Classification.ToString(),
            Confidence = valuation.Confidence.ToString(),
            valuation.ConfidenceScore,
            valuation.AskingRentAnnualised,
            valuation.BenchmarkMedianRent,
            valuation.EstimatedRangeLow,
            valuation.EstimatedRangeHigh,
            valuation.PriceDeviationPercent,
            valuation.ComparableSampleCount,
            valuation.OutliersExcludedCount,
            valuation.BenchmarkLocationScope,
            PriceBasis = valuation.PriceBasis.ToString(),
            valuation.AlgorithmVersion,
            valuation.GroundedExplanation,
            valuation.NegotiationGuidance,
            Comparables = valuation.Comparables.Select(c => new
            {
                c.Title,
                c.Neighbourhood,
                c.CityOrLga,
                c.Bedrooms,
                c.AnnualisedRent,
                c.SimilarityWeight,
                c.SelectionRationale,
                c.DataSourceName,
                PriceBasis = c.PriceBasis.ToString(),
                c.WasExcludedAsOutlier
            })
        }));
    }

    [Authorize]
    [HttpGet("valuations/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetValuationById(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var val = await _db.PropertyValuations.AsNoTracking()
            .Include(v => v.Comparables)
            .FirstOrDefaultAsync(v => v.Id == id, ct)
            ?? throw new KeyNotFoundException("Valuation not found.");

        if (!_currentUser.IsAdminOrSupport)
        {
            if (val.InternalListingId.HasValue)
            {
                var listingMeta = await _db.PropertyListings.AsNoTracking()
                    .Where(l => l.Id == val.InternalListingId.Value)
                    .Select(l => new { l.OrganisationId, l.Status })
                    .FirstOrDefaultAsync(ct);
                if (listingMeta is null)
                    throw new KeyNotFoundException("Valuation not found.");
                if (listingMeta.Status != ListingStatus.Published)
                {
                    bool isMember = await _db.UserOrganisationMemberships.AsNoTracking()
                        .AnyAsync(m => m.OrganisationId == listingMeta.OrganisationId && m.UserId == uid && m.IsActive, ct);
                    if (!isMember)
                        throw new UnauthorizedAccessException("Not authorised to view valuation for an unpublished listing.");
                }
            }
            else if (val.PropertyId.HasValue)
            {
                var propOrgId = await _db.Properties.AsNoTracking()
                    .Where(p => p.Id == val.PropertyId.Value)
                    .Select(p => (Guid?)p.OrganisationId)
                    .FirstOrDefaultAsync(ct);
                if (!propOrgId.HasValue)
                    throw new KeyNotFoundException("Valuation not found.");
                bool isMember = await _db.UserOrganisationMemberships.AsNoTracking()
                    .AnyAsync(m => m.OrganisationId == propOrgId.Value && m.UserId == uid && m.IsActive, ct);
                if (!isMember)
                    throw new UnauthorizedAccessException("Not authorised to view this private property valuation.");
            }
        }

        return Ok(new ApiEnvelope<object>(true, val));
    }

    [Authorize]
    [EnableRateLimiting("ai-strict")]
    [HttpPost("valuations/compare")]
    [HttpPost("ai/property-comparison")]
    public async Task<ActionResult<ApiEnvelope<PropertyComparisonResultDto>>> CompareProperties([FromBody] ComparePropertiesRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        bool isLandlordMember = await _db.UserOrganisationMemberships.AsNoTracking()
            .AnyAsync(m => m.UserId == uid && m.IsActive, ct);
        if (!_currentUser.IsPlatformAdmin && !isLandlordMember)
        {
            await _ai.EnsureTenantHasPositiveCreditsAsync(uid, ct);
        }

        var result = await _ai.ComparePropertiesAsync(uid, req.ListingIds, ct);
        return Ok(new ApiEnvelope<PropertyComparisonResultDto>(true, result));
    }

    private static bool ShouldFetchExternalMarketComparablesForLandlord(string? message)
    {
        if (string.IsNullOrWhiteSpace(message)) return false;
        string lower = message.ToLowerInvariant();
        return lower.Contains("compare") ||
               lower.Contains("compar") ||
               lower.Contains("benchmark") ||
               lower.Contains("competitive") ||
               lower.Contains("market") ||
               lower.Contains("other landlord") ||
               lower.Contains("peer") ||
               lower.Contains("external") ||
               lower.Contains("portal") ||
               lower.Contains("outside") ||
               lower.Contains("fair rent") ||
               lower.Contains("price") ||
               lower.Contains("pricing");
    }

    private async Task<(List<AssistantRecommendedAdDto>? LiveAds, int PromptTokens, int CompletionTokens)>
        TryScrapeExternalComparablesForLandlordAsync(Guid orgId, AIChatRequest req, CancellationToken ct)
    {
        if (_liveScraper is null || !ShouldFetchExternalMarketComparablesForLandlord(req.Message))
            return (null, 0, 0);

        var activeConns = await _db.SourceConnectors.AsNoTracking()
            .Include(c => c.Source)
            .Where(c => !c.IsDisabled &&
                        c.ExtractionEnabled &&
                        c.ConnectorImplementationKey != "InternalMarketplace" &&
                        c.Source != null &&
                        c.Source.IsEnabled &&
                        c.Source.Code != "NG-PARTNER-FEED")
            .OrderBy(c => c.Source!.Code)
            .Take(3)
            .ToListAsync(ct);

        if (activeConns.Count == 0)
            return (null, 0, 0);

        var primaryProp = await _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && !p.IsDeleted)
            .OrderBy(p => p.CreatedAtUtc)
            .Select(p => new { p.Id, p.State, p.Neighbourhood })
            .FirstOrDefaultAsync(ct);

        int defaultBeds = primaryProp is null
            ? 3
            : (await _db.Units.AsNoTracking()
                .Where(u => u.OrganisationId == orgId && u.PropertyId == primaryProp.Id && !u.IsDeleted && u.Bedrooms > 0)
                .Select(u => (int?)u.Bedrooms)
                .FirstOrDefaultAsync(ct) ?? 3);

        string targetState = !string.IsNullOrWhiteSpace(req.State)
            ? req.State!
            : (primaryProp?.State ?? "Lagos");
        string targetArea = primaryProp?.Neighbourhood ?? "Lekki Phase 1";
        string searchQuery = $"{defaultBeds} bedroom apartment in {targetArea}, {targetState}";

        try
        {
            using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            linkedCts.CancelAfter(TimeSpan.FromSeconds(6));

            var parallelRes = await _liveScraper.ScrapeConnectorsInParallelAsync(
                activeConns,
                searchQuery,
                targetState,
                maxAdsPerConnector: 3,
                aiEngine: "default",
                ollamaModel: null,
                persistToBackgroundPool: false,
                ct: linkedCts.Token,
                logAiUsage: false);

            var ads = parallelRes
                .SelectMany(r => r.Ads)
                .Select(a => new AssistantRecommendedAdDto(
                    Id: $"{a.SourceCode}-{a.ExternalRecordId}",
                    Title: a.Title,
                    SourceName: a.SourceName,
                    SourceCode: a.SourceCode,
                    EvidenceUrl: a.EvidenceUrl,
                    InternalSlug: null,
                    CoverImageUrl: a.CoverImageUrl,
                    MediaUrls: a.MediaUrls,
                    Summary: a.AiSummary,
                    Location: $"{(string.IsNullOrWhiteSpace(a.EstateName) ? "" : $"{a.EstateName}, ")}{a.Neighbourhood}, {a.CityOrLga}, {a.State}",
                    Bedrooms: a.Bedrooms,
                    Bathrooms: a.Bathrooms,
                    FloorAreaSqm: a.FloorAreaSqm,
                    AskingRent: a.AskingRent,
                    BenchmarkMedianRent: a.BenchmarkMedianRent > 0 ? a.BenchmarkMedianRent : null,
                    PriceClassification: a.AiPriceClassification,
                    MatchScorePercent: a.MatchScorePercent,
                    Facilities: a.Facilities))
                .ToList();

            return (
                ads,
                parallelRes.Sum(r => r.PromptTokensUsed),
                parallelRes.Sum(r => r.CompletionTokensUsed));
        }
        catch
        {
            return (null, 0, 0);
        }
    }

    private async Task<AIChatResponseDto> ExecuteChatWithAiInternalAsync(
        Guid uid,
        AIChatRequest req,
        bool isHouseHuntingRoute,
        Func<string, Task>? onStatusAsync,
        CancellationToken ct)
    {
        bool isLandlordDomain = string.Equals(req.AssistantDomain, "Landlord", StringComparison.OrdinalIgnoreCase) ||
                                string.Equals(req.AssistantDomain, "Finance", StringComparison.OrdinalIgnoreCase) ||
                                req.OrganisationId.HasValue;

        if (isLandlordDomain)
        {
            var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, req.OrganisationId, ct);
            var ent = await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
                _db, _currentUser, orgId, SubscriptionFeatureCatalog.LandlordAiAssistant, ct);
            if (!_currentUser.IsPlatformAdmin && ent.Usage.UsedAiRequestsThisMonth >= ent.Limits.MonthlyAiRequestsAllowance)
            {
                throw new InvalidOperationException(
                    $"Monthly AI assistant quota reached ({ent.Usage.UsedAiRequestsThisMonth}/{ent.Limits.MonthlyAiRequestsAllowance}) on your '{ent.PlanName}' package.");
            }

            var aiSettings = await _ai.ResolvePlatformAiSettingsAsync(ct);
            bool landlordSupportsWeb = OgaLandLord.Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing(
                aiSettings.LandlordAiProvider,
                aiSettings.LandlordAiModel);

            List<AssistantRecommendedAdDto>? landlordExtAds = null;
            int llScraperPTok = 0;
            int llScraperCTok = 0;

            if (landlordSupportsWeb)
            {
                if (onStatusAsync is not null)
                {
                    await onStatusAsync(
                        ShouldFetchExternalMarketComparablesForLandlord(req.Message)
                            ? "Checking your properties and local rental prices…"
                            : "Reviewing your portfolio…");
                }
                (landlordExtAds, llScraperPTok, llScraperCTok) =
                    await TryScrapeExternalComparablesForLandlordAsync(orgId, req, ct);
            }
            else if (onStatusAsync is not null)
            {
                await onStatusAsync("Reviewing your properties and tenancy records…");
            }

            return await _ai.ChatAsync(
                uid,
                req with { OrganisationId = orgId },
                ct,
                liveScrapedAds: landlordSupportsWeb ? landlordExtAds : null,
                extraPromptTokens: llScraperPTok,
                extraCompletionTokens: llScraperCTok);
        }

        // Tenant AI Request: Explain Agreement AI is removed on the Tenant module — route Tenant AI strictly to House-Hunting!
        if (string.Equals(req.AssistantDomain, "Agreement", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException(
                "Agreement explanation AI is no longer available on the Tenant module. Use the AI Assistant to search rentals and check local prices.");
        }

        if (!_currentUser.IsPlatformAdmin)
        {
            await _ai.EnsureTenantHasPositiveCreditsAsync(uid, ct);
        }

        if (onStatusAsync is not null)
            await onStatusAsync("Understanding your exact search details…");

        var nanoPrompt = await _ai.RephraseTenantSearchWithNanoAsync(req.Message, req.State, req.History, ct);
        string? effectiveSearchState = !string.IsNullOrWhiteSpace(req.State) && !string.Equals(req.State.Trim(), "ALL", StringComparison.OrdinalIgnoreCase)
            ? req.State.Trim()
            : nanoPrompt.State;

        if (onStatusAsync is not null)
        {
            string locHint = !string.IsNullOrWhiteSpace(effectiveSearchState) ? $" in {effectiveSearchState}" : string.Empty;
            await onStatusAsync($"Finding matching homes{locHint} and checking local rents…");
        }

        List<AssistantRecommendedAdDto>? liveAds = null;
        int scraperPromptTokens = nanoPrompt.PromptTokensUsed;
        int scraperCompletionTokens = nanoPrompt.CompletionTokensUsed;

        if (_liveScraper is not null)
        {
            var activeConns = await _db.SourceConnectors.AsNoTracking()
                .Include(c => c.Source)
                .Where(c => !c.IsDisabled &&
                            c.ConnectorImplementationKey != "InternalMarketplace" &&
                            c.Source != null &&
                            c.Source.IsEnabled &&
                            c.Source.Code != "NG-PARTNER-FEED")
                .OrderBy(c => c.Source!.Code)
                .ToListAsync(ct);

            if (activeConns.Count > 0)
            {
                if (onStatusAsync is not null)
                    await onStatusAsync($"Searching Oga-Landlord and {activeConns.Count} external data connectors…");

                try
                {
                    using var scrapeCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    scrapeCts.CancelAfter(TimeSpan.FromSeconds(22));

                    var parallelRes = await _liveScraper.ScrapeConnectorsInParallelAsync(
                        activeConns,
                        nanoPrompt.RephrasedPrompt,
                        effectiveSearchState,
                        maxAdsPerConnector: 4,
                        aiEngine: "default",
                        ollamaModel: null,
                        persistToBackgroundPool: false,
                        ct: scrapeCts.Token,
                        logAiUsage: false,
                        preParsedPrompt: nanoPrompt);

                    scraperPromptTokens += parallelRes.Sum(r => r.PromptTokensUsed);
                    scraperCompletionTokens += parallelRes.Sum(r => r.CompletionTokensUsed);

                    liveAds = parallelRes
                        .SelectMany(r => r.Ads)
                        .Select(a => new AssistantRecommendedAdDto(
                            Id: $"{a.SourceCode}-{a.ExternalRecordId}",
                            Title: a.Title,
                            SourceName: a.SourceName,
                            SourceCode: a.SourceCode,
                            EvidenceUrl: a.EvidenceUrl,
                            InternalSlug: null,
                            CoverImageUrl: a.CoverImageUrl,
                            MediaUrls: a.MediaUrls,
                            Summary: a.AiSummary,
                            Location: $"{(string.IsNullOrWhiteSpace(a.EstateName) ? "" : $"{a.EstateName}, ")}{a.Neighbourhood}, {a.CityOrLga}, {a.State}",
                            Bedrooms: a.Bedrooms,
                            Bathrooms: a.Bathrooms,
                            FloorAreaSqm: a.FloorAreaSqm,
                            AskingRent: a.AskingRent,
                            BenchmarkMedianRent: a.BenchmarkMedianRent > 0 ? a.BenchmarkMedianRent : null,
                            PriceClassification: a.AiPriceClassification,
                            MatchScorePercent: a.MatchScorePercent,
                            Facilities: a.Facilities))
                        .ToList();
                }
                catch
                {
                    // Continue gracefully with verified internal & indexed pool listings if live network portals time out
                }
            }
        }

        var hhResp = await _ai.ChatAsync(
            uid,
            req with { AssistantDomain = "HouseHunting", State = effectiveSearchState },
            ct,
            liveAds,
            bypassPaidHouseHuntingCheck: _currentUser.IsPlatformAdmin,
            extraPromptTokens: scraperPromptTokens,
            extraCompletionTokens: scraperCompletionTokens,
            preParsedPrompt: nanoPrompt);

        // Hide internal token counts from non-admin clients so calculation details are never exposed to tenants
        return _currentUser.IsPlatformAdmin
            ? hhResp
            : hhResp with { PromptTokens = null, CompletionTokens = null };
    }

    [Authorize]
    [EnableRateLimiting("ai-strict")]
    [HttpPost("house-hunting/ai-assistant/chat")]
    [HttpPost("ai/chat")]
    public async Task<ActionResult<ApiEnvelope<AIChatResponseDto>>> ChatWithAi([FromBody] AIChatRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        bool isHouseHuntingRoute = HttpContext?.Request.Path.Value?.Contains("house-hunting/ai-assistant", StringComparison.OrdinalIgnoreCase) == true;
        using var deadlineCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadlineCts.CancelAfter(TimeSpan.FromSeconds(65));
        var reply = await ExecuteChatWithAiInternalAsync(uid, req, isHouseHuntingRoute, null, deadlineCts.Token);
        return Ok(new ApiEnvelope<AIChatResponseDto>(true, reply));
    }

    [Authorize]
    [EnableRateLimiting("ai-strict")]
    [HttpPost("ai/chat/stream")]
    public async Task StreamChatWithAi([FromBody] AIChatRequest req, CancellationToken ct)
    {
        Response.StatusCode = StatusCodes.Status200OK;
        Response.ContentType = "text/event-stream; charset=utf-8";
        Response.Headers["Cache-Control"] = "no-cache";
        Response.Headers["X-Accel-Buffering"] = "no";

        var jsonOpts = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        };

        using var sseLock = new SemaphoreSlim(1, 1);
        async Task WriteSseAsync(string eventType, object data)
        {
            string payload = JsonSerializer.Serialize(new { type = eventType, data }, jsonOpts);
            byte[] bytes = System.Text.Encoding.UTF8.GetBytes($"data: {payload}\n\n");
            await sseLock.WaitAsync(ct);
            try
            {
                await Response.Body.WriteAsync(bytes, ct);
                await Response.Body.FlushAsync(ct);
            }
            finally
            {
                sseLock.Release();
            }
        }

        try
        {
            var uid = _currentUser.UserId!.Value;
            using var deadlineCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadlineCts.CancelAfter(TimeSpan.FromSeconds(65));

            var reply = await ExecuteChatWithAiInternalAsync(
                uid,
                req,
                isHouseHuntingRoute: string.Equals(req.AssistantDomain, "HouseHunting", StringComparison.OrdinalIgnoreCase),
                async statusMsg => await WriteSseAsync("status", new { message = statusMsg }),
                deadlineCts.Token);

            // Emit chunks immediately without artificial per-word Task.Delay thread/connection holding
            var wordMatches = System.Text.RegularExpressions.Regex.Matches(reply.ReplyMarkdown ?? string.Empty, @"\S+\s*");
            int idx = 0;
            while (idx < wordMatches.Count && !ct.IsCancellationRequested)
            {
                const int chunkWords = 8;
                var sbChunk = new System.Text.StringBuilder();
                for (int k = 0; k < chunkWords && idx < wordMatches.Count; k++, idx++)
                {
                    sbChunk.Append(wordMatches[idx].Value);
                }
                await WriteSseAsync("delta", new { token = sbChunk.ToString() });
            }

            await WriteSseAsync("complete", reply);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Client disconnected cleanly
        }
        catch (OperationCanceledException)
        {
            await WriteSseAsync("error", new { message = "The AI assistant timed out while gathering data. Please try a narrower request." });
        }
        catch (Exception ex)
        {
            string safeMessage = ex is InvalidOperationException or UnauthorizedAccessException
                ? ex.Message
                : "The AI assistant encountered an error while processing your request. Please try again.";
            await WriteSseAsync("error", new { message = safeMessage });
        }
    }

    // -------------------------------------------------------------------------
    // Human-in-the-Loop (HITL) Tenant Outreach Approval Endpoints
    // -------------------------------------------------------------------------

    private async Task<bool> IsAuthorizedForOrganisationAsync(Guid userId, Guid orgId, CancellationToken ct)
    {
        if (_currentUser.IsPlatformAdmin) return true;
        bool isOwner = await _db.Organisations.AsNoTracking()
            .AnyAsync(o => o.Id == orgId && o.OwnerUserId == userId, ct);
        if (isOwner) return true;
        return await _db.UserOrganisationMemberships.AsNoTracking()
            .AnyAsync(m => m.OrganisationId == orgId && m.UserId == userId && m.IsActive, ct);
    }

    private async Task<AiPendingTenantMessageDto?> ResolvePendingApprovalAsync(
        Guid approvalId,
        Guid? fallbackOrgId,
        Guid? fallbackTenantId,
        string? fallbackSubject,
        string? fallbackBody,
        IReadOnlyList<string>? fallbackChannels,
        CancellationToken ct)
    {
        var cached = GroundedAIOrchestrator.GetPendingApproval(approvalId);
        if (cached is not null)
            return cached;

        string idKey = approvalId.ToString();
        var auditRows = await _db.AuditLogs.AsNoTracking()
            .Where(a => a.EntityId == idKey &&
                        (a.Action == "AI.TenantMessageDraftedForApproval" ||
                         a.Action == "AI.TenantMessageApprovedAndSent" ||
                         a.Action == "AI.TenantMessageRejected"))
            .OrderByDescending(a => a.CreatedAtUtc)
            .ToListAsync(ct);

        string resolvedStatus = auditRows.Any(a => a.Action == "AI.TenantMessageApprovedAndSent")
            ? "ApprovedAndSent"
            : auditRows.Any(a => a.Action == "AI.TenantMessageRejected")
                ? "Rejected"
                : "PendingApproval";

        var draftAudit = auditRows.FirstOrDefault(a => a.Action == "AI.TenantMessageDraftedForApproval");
        if (draftAudit is not null && !string.IsNullOrWhiteSpace(draftAudit.MetadataJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(draftAudit.MetadataJson);
                var root = doc.RootElement;
                Guid orgId = root.TryGetProperty("OrganisationId", out var oProp) && oProp.TryGetGuid(out var og)
                    ? og
                    : (draftAudit.OrganisationId ?? Guid.Empty);
                Guid tenantId = root.TryGetProperty("TenantId", out var tProp) && tProp.TryGetGuid(out var tg)
                    ? tg
                    : Guid.Empty;
                if (orgId != Guid.Empty && tenantId != Guid.Empty)
                {
                    Guid? tenantUserId = root.TryGetProperty("TenantUserId", out var tuProp) && tuProp.TryGetGuid(out var tug) ? tug : null;
                    string tenantName = root.TryGetProperty("TenantName", out var tn) ? tn.GetString() ?? "Tenant" : "Tenant";
                    string tenantEmail = root.TryGetProperty("TenantEmail", out var te) ? te.GetString() ?? string.Empty : string.Empty;
                    string? tenantPhone = root.TryGetProperty("TenantPhone", out var tp) ? tp.GetString() : null;
                    string? propertyName = root.TryGetProperty("PropertyName", out var pn) ? pn.GetString() : null;
                    string? apartment = root.TryGetProperty("Apartment", out var ap) ? ap.GetString() : null;
                    string subj = root.TryGetProperty("Subject", out var sj) ? sj.GetString() ?? "Message from Your Landlord" : "Message from Your Landlord";
                    string body = root.TryGetProperty("Body", out var bd) ? bd.GetString() ?? string.Empty : string.Empty;
                    var chList = new List<string>();
                    if (root.TryGetProperty("Channels", out var chArr) && chArr.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var c in chArr.EnumerateArray())
                        {
                            if (c.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(c.GetString()))
                                chList.Add(c.GetString()!);
                        }
                    }
                    if (chList.Count == 0) chList.Add("Email");

                    var restored = new AiPendingTenantMessageDto(
                        ApprovalId: approvalId,
                        OrganisationId: orgId,
                        TenantId: tenantId,
                        TenantUserId: tenantUserId,
                        TenantName: tenantName,
                        TenantEmail: tenantEmail,
                        TenantPhone: tenantPhone,
                        PropertyName: propertyName,
                        Apartment: apartment,
                        Channels: chList,
                        Subject: subj,
                        Body: body,
                        Status: resolvedStatus,
                        CreatedAtUtc: draftAudit.CreatedAtUtc);

                    GroundedAIOrchestrator.UpsertPendingApproval(restored);
                    return restored;
                }
            }
            catch { }
        }

        // Fallback for drafts created before DB persistence or loaded from client storage:
        // verify tenant belongs to the specified organisation directly in PostgreSQL.
        if (fallbackOrgId.HasValue && fallbackOrgId.Value != Guid.Empty &&
            fallbackTenantId.HasValue && fallbackTenantId.Value != Guid.Empty)
        {
            var tenant = await _db.Tenants.AsNoTracking()
                .FirstOrDefaultAsync(t => t.Id == fallbackTenantId.Value && t.OrganisationId == fallbackOrgId.Value, ct);
            if (tenant is not null)
            {
                var tenancyInfo = await (
                    from tc in _db.Tenancies.AsNoTracking()
                    join p in _db.Properties.AsNoTracking() on tc.PropertyId equals p.Id
                    join u in _db.Units.AsNoTracking() on tc.UnitId equals u.Id
                    where tc.OrganisationId == fallbackOrgId.Value && tc.TenantId == tenant.Id
                    orderby tc.CreatedAtUtc descending
                    select new { PropertyName = p.Name, Apartment = u.UnitNumber }
                ).FirstOrDefaultAsync(ct);

                var reconstructed = new AiPendingTenantMessageDto(
                    ApprovalId: approvalId,
                    OrganisationId: fallbackOrgId.Value,
                    TenantId: tenant.Id,
                    TenantUserId: tenant.UserId,
                    TenantName: tenant.FullName,
                    TenantEmail: tenant.Email,
                    TenantPhone: tenant.PhoneNumber,
                    PropertyName: tenancyInfo?.PropertyName,
                    Apartment: tenancyInfo?.Apartment,
                    Channels: fallbackChannels is { Count: > 0 } ? fallbackChannels : new[] { "Email" },
                    Subject: string.IsNullOrWhiteSpace(fallbackSubject) ? "Message from Your Landlord" : fallbackSubject.Trim(),
                    Body: fallbackBody?.Trim() ?? string.Empty,
                    Status: resolvedStatus,
                    CreatedAtUtc: DateTime.UtcNow);

                GroundedAIOrchestrator.UpsertPendingApproval(reconstructed);
                return reconstructed;
            }
        }

        return null;
    }

    [Authorize]
    [HttpPost("ai/approvals/{approvalId:guid}/approve")]
    public async Task<ActionResult<ApiEnvelope<object>>> ApprovePendingTenantMessage(
        Guid approvalId,
        [FromBody] ApproveTenantMessageRequest? req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var draft = await ResolvePendingApprovalAsync(
            approvalId,
            req?.OrganisationId,
            req?.TenantId,
            req?.Subject,
            req?.Body,
            req?.Channels,
            ct);
        if (draft is null)
            return NotFound(new ApiEnvelope<object>(false, null, "Approval request not found or has expired. Ask the assistant to draft a fresh message."));

        if (!await IsAuthorizedForOrganisationAsync(uid, draft.OrganisationId, ct))
            return StatusCode(StatusCodes.Status403Forbidden, new ApiEnvelope<object>(false, null, "You are not authorised to approve messages for this organisation."));

        if (!string.Equals(draft.Status, "PendingApproval", StringComparison.OrdinalIgnoreCase))
            return Conflict(new ApiEnvelope<object>(false, new { draft.ApprovalId, draft.Status }, $"This draft has already been processed ({draft.Status})."));

        string finalSubject = string.IsNullOrWhiteSpace(req?.Subject) ? draft.Subject : req!.Subject!.Trim();
        string finalBody = string.IsNullOrWhiteSpace(req?.Body) ? draft.Body : req!.Body!.Trim();
        if (string.IsNullOrWhiteSpace(finalBody))
            return BadRequest(new ApiEnvelope<object>(false, null, "Message body cannot be empty."));

        var rawChannels = req?.Channels is { Count: > 0 } ? req.Channels : draft.Channels.ToList();
        var finalChannels = rawChannels
            .Select(c => c.Trim().ToLowerInvariant() switch
            {
                "email" or "mail" => "Email",
                "directchat" or "direct_chat" or "chat" or "message" or "dm" => "DirectChat",
                "notification" or "notifications" or "push" or "inapp" or "in_app" => "Notification",
                _ => null
            })
            .Where(c => c is not null)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Cast<string>()
            .ToList();

        if (finalChannels.Count == 0)
            return BadRequest(new ApiEnvelope<object>(false, null, "Select at least one delivery channel (Email, DirectChat, or Notification)."));

        // Atomically claim the approval so duplicate clicks cannot double-send
        var transitioned = GroundedAIOrchestrator.UpdatePendingApprovalStatus(approvalId, "PendingApproval", "ApprovedAndSent");
        if (transitioned is null)
            return Conflict(new ApiEnvelope<object>(false, null, "This draft was already processed by another request."));

        var org = await _db.Organisations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == draft.OrganisationId, ct);
        string orgName = org?.Name ?? "Your Landlord";
        var senderProfile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
        var senderUser = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == uid, ct);
        string senderName = senderProfile is not null && !string.IsNullOrWhiteSpace($"{senderProfile.FirstName} {senderProfile.LastName}".Trim())
            ? $"{senderProfile.FirstName} {senderProfile.LastName}".Trim()
            : orgName;
        var senderContactParts = new List<string>();
        if (!string.IsNullOrWhiteSpace(senderUser?.Email)) senderContactParts.Add(senderUser.Email.Trim());
        if (!string.IsNullOrWhiteSpace(senderUser?.PhoneNumber)) senderContactParts.Add(senderUser.PhoneNumber.Trim());
        string? senderContact = senderContactParts.Count > 0 ? string.Join(" | ", senderContactParts) : null;

        // Populate any remaining [Your Name] / [Your Company/Contact] placeholders and strip stray HTML tags
        finalSubject = GroundedAIOrchestrator.PopulateLandlordSignaturePlaceholders(finalSubject, senderName, orgName, senderContact);
        finalBody = GroundedAIOrchestrator.PopulateLandlordSignaturePlaceholders(finalBody, senderName, orgName, senderContact);

        string propertyContext = !string.IsNullOrWhiteSpace(draft.PropertyName)
            ? $"{draft.PropertyName}{(string.IsNullOrWhiteSpace(draft.Apartment) ? "" : $" — {draft.Apartment}")}"
            : orgName;

        Guid? tenantUserId = draft.TenantUserId;
        if (!tenantUserId.HasValue && !string.IsNullOrWhiteSpace(draft.TenantEmail))
        {
            string normEmail = draft.TenantEmail.Trim().ToLowerInvariant();
            tenantUserId = await _db.Users.AsNoTracking()
                .Where(u => u.Email.ToLower() == normEmail)
                .Select(u => (Guid?)u.Id)
                .FirstOrDefaultAsync(ct);
        }

        var channelResults = new List<object>();
        bool anyDelivered = false;

        var scopeFactory = HttpContext?.RequestServices.GetService<IServiceScopeFactory>();

        // 1. Email delivery (queued in background so SMTP never holds or times out the HTTP response)
        if (finalChannels.Contains("Email", StringComparer.OrdinalIgnoreCase))
        {
            if (_email is null)
            {
                channelResults.Add(new { channel = "Email", delivered = false, detail = "Email service is not configured on this server." });
            }
            else if (string.IsNullOrWhiteSpace(draft.TenantEmail))
            {
                channelResults.Add(new { channel = "Email", delivered = false, detail = "Tenant has no email address on file." });
            }
            else
            {
                var tokens = new Dictionary<string, string>
                {
                    ["EventType"] = $"Message from {orgName}",
                    ["Title"] = finalSubject,
                    ["Body"] = finalBody,
                    ["SenderName"] = senderName,
                    ["OrganisationName"] = orgName,
                    ["PropertyContext"] = propertyContext,
                    ["ActionUrl"] = "https://www.oga-landlord.com/tenant?tab=messages"
                };

                if (scopeFactory is not null)
                {
                    string targetEmail = draft.TenantEmail;
                    string emailSubject = finalSubject;
                    _ = Task.Run(async () =>
                    {
                        try
                        {
                            using var bgCts = new CancellationTokenSource(TimeSpan.FromSeconds(25));
                            using var scope = scopeFactory.CreateScope();
                            var bgEmail = scope.ServiceProvider.GetService<IEmailService>();
                            if (bgEmail is not null)
                            {
                                await bgEmail.SendTemplatedEmailAsync(
                                    targetEmail,
                                    emailSubject,
                                    "tenant-outreach-message.html",
                                    tokens,
                                    bgCts.Token);
                            }
                        }
                        catch { }
                    });
                    anyDelivered = true;
                    channelResults.Add(new
                    {
                        channel = "Email",
                        delivered = true,
                        detail = $"Queued for delivery to {draft.TenantEmail}"
                    });
                }
                else
                {
                    try
                    {
                        var (ok, providerResp) = await _email.SendTemplatedEmailAsync(
                            draft.TenantEmail,
                            finalSubject,
                            "tenant-outreach-message.html",
                            tokens,
                            ct);
                        if (ok) anyDelivered = true;
                        channelResults.Add(new
                        {
                            channel = "Email",
                            delivered = ok,
                            detail = ok ? $"Sent to {draft.TenantEmail}" : $"Email dispatch failed: {providerResp}"
                        });
                    }
                    catch (Exception ex)
                    {
                        channelResults.Add(new { channel = "Email", delivered = false, detail = $"Email error: {ex.Message}" });
                    }
                }
            }
        }

        // 2. Direct Chat delivery
        Guid? conversationId = null;
        if (finalChannels.Contains("DirectChat", StringComparer.OrdinalIgnoreCase))
        {
            if (!tenantUserId.HasValue)
            {
                channelResults.Add(new { channel = "DirectChat", delivered = false, detail = "Tenant does not have an active Oga-Landlord user account yet for direct chat." });
            }
            else
            {
                try
                {
                    var tenantTenancy = await _db.Tenancies.AsNoTracking()
                        .Where(t => t.OrganisationId == draft.OrganisationId && t.TenantId == draft.TenantId)
                        .OrderByDescending(t => t.Status == TenancyStatus.Active)
                        .ThenByDescending(t => t.CreatedAtUtc)
                        .FirstOrDefaultAsync(ct);

                    var staffIds = (await _db.UserOrganisationMemberships.AsNoTracking()
                        .Where(m => m.OrganisationId == draft.OrganisationId && m.IsActive)
                        .Select(m => m.UserId)
                        .ToListAsync(ct))
                        .Append(uid)
                        .Distinct()
                        .ToList();
                    if (org is not null && org.OwnerUserId != Guid.Empty && !staffIds.Contains(org.OwnerUserId))
                        staffIds.Add(org.OwnerUserId);

                    var tenantConvIds = await _db.ConversationMembers.AsNoTracking()
                        .Where(m => m.UserId == tenantUserId.Value)
                        .Select(m => m.ConversationId)
                        .ToListAsync(ct);

                    var conv = await _db.Conversations
                        .Where(c => c.OrganisationId == draft.OrganisationId &&
                                    c.ConversationType == ConversationType.PrivateLandlordTenant &&
                                    tenantConvIds.Contains(c.Id))
                        .OrderByDescending(c => c.LastMessageAtUtc)
                        .FirstOrDefaultAsync(ct);

                    if (conv is null)
                    {
                        conv = new Conversation
                        {
                            OrganisationId = draft.OrganisationId,
                            PropertyId = tenantTenancy?.PropertyId,
                            ConversationType = ConversationType.PrivateLandlordTenant,
                            Subject = string.IsNullOrWhiteSpace(draft.PropertyName)
                                ? $"{draft.TenantName} — Direct Chat"
                                : $"{draft.TenantName} ({draft.PropertyName}{(string.IsNullOrWhiteSpace(draft.Apartment) ? "" : $" — {draft.Apartment}")})",
                            LastMessageAtUtc = DateTime.UtcNow
                        };
                        _db.Conversations.Add(conv);
                        foreach (var mid in staffIds.Append(tenantUserId.Value).Distinct())
                        {
                            _db.ConversationMembers.Add(new ConversationMember
                            {
                                ConversationId = conv.Id,
                                UserId = mid,
                                DisplayRole = mid == tenantUserId.Value ? "Tenant" : "Landlord/Manager"
                            });
                        }
                    }
                    else
                    {
                        var existingMembers = (await _db.ConversationMembers.AsNoTracking()
                            .Where(m => m.ConversationId == conv.Id)
                            .Select(m => m.UserId)
                            .ToListAsync(ct)).ToHashSet();

                        foreach (var mid in staffIds.Append(tenantUserId.Value).Distinct())
                        {
                            if (existingMembers.Add(mid))
                            {
                                _db.ConversationMembers.Add(new ConversationMember
                                {
                                    ConversationId = conv.Id,
                                    UserId = mid,
                                    DisplayRole = mid == tenantUserId.Value ? "Tenant" : "Landlord/Manager"
                                });
                            }
                        }
                    }

                    string chatBody = finalBody.Contains(finalSubject, StringComparison.OrdinalIgnoreCase)
                        ? finalBody
                        : $"{finalSubject}\n\n{finalBody}";

                    var msg = new Message
                    {
                        ConversationId = conv.Id,
                        SenderUserId = uid,
                        SenderName = senderName,
                        Body = chatBody
                    };
                    _db.Messages.Add(msg);
                    conv.LastMessageAtUtc = DateTime.UtcNow;
                    await _db.SaveChangesAsync(ct);
                    conversationId = conv.Id;

                    if (_realtime is not null)
                    {
                        await _realtime.BroadcastConversationMessageAsync(conv.Id, new
                        {
                            msg.Id,
                            msg.ConversationId,
                            msg.SenderUserId,
                            msg.SenderName,
                            msg.Body,
                            msg.CreatedAtUtc
                        }, ct);
                    }

                    anyDelivered = true;
                    channelResults.Add(new { channel = "DirectChat", delivered = true, detail = $"Delivered to tenant direct chat thread ({conv.Subject})", conversationId = conv.Id });
                }
                catch (Exception ex)
                {
                    channelResults.Add(new { channel = "DirectChat", delivered = false, detail = $"Direct chat error: {ex.Message}" });
                }
            }
        }

        // 3. In-App & Push Notification delivery
        if (finalChannels.Contains("Notification", StringComparer.OrdinalIgnoreCase))
        {
            if (_notifications is null)
            {
                channelResults.Add(new { channel = "Notification", delivered = false, detail = "Notification service is not configured on this server." });
            }
            else if (!tenantUserId.HasValue)
            {
                channelResults.Add(new { channel = "Notification", delivered = false, detail = "Tenant does not have an active Oga-Landlord user account yet for in-app/push notifications." });
            }
            else
            {
                try
                {
                    string singleLinePreview = System.Text.RegularExpressions.Regex
                        .Replace(finalBody, @"\s+", " ")
                        .Trim();
                    string prefixedPreview = $"{senderName} ({orgName}): {singleLinePreview}";
                    string safePreview = prefixedPreview.Length > 140
                        ? $"{prefixedPreview[..137]}..."
                        : prefixedPreview;

                    string notificationTitle = $"{finalSubject} — {orgName}";
                    if (scopeFactory is not null)
                    {
                        Guid targetUid = tenantUserId.Value;
                        Guid targetOrgId = draft.OrganisationId;
                        string notifBody = finalBody;
                        string dedupKey = $"ai-hitl-msg-{approvalId:N}";
                        _ = Task.Run(async () =>
                        {
                            try
                            {
                                using var bgCts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                                using var scope = scopeFactory.CreateScope();
                                var bgNotif = scope.ServiceProvider.GetService<INotificationService>();
                                if (bgNotif is not null)
                                {
                                    await bgNotif.NotifyUserAsync(
                                        targetUid,
                                        targetOrgId,
                                        "LandlordMessage",
                                        notificationTitle,
                                        notifBody,
                                        safePreview,
                                        "/tenant?tab=messages",
                                        dedupKey,
                                        bgCts.Token,
                                        sendEmail: false);
                                }
                            }
                            catch { }
                        });
                        anyDelivered = true;
                        channelResults.Add(new { channel = "Notification", delivered = true, detail = "Queued for in-app & push notification delivery." });
                    }
                    else
                    {
                        await _notifications.NotifyUserAsync(
                            tenantUserId.Value,
                            draft.OrganisationId,
                            "LandlordMessage",
                            notificationTitle,
                            finalBody,
                            safePreview,
                            "/tenant?tab=messages",
                            $"ai-hitl-msg-{approvalId:N}",
                            ct,
                            sendEmail: false);
                        anyDelivered = true;
                        channelResults.Add(new { channel = "Notification", delivered = true, detail = "Delivered as in-app & push notification." });
                    }
                }
                catch (Exception ex)
                {
                    channelResults.Add(new { channel = "Notification", delivered = false, detail = $"Notification error: {ex.Message}" });
                }
            }
        }

        _audit.EnqueueAudit(
            "AI.TenantMessageApprovedAndSent",
            "AiTenantMessageApproval",
            approvalId.ToString(),
            draft.OrganisationId,
            uid,
            new
            {
                approvalId,
                draft.TenantId,
                draft.TenantName,
                draft.TenantEmail,
                subject = finalSubject,
                channels = finalChannels,
                anyDelivered,
                conversationId
            });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            approvalId,
            status = "ApprovedAndSent",
            tenantName = draft.TenantName,
            tenantEmail = draft.TenantEmail,
            subject = finalSubject,
            body = finalBody,
            channels = finalChannels,
            anyDelivered,
            conversationId,
            results = channelResults
        }));
    }

    [Authorize]
    [HttpPost("ai/approvals/{approvalId:guid}/reject")]
    public async Task<ActionResult<ApiEnvelope<object>>> RejectPendingTenantMessage(
        Guid approvalId,
        [FromBody] ApproveTenantMessageRequest? req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var draft = await ResolvePendingApprovalAsync(
            approvalId,
            req?.OrganisationId,
            req?.TenantId,
            req?.Subject,
            req?.Body,
            req?.Channels,
            ct);
        if (draft is null)
            return NotFound(new ApiEnvelope<object>(false, null, "Approval request not found or has already expired."));

        if (!await IsAuthorizedForOrganisationAsync(uid, draft.OrganisationId, ct))
            return StatusCode(StatusCodes.Status403Forbidden, new ApiEnvelope<object>(false, null, "You are not authorised to manage approvals for this organisation."));

        var updated = GroundedAIOrchestrator.UpdatePendingApprovalStatus(approvalId, "PendingApproval", "Rejected");
        if (updated is null)
            return Conflict(new ApiEnvelope<object>(false, new { draft.ApprovalId, draft.Status }, $"This draft has already been processed ({draft.Status})."));

        _audit.EnqueueAudit(
            "AI.TenantMessageRejected",
            "AiTenantMessageApproval",
            approvalId.ToString(),
            draft.OrganisationId,
            uid,
            new { approvalId, draft.TenantId, draft.TenantName, draft.Subject });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            approvalId,
            status = "Rejected",
            message = $"Draft message to {draft.TenantName} was cancelled and not sent."
        }));
    }

    private static List<string> BuildVerificationIndicators(PropertyListing l)
    {
        var warnings = new List<string>();
        if (!string.IsNullOrWhiteSpace(l.VerificationWarningsJson))
        {
            var custom = JsonSerializer.Deserialize<List<string>>(l.VerificationWarningsJson);
            if (custom is not null) warnings.AddRange(custom);
        }
        if (string.IsNullOrWhiteSpace(l.StreetAddress))
            warnings.Add("Exact street address not disclosed — confirm on physical inspection");
        if (!l.IsVerifiedSource)
            warnings.Add("Unverified agent/submitter — verify management authority before paying");
        if ((DateTime.UtcNow - l.LastVerifiedFreshAtUtc).TotalDays > 45)
            warnings.Add("Listing freshness >45 days — confirm current availability");
        if (l.IsFlaggedPotentialDuplicate)
            warnings.Add("Potential duplicate listing under moderation review");
        return warnings;
    }
}
