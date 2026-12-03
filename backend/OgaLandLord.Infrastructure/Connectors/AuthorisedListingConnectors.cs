using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Common;

namespace OgaLandLord.Infrastructure.Connectors;

public class InternalMarketplaceConnector : IPropertyListingConnector
{
    private readonly IAppDbContext _db;

    public InternalMarketplaceConnector(IAppDbContext db)
    {
        _db = db;
    }

    public string ConnectorKey => "InternalMarketplace";

    public async Task<IReadOnlyList<NormalisedConnectorListing>> SearchAsync(ConnectorSearchFilter filter, CancellationToken ct = default)
    {
        var query = _db.PropertyListings.AsNoTracking()
            .Where(l => l.Status == ListingStatus.Published && !l.IsFlaggedPotentialDuplicate);

        if (!string.IsNullOrWhiteSpace(filter.State))
            query = query.Where(l => l.State.ToLower() == filter.State.ToLower());
        if (filter.PropertyType.HasValue)
            query = query.Where(l => l.PropertyType == filter.PropertyType.Value);
        if (filter.MinBedrooms.HasValue)
            query = query.Where(l => l.Bedrooms >= filter.MinBedrooms.Value);
        if (filter.MaxBedrooms.HasValue)
            query = query.Where(l => l.Bedrooms <= filter.MaxBedrooms.Value);

        var list = await query.OrderByDescending(l => l.PublishedAtUtc).Take(100).ToListAsync(ct);

        return list.Select(l => new NormalisedConnectorListing(
            ExternalRecordId: l.Id.ToString(),
            SourceCode: "OGL-INTERNAL",
            AttributionText: $"Oga-Landlord Marketplace ({l.AttributionName})",
            SourceUrl: $"/marketplace/{l.Slug}",
            Title: l.Title,
            RawDescription: l.Description,
            PropertyType: l.PropertyType,
            Condition: l.Condition,
            Furnishing: l.Furnishing,
            EstateName: l.EstateName,
            Neighbourhood: l.Neighbourhood,
            CityOrLga: l.CityOrLga,
            State: l.State,
            Latitude: l.Latitude,
            Longitude: l.Longitude,
            Bedrooms: l.Bedrooms,
            Bathrooms: l.Bathrooms,
            FloorAreaSqm: l.FloorAreaSqm,
            AskingRent: l.AskingRent,
            RentFrequency: l.RentFrequency,
            InternalListingId: l.Id)).ToList();
    }

    public async Task<NormalisedConnectorListing?> GetDetailsAsync(string externalId, CancellationToken ct = default)
    {
        if (!Guid.TryParse(externalId, out var id)) return null;
        var l = await _db.PropertyListings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (l is null) return null;
        return new NormalisedConnectorListing(
            l.Id.ToString(), "OGL-INTERNAL", $"Oga-Landlord Marketplace ({l.AttributionName})",
            $"/marketplace/{l.Slug}", l.Title, l.Description, l.PropertyType, l.Condition, l.Furnishing,
            l.EstateName, l.Neighbourhood, l.CityOrLga, l.State, l.Latitude, l.Longitude,
            l.Bedrooms, l.Bathrooms, l.FloorAreaSqm, l.AskingRent, l.RentFrequency, l.Id);
    }

    public async Task<(ConnectorHealthStatus Status, string Message)> CheckHealthAsync(CancellationToken ct = default)
    {
        int count = await _db.PropertyListings.AsNoTracking().CountAsync(l => l.Status == ListingStatus.Published, ct);
        return (ConnectorHealthStatus.Healthy, $"Internal Marketplace operational ({count} active listings).");
    }
}

public class AuthorisedPartnerFeedConnector : IPropertyListingConnector
{
    private readonly IAppDbContext _db;

    public AuthorisedPartnerFeedConnector(IAppDbContext db)
    {
        _db = db;
    }

    public string ConnectorKey => "PartnerJsonFeed";

    public async Task<IReadOnlyList<NormalisedConnectorListing>> SearchAsync(ConnectorSearchFilter filter, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var activeSourceIds = (await (
            from sc in _db.SourceConnectors.AsNoTracking()
            join src in _db.ListingSources.AsNoTracking() on sc.ListingSourceId equals src.Id
            where !sc.IsDisabled && sc.ExtractionEnabled && src.IsEnabled && src.PermissionStatus == "ApprovedAuthorised"
            select src.Id).Distinct().ToListAsync(ct)).ToHashSet();

        var query = _db.ExternalListings.AsNoTracking()
            .Where(e => e.IsActive && e.ExpiresRetentionAtUtc > now && activeSourceIds.Contains(e.ListingSourceId));

        if (!string.IsNullOrWhiteSpace(filter.State))
            query = query.Where(e => e.State.ToLower() == filter.State.ToLower());
        if (filter.PropertyType.HasValue)
            query = query.Where(e => e.PropertyType == filter.PropertyType.Value);
        if (filter.MinBedrooms.HasValue)
            query = query.Where(e => e.Bedrooms >= filter.MinBedrooms.Value);
        if (filter.MaxBedrooms.HasValue)
            query = query.Where(e => e.Bedrooms <= filter.MaxBedrooms.Value);

        var items = await query.OrderByDescending(e => e.RetrievedAtUtc).Take(100).ToListAsync(ct);

        var sourceCodes = await _db.ListingSources.AsNoTracking()
            .Where(s => activeSourceIds.Contains(s.Id))
            .ToDictionaryAsync(s => s.Id, s => s.Code, ct);

        return items.Select(e => new NormalisedConnectorListing(
            ExternalRecordId: e.ExternalRecordId,
            SourceCode: sourceCodes.GetValueOrDefault(e.ListingSourceId, "PARTNER-FEED"),
            AttributionText: e.AttributionText,
            SourceUrl: e.SourceUrl,
            Title: e.Title,
            RawDescription: e.RawDescriptionUntrusted,
            PropertyType: e.PropertyType,
            Condition: e.Condition,
            Furnishing: e.Furnishing,
            EstateName: e.EstateName,
            Neighbourhood: e.Neighbourhood,
            CityOrLga: e.CityOrLga,
            State: e.State,
            Latitude: e.Latitude,
            Longitude: e.Longitude,
            Bedrooms: e.Bedrooms,
            Bathrooms: e.Bathrooms,
            FloorAreaSqm: e.FloorAreaSqm,
            AskingRent: e.AskingRent,
            RentFrequency: e.RentFrequency,
            InternalListingId: null,
            ExternalListingId: e.Id)).ToList();
    }

    public async Task<NormalisedConnectorListing?> GetDetailsAsync(string externalId, CancellationToken ct = default)
    {
        var e = await _db.ExternalListings.AsNoTracking().FirstOrDefaultAsync(x => x.ExternalRecordId == externalId && x.IsActive, ct);
        if (e is null) return null;
        return new NormalisedConnectorListing(
            e.ExternalRecordId, "PARTNER-FEED", e.AttributionText, e.SourceUrl, e.Title, e.RawDescriptionUntrusted,
            e.PropertyType, e.Condition, e.Furnishing, e.EstateName, e.Neighbourhood, e.CityOrLga, e.State,
            e.Latitude, e.Longitude, e.Bedrooms, e.Bathrooms, e.FloorAreaSqm, e.AskingRent, e.RentFrequency);
    }

    public async Task<(ConnectorHealthStatus Status, string Message)> CheckHealthAsync(CancellationToken ct = default)
    {
        int count = await _db.ExternalListings.AsNoTracking().CountAsync(e => e.IsActive, ct);
        return (ConnectorHealthStatus.Healthy, $"Authorised Partner Feed healthy ({count} retained records within license window).");
    }
}
