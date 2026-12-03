using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.Tenancies;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Agreements;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.Marketplace;
using OgaLandLord.Domain.Modules.Properties;
using OgaLandLord.Domain.Modules.Subscriptions;
using OgaLandLord.Domain.Modules.Tenancies;

namespace OgaLandLord.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1")]
public class PropertiesAndTenancyController : ControllerBase
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;
    private readonly TenancyDomainService _tenancyService;
    private readonly DeterministicValuationEngine _valuationEngine;
    private readonly IAuditService _audit;
    private readonly IFileStorageService _storage;

    public PropertiesAndTenancyController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        TenancyDomainService tenancyService,
        DeterministicValuationEngine valuationEngine,
        IAuditService audit,
        IFileStorageService storage)
    {
        _db = db;
        _currentUser = currentUser;
        _tenancyService = tenancyService;
        _valuationEngine = valuationEngine;
        _audit = audit;
        _storage = storage;
    }

    private static string SanitiseOwnedOrHttpsImageUrl(Guid orgId, string rawUrl)
    {
        string trimmed = rawUrl.Trim();
        if (string.IsNullOrWhiteSpace(trimmed) || trimmed.EndsWith('/'))
            throw new InvalidOperationException("Invalid image reference: trailing directory prefixes are not permitted.");

        if (trimmed.Contains("..", StringComparison.Ordinal))
            throw new InvalidOperationException("Invalid image reference: path traversal sequences are not permitted.");

        if (Uri.TryCreate(trimmed, UriKind.Absolute, out var uri))
        {
            if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("External image URLs must use HTTPS.");
            return trimmed;
        }

        string expectedPrefix = $"organisations/{orgId:N}/";
        if (!trimmed.StartsWith(expectedPrefix, StringComparison.Ordinal))
            throw new UnauthorizedAccessException("Access denied: Image storage object key does not belong to your organisation.");

        return trimmed;
    }

    private static bool IsAnnouncementVisibleToTenant(
        Domain.Modules.Communications.Announcement a,
        IReadOnlySet<Guid> activePropertyIds,
        IReadOnlySet<Guid> activeUnitIds,
        IReadOnlySet<Guid> activeTenantIds,
        Guid currentUserId)
    {
        if (a.TargetType == AnnouncementTargetType.AllTenants)
            return true;

        if (string.IsNullOrWhiteSpace(a.TargetIdsJson))
            return false;

        List<Guid>? targetIds;
        try
        {
            targetIds = System.Text.Json.JsonSerializer.Deserialize<List<Guid>>(a.TargetIdsJson);
        }
        catch
        {
            return false;
        }

        if (targetIds is null || targetIds.Count == 0)
            return false;

        return a.TargetType switch
        {
            AnnouncementTargetType.SelectedProperties => targetIds.Any(activePropertyIds.Contains),
            AnnouncementTargetType.SelectedUnits => targetIds.Any(activeUnitIds.Contains),
            AnnouncementTargetType.IndividualTenants => targetIds.Any(id => activeTenantIds.Contains(id) || id == currentUserId),
            _ => false
        };
    }

    [HttpGet("properties")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetProperties(CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgAccessAsync(_db, _currentUser, null, null, null, ct);
        var orgId = access.OrganisationId;
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var propsQuery = _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && !p.IsDeleted);
        if (!access.CanAccessAllProperties && access.AllowedPropertyIds is not null)
        {
            propsQuery = propsQuery.Where(p => access.AllowedPropertyIds.Contains(p.Id));
        }

        var props = await propsQuery
            .OrderByDescending(p => p.CreatedAtUtc)
            .Take(500)
            .ToListAsync(ct);

        var propIds = props.Select(p => p.Id).ToList();
        var units = await _db.Units.AsNoTracking()
            .Include(u => u.OtherCharges)
            .Include(u => u.Bills)
            .Where(u => propIds.Contains(u.PropertyId) && !u.IsDeleted)
            .OrderBy(u => u.UnitNumber)
            .ToListAsync(ct);

        var unitIds = units.Select(u => u.Id).ToList();
        var unitPhotosByUnitId = await LoadSignedUnitPhotosMapAsync(orgId, unitIds, ct);

        var occupiedUnitIds = (await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => t.UnitId)
            .Distinct()
            .ToListAsync(ct)).ToHashSet();

        var result = props.Select(p =>
        {
            var pUnits = units.Where(u => u.PropertyId == p.Id).ToList();
            int occupied = pUnits.Count(u => occupiedUnitIds.Contains(u.Id));
            int enabledCount = pUnits.Count(u => u.IsEnabled);
            return new
            {
                p.Id,
                p.Name,
                p.Code,
                PropertyType = p.PropertyType.ToString(),
                p.PropertyTypeLabel,
                Condition = p.Condition.ToString(),
                p.ConditionLabel,
                Status = p.Status.ToString(),
                p.Description,
                p.StreetAddress,
                p.EstateOrLandmark,
                p.Neighbourhood,
                p.CityOrLga,
                p.State,
                p.Latitude,
                p.Longitude,
                p.YearBuilt,
                p.HasBoreholeWater,
                p.Has24HrSecurity,
                p.HasStandbyGenerator,
                p.ParkingSpaces,
                TotalUnits = pUnits.Count,
                ApartmentCount = pUnits.Count,
                EnabledUnits = enabledCount,
                OccupiedUnits = occupied,
                VacantUnits = Math.Max(0, pUnits.Count - occupied),
                Units = pUnits.Select(u => MapUnitDto(
                    u,
                    occupiedUnitIds.Contains(u.Id),
                    p.Name,
                    unitPhotosByUnitId.GetValueOrDefault(u.Id)))
            };
        });

        return Ok(new ApiEnvelope<object>(true, result));
    }

    [HttpPost("properties")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateProperty([FromBody] CreatePropertyRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var ent = await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
            _db, _currentUser, orgId, SubscriptionFeatureCatalog.PropertyManagement, ct);
        if (!_currentUser.IsPlatformAdmin && ent.Usage.UsedProperties >= ent.Limits.MaxProperties)
        {
            throw new InvalidOperationException(
                $"Property limit reached ({ent.Usage.UsedProperties}/{ent.Limits.MaxProperties}) on your '{ent.PlanName}' package. Upgrade your subscription package to register additional properties.");
        }

        var prop = new Property
        {
            OrganisationId = orgId,
            Name = req.Name.Trim(),
            Code = $"PROP-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}",
            PropertyType = req.PropertyType,
            PropertyTypeLabel = string.IsNullOrWhiteSpace(req.PropertyTypeLabel) ? null : req.PropertyTypeLabel.Trim(),
            Condition = req.Condition,
            ConditionLabel = string.IsNullOrWhiteSpace(req.ConditionLabel) ? null : req.ConditionLabel.Trim(),
            Status = PropertyStatus.Active,
            Description = req.Description,
            StreetAddress = req.StreetAddress,
            EstateOrLandmark = req.EstateOrLandmark,
            Neighbourhood = req.Neighbourhood.Trim(),
            CityOrLga = req.CityOrLga.Trim(),
            State = req.State.Trim(),
            Latitude = req.Latitude,
            Longitude = req.Longitude,
            YearBuilt = req.YearBuilt,
            HasBoreholeWater = req.HasBoreholeWater,
            Has24HrSecurity = req.Has24HrSecurity,
            HasStandbyGenerator = req.HasStandbyGenerator,
            ParkingSpaces = req.ParkingSpaces
        };
        _db.Properties.Add(prop);

        if (req.Amenities is not null)
        {
            foreach (var a in req.Amenities.Where(x => !string.IsNullOrWhiteSpace(x)))
                _db.PropertyAmenities.Add(new PropertyAmenity { OrganisationId = orgId, PropertyId = prop.Id, Name = a.Trim() });
        }

        if (req.ImageUrls is not null)
        {
            int idx = 0;
            foreach (var url in req.ImageUrls.Where(x => !string.IsNullOrWhiteSpace(x)))
            {
                string safeUrl = SanitiseOwnedOrHttpsImageUrl(orgId, url);
                _db.PropertyImages.Add(new PropertyImage
                {
                    OrganisationId = orgId,
                    PropertyId = prop.Id,
                    Url = safeUrl,
                    IsPrimary = idx == 0,
                    SortOrder = ++idx
                });
            }
        }

        _audit.EnqueueAudit("Property.Created", nameof(Property), prop.Id.ToString(), orgId);
        _audit.EnqueueOutboxEvent(EventRoutingKeys.PropertyCreated, prop.Id, orgId);
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, prop, "Property registered."));
    }

    [HttpPut("properties/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateProperty(Guid id, [FromBody] UpdatePropertyRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, id, ct);
        var orgId = access.OrganisationId;
        var prop = await _db.Properties.FirstOrDefaultAsync(p => p.Id == id && p.OrganisationId == orgId && !p.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Property not found.");

        prop.Name = req.Name.Trim();
        prop.PropertyType = req.PropertyType;
        prop.PropertyTypeLabel = string.IsNullOrWhiteSpace(req.PropertyTypeLabel) ? null : req.PropertyTypeLabel.Trim();
        prop.Condition = req.Condition;
        prop.ConditionLabel = string.IsNullOrWhiteSpace(req.ConditionLabel) ? null : req.ConditionLabel.Trim();
        prop.Status = req.Status;
        prop.Description = req.Description.Trim();
        prop.StreetAddress = req.StreetAddress.Trim();
        prop.EstateOrLandmark = string.IsNullOrWhiteSpace(req.EstateOrLandmark) ? null : req.EstateOrLandmark.Trim();
        prop.Neighbourhood = req.Neighbourhood.Trim();
        prop.CityOrLga = req.CityOrLga.Trim();
        prop.State = req.State.Trim();
        prop.YearBuilt = req.YearBuilt;
        prop.ParkingSpaces = req.ParkingSpaces;
        prop.HasBoreholeWater = req.HasBoreholeWater;
        prop.Has24HrSecurity = req.Has24HrSecurity;
        prop.HasStandbyGenerator = req.HasStandbyGenerator;

        _audit.EnqueueAudit("Property.Updated", nameof(Property), prop.Id.ToString(), orgId);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, prop, "Property details updated."));
    }

    [HttpGet("properties/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPropertyById(Guid id, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgAccessAsync(_db, _currentUser, null, null, id, ct);
        var orgId = access.OrganisationId;
        var prop = await _db.Properties.AsNoTracking()
            .Include(p => p.Buildings)
            .Include(p => p.Units.Where(u => !u.IsDeleted))
                .ThenInclude(u => u.OtherCharges)
            .Include(p => p.Units.Where(u => !u.IsDeleted))
                .ThenInclude(u => u.Bills)
            .Include(p => p.Amenities)
            .Include(p => p.Images)
            .Include(p => p.Documents)
            .FirstOrDefaultAsync(p => p.Id == id && p.OrganisationId == orgId && !p.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Property not found.");

        return Ok(new ApiEnvelope<object>(true, prop));
    }

    [HttpDelete("properties/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> ArchiveProperty(Guid id, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.OwnerAndAdmin, null, id, ct);
        var orgId = access.OrganisationId;
        var prop = await _db.Properties.FirstOrDefaultAsync(p => p.Id == id && p.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Property not found.");

        bool hasOccupiedTenancy = await _db.Tenancies.AsNoTracking()
            .AnyAsync(t => t.PropertyId == prop.Id && t.OrganisationId == orgId &&
                           (t.Status == TenancyStatus.Active || t.Status == TenancyStatus.ExpiringSoon), ct);
        if (hasOccupiedTenancy)
            throw new InvalidOperationException("Cannot permanently delete a property with active occupied tenancies. End active tenancies or set the property status to Inactive instead.");

        bool hasLedgerEntries = await _db.FinancialTransactions.AsNoTracking()
            .AnyAsync(ft => ft.OrganisationId == orgId && ft.PropertyId == prop.Id, ct);
        if (hasLedgerEntries)
            throw new InvalidOperationException("Cannot permanently delete a property with historical financial ledger transactions. Set the property status to Inactive/Archived to preserve statutory audit records.");

        string propName = prop.Name;

        // 1. Gather all child entities & references tied to this property
        var units = await _db.Units.Where(u => u.PropertyId == prop.Id && u.OrganisationId == orgId).ToListAsync(ct);
        var unitIds = units.Select(u => u.Id).ToHashSet();
        var buildings = await _db.Buildings.Where(b => b.PropertyId == prop.Id && b.OrganisationId == orgId).ToListAsync(ct);

        var listings = await _db.PropertyListings
            .Where(l => l.PropertyId == prop.Id || (l.UnitId != null && unitIds.Contains(l.UnitId.Value)))
            .ToListAsync(ct);
        var listingIds = listings.Select(l => l.Id).ToHashSet();

        var tenancies = await _db.Tenancies
            .Where(t => t.PropertyId == prop.Id || unitIds.Contains(t.UnitId))
            .ToListAsync(ct);
        var tenancyIds = tenancies.Select(t => t.Id).ToHashSet();

        var agreements = await _db.Agreements
            .Where(a => a.PropertyId == prop.Id || unitIds.Contains(a.UnitId) || tenancyIds.Contains(a.TenancyId))
            .ToListAsync(ct);
        var agreementIds = agreements.Select(a => a.Id).ToHashSet();

        var mntRequests = await _db.MaintenanceRequests
            .Where(m => m.PropertyId == prop.Id || unitIds.Contains(m.UnitId) || tenancyIds.Contains(m.TenancyId))
            .ToListAsync(ct);
        var mntIds = mntRequests.Select(m => m.Id).ToHashSet();

        var valuations = await _db.PropertyValuations
            .Where(v => v.PropertyId == prop.Id ||
                        (v.UnitId != null && unitIds.Contains(v.UnitId.Value)) ||
                        (v.InternalListingId != null && listingIds.Contains(v.InternalListingId.Value)))
            .ToListAsync(ct);
        var valuationIds = valuations.Select(v => v.Id).ToHashSet();

        var propImages = await _db.PropertyImages
            .Where(i => i.PropertyId == prop.Id || (i.UnitId != null && unitIds.Contains(i.UnitId.Value)))
            .ToListAsync(ct);
        var propDocs = await _db.PropertyDocuments
            .Where(d => d.PropertyId == prop.Id)
            .ToListAsync(ct);
        var listingImages = listingIds.Count > 0
            ? await _db.ListingImages.Where(li => listingIds.Contains(li.PropertyListingId)).ToListAsync(ct)
            : new List<ListingImage>();
        var tenancyDocs = tenancyIds.Count > 0
            ? await _db.TenancyDocuments.Where(td => tenancyIds.Contains(td.TenancyId)).ToListAsync(ct)
            : new List<TenancyDocument>();
        var agrVersions = agreementIds.Count > 0
            ? await _db.AgreementVersions.Where(av => agreementIds.Contains(av.AgreementId)).ToListAsync(ct)
            : new List<AgreementVersion>();
        var mntAttachments = mntIds.Count > 0
            ? await _db.MaintenanceAttachments.Where(ma => mntIds.Contains(ma.MaintenanceRequestId)).ToListAsync(ct)
            : new List<Domain.Modules.Maintenance.MaintenanceAttachment>();

        var conversations = await _db.Conversations
            .Where(c => c.PropertyId == prop.Id || (c.ListingId != null && listingIds.Contains(c.ListingId.Value)))
            .ToListAsync(ct);
        var convIds = conversations.Select(c => c.Id).ToHashSet();
        var messages = convIds.Count > 0
            ? await _db.Messages.Where(m => convIds.Contains(m.ConversationId)).ToListAsync(ct)
            : new List<Domain.Modules.Communications.Message>();
        var msgIds = messages.Select(m => m.Id).ToHashSet();
        var msgAttachments = msgIds.Count > 0
            ? await _db.MessageAttachments.Where(ma => msgIds.Contains(ma.MessageId)).ToListAsync(ct)
            : new List<Domain.Modules.Communications.MessageAttachment>();

        // 2. Collect all Google Cloud Storage object keys & StoredFile IDs to delete from cloud
        var objectKeysToDelete = new HashSet<string>(StringComparer.Ordinal)
        {
            $"organisations/{orgId:N}/properties/{prop.Id:N}/"
        };
        foreach (var uId in unitIds)
        {
            objectKeysToDelete.Add($"organisations/{orgId:N}/apartments/{uId:N}/");
        }
        foreach (var u in units)
        {
            if (!string.IsNullOrWhiteSpace(u.CoverImageUrl))
                objectKeysToDelete.Add(u.CoverImageUrl);
        }

        var referencedStoredFileIds = new HashSet<Guid>();
        foreach (var img in propImages)
        {
            if (!string.IsNullOrWhiteSpace(img.Url)) objectKeysToDelete.Add(img.Url);
            if (img.StorageFileId.HasValue) referencedStoredFileIds.Add(img.StorageFileId.Value);
        }
        foreach (var doc in propDocs)
        {
            if (!string.IsNullOrWhiteSpace(doc.FileUrl)) objectKeysToDelete.Add(doc.FileUrl);
            if (doc.StorageFileId.HasValue) referencedStoredFileIds.Add(doc.StorageFileId.Value);
        }
        foreach (var li in listingImages)
        {
            if (!string.IsNullOrWhiteSpace(li.Url)) objectKeysToDelete.Add(li.Url);
        }
        foreach (var td in tenancyDocs)
        {
            referencedStoredFileIds.Add(td.StoredFileId);
            if (!string.IsNullOrWhiteSpace(td.ObjectKey)) objectKeysToDelete.Add(td.ObjectKey);
        }
        foreach (var av in agrVersions)
        {
            if (av.UploadedFileId.HasValue) referencedStoredFileIds.Add(av.UploadedFileId.Value);
            if (!string.IsNullOrWhiteSpace(av.DocumentUrl)) objectKeysToDelete.Add(av.DocumentUrl!);
        }
        foreach (var ma in mntAttachments)
        {
            if (ma.StorageFileId.HasValue) referencedStoredFileIds.Add(ma.StorageFileId.Value);
            if (!string.IsNullOrWhiteSpace(ma.FileUrl)) objectKeysToDelete.Add(ma.FileUrl);
        }
        foreach (var msa in msgAttachments)
        {
            if (msa.StorageFileId.HasValue) referencedStoredFileIds.Add(msa.StorageFileId.Value);
            if (!string.IsNullOrWhiteSpace(msa.FileUrl)) objectKeysToDelete.Add(msa.FileUrl);
        }

        var storedFilesToDelete = referencedStoredFileIds.Count > 0
            ? await _db.StoredFiles.Where(sf => referencedStoredFileIds.Contains(sf.Id)).ToListAsync(ct)
            : new List<Domain.Modules.Storage.StoredFile>();
        foreach (var sf in storedFilesToDelete)
        {
            if (!string.IsNullOrWhiteSpace(sf.ObjectKey))
                objectKeysToDelete.Add(sf.ObjectKey);
        }
        var storedFileIdsToDelete = storedFilesToDelete.Select(sf => sf.Id).ToHashSet();

        int deletedCloudObjects = await _storage.DeleteObjectsAsync(objectKeysToDelete, null, ct);

        // 3. Break optional LatestValuationId pointer on listings before cascade deletion
        if (listings.Count > 0)
        {
            foreach (var l in listings) l.LatestValuationId = null;
            await _db.SaveChangesAsync(ct);
        }

        // 4. Remove StoredFiles & access/job metadata
        if (storedFileIdsToDelete.Count > 0)
        {
            _db.FileAccessRecords.RemoveRange(await _db.FileAccessRecords.Where(fa => storedFileIdsToDelete.Contains(fa.StoredFileId)).ToListAsync(ct));
            _db.FileProcessingJobs.RemoveRange(await _db.FileProcessingJobs.Where(fj => storedFileIdsToDelete.Contains(fj.StoredFileId)).ToListAsync(ct));
            _db.StoredFiles.RemoveRange(storedFilesToDelete);
        }

        // 5. Remove House-Hunting, Marketplace & Valuation references
        if (listingIds.Count > 0 || valuationIds.Count > 0 || tenancyIds.Count > 0)
        {
            var hhMatches = await _db.HouseHuntingMatches
                .Where(m => (m.InternalListingId != null && listingIds.Contains(m.InternalListingId.Value)) ||
                            (m.ValuationId != null && valuationIds.Contains(m.ValuationId.Value)))
                .ToListAsync(ct);
            var hhMatchIds = hhMatches.Select(m => m.Id).ToHashSet();
            if (hhMatchIds.Count > 0 || listingIds.Count > 0)
            {
                _db.HouseHuntingActions.RemoveRange(await _db.HouseHuntingActions
                    .Where(a => (a.MatchId != null && hhMatchIds.Contains(a.MatchId.Value)) ||
                                (a.InternalListingId != null && listingIds.Contains(a.InternalListingId.Value)))
                    .ToListAsync(ct));
                _db.HouseHuntingMatches.RemoveRange(hhMatches);
            }
            if (listingIds.Count > 0)
            {
                _db.HouseHuntingShortlists.RemoveRange(await _db.HouseHuntingShortlists.Where(s => listingIds.Contains(s.PropertyListingId)).ToListAsync(ct));
                _db.ListingEnquiries.RemoveRange(await _db.ListingEnquiries.Where(e => listingIds.Contains(e.PropertyListingId)).ToListAsync(ct));
                _db.ListingReports.RemoveRange(await _db.ListingReports.Where(r => listingIds.Contains(r.PropertyListingId)).ToListAsync(ct));
                _db.ListingModerationRecords.RemoveRange(await _db.ListingModerationRecords.Where(mr => listingIds.Contains(mr.PropertyListingId)).ToListAsync(ct));
                _db.ListingImages.RemoveRange(listingImages);
            }

            _db.ValuationComparables.RemoveRange(await _db.ValuationComparables
                .Where(vc => valuationIds.Contains(vc.PropertyValuationId) ||
                             (vc.ComparableInternalListingId != null && listingIds.Contains(vc.ComparableInternalListingId.Value)) ||
                             (vc.ComparableTenancyId != null && tenancyIds.Contains(vc.ComparableTenancyId.Value)))
                .ToListAsync(ct));
            _db.ValuationHistories.RemoveRange(await _db.ValuationHistories
                .Where(vh => valuationIds.Contains(vh.PropertyValuationId) ||
                             (vh.InternalListingId != null && listingIds.Contains(vh.InternalListingId.Value)))
                .ToListAsync(ct));
            _db.PropertyValuations.RemoveRange(valuations);
            _db.PropertyListings.RemoveRange(listings);
        }

        // 6. Remove Communications, Expenses & Maintenance references
        if (convIds.Count > 0)
        {
            _db.MessageAttachments.RemoveRange(msgAttachments);
            _db.Messages.RemoveRange(messages);
            _db.ConversationMembers.RemoveRange(await _db.ConversationMembers.Where(cm => convIds.Contains(cm.ConversationId)).ToListAsync(ct));
            _db.Conversations.RemoveRange(conversations);
        }

        _db.Expenses.RemoveRange(await _db.Expenses
            .Where(e => e.PropertyId == prop.Id ||
                        (e.UnitId != null && unitIds.Contains(e.UnitId.Value)) ||
                        (e.MaintenanceRequestId != null && mntIds.Contains(e.MaintenanceRequestId.Value)))
            .ToListAsync(ct));

        if (mntIds.Count > 0)
        {
            _db.MaintenanceAttachments.RemoveRange(mntAttachments);
            _db.MaintenanceAssignments.RemoveRange(await _db.MaintenanceAssignments.Where(x => mntIds.Contains(x.MaintenanceRequestId)).ToListAsync(ct));
            _db.MaintenanceUpdates.RemoveRange(await _db.MaintenanceUpdates.Where(x => mntIds.Contains(x.MaintenanceRequestId)).ToListAsync(ct));
            _db.MaintenanceCosts.RemoveRange(await _db.MaintenanceCosts.Where(x => mntIds.Contains(x.MaintenanceRequestId)).ToListAsync(ct));
            _db.MaintenanceRequests.RemoveRange(mntRequests);
        }

        // 7. Remove Finance, Agreements & Tenancy references for this property
        var payments = await _db.Payments
            .Where(p => p.PropertyId == prop.Id ||
                        (p.UnitId != null && unitIds.Contains(p.UnitId.Value)) ||
                        (p.TenancyId != null && tenancyIds.Contains(p.TenancyId.Value)))
            .ToListAsync(ct);
        var paymentIds = payments.Select(p => p.Id).ToHashSet();

        var deposits = await _db.Deposits
            .Where(d => d.PropertyId == prop.Id || unitIds.Contains(d.UnitId) || tenancyIds.Contains(d.TenancyId))
            .ToListAsync(ct);
        var depositIds = deposits.Select(d => d.Id).ToHashSet();

        var obligations = await _db.RentObligations
            .Where(o => o.PropertyId == prop.Id || unitIds.Contains(o.UnitId) || tenancyIds.Contains(o.TenancyId))
            .ToListAsync(ct);
        var obligationIds = obligations.Select(o => o.Id).ToHashSet();

        var schedules = await _db.RentSchedules
            .Where(rs => rs.PropertyId == prop.Id || unitIds.Contains(rs.UnitId) || tenancyIds.Contains(rs.TenancyId))
            .ToListAsync(ct);

        var finTxIds = await _db.FinancialTransactions.AsNoTracking()
            .Where(ft => ft.PropertyId == prop.Id ||
                         (ft.TenancyId != null && tenancyIds.Contains(ft.TenancyId.Value)) ||
                         (ft.PaymentId != null && paymentIds.Contains(ft.PaymentId.Value)))
            .Select(ft => ft.Id)
            .ToListAsync(ct);
        if (finTxIds.Count > 0)
        {
            if (_db is DbContext efCtx && efCtx.Database.IsRelational())
                await _db.FinancialTransactions.Where(ft => finTxIds.Contains(ft.Id)).ExecuteDeleteAsync(ct);
            else
                _db.FinancialTransactions.RemoveRange(await _db.FinancialTransactions.Where(ft => finTxIds.Contains(ft.Id)).ToListAsync(ct));
        }

        if (paymentIds.Count > 0 || depositIds.Count > 0)
        {
            _db.Refunds.RemoveRange(await _db.Refunds
                .Where(r => (r.PaymentId != null && paymentIds.Contains(r.PaymentId.Value)) ||
                            (r.DepositId != null && depositIds.Contains(r.DepositId.Value)))
                .ToListAsync(ct));
        }
        _db.Receipts.RemoveRange(await _db.Receipts
            .Where(rc => rc.PropertyId == prop.Id || unitIds.Contains(rc.UnitId) || paymentIds.Contains(rc.PaymentId))
            .ToListAsync(ct));
        if (paymentIds.Count > 0 || obligationIds.Count > 0)
        {
            _db.PaymentAllocations.RemoveRange(await _db.PaymentAllocations
                .Where(pa => paymentIds.Contains(pa.PaymentId) || obligationIds.Contains(pa.RentObligationId))
                .ToListAsync(ct));
        }
        _db.Deposits.RemoveRange(deposits);
        _db.Payments.RemoveRange(payments);
        _db.RentObligations.RemoveRange(obligations);
        _db.RentSchedules.RemoveRange(schedules);

        if (agreementIds.Count > 0)
        {
            _db.AgreementAcknowledgements.RemoveRange(await _db.AgreementAcknowledgements.Where(aa => agreementIds.Contains(aa.AgreementId)).ToListAsync(ct));
            _db.AgreementVersions.RemoveRange(agrVersions);
            _db.Agreements.RemoveRange(agreements);
        }
        if (tenancyIds.Count > 0)
        {
            _db.TenancyDocuments.RemoveRange(tenancyDocs);
            _db.TenancyRenewals.RemoveRange(await _db.TenancyRenewals.Where(tr => tenancyIds.Contains(tr.TenancyId)).ToListAsync(ct));
            _db.TenancyTerms.RemoveRange(await _db.TenancyTerms.Where(tt => tenancyIds.Contains(tt.TenancyId)).ToListAsync(ct));
            _db.Tenancies.RemoveRange(tenancies);
        }
        _db.TenantInvitations.RemoveRange(await _db.TenantInvitations
            .Where(ti => ti.PropertyId == prop.Id || unitIds.Contains(ti.UnitId))
            .ToListAsync(ct));

        // 8. Remove Property & Apartment child collections and the Property itself
        _db.PropertyImages.RemoveRange(propImages);
        _db.PropertyDocuments.RemoveRange(propDocs);
        if (unitIds.Count > 0)
        {
            _db.UnitAmenities.RemoveRange(await _db.UnitAmenities.Where(ua => unitIds.Contains(ua.UnitId)).ToListAsync(ct));
        }
        _db.UnitOtherCharges.RemoveRange(await _db.UnitOtherCharges.Where(oc => oc.PropertyId == prop.Id || unitIds.Contains(oc.UnitId)).ToListAsync(ct));
        _db.UnitBills.RemoveRange(await _db.UnitBills.Where(ub => ub.PropertyId == prop.Id || unitIds.Contains(ub.UnitId)).ToListAsync(ct));
        _db.PropertyAmenities.RemoveRange(await _db.PropertyAmenities.Where(pa => pa.PropertyId == prop.Id).ToListAsync(ct));
        _db.Units.RemoveRange(units);
        _db.Buildings.RemoveRange(buildings);
        _db.Properties.Remove(prop);

        _audit.EnqueueAudit(
            "Property.Deleted",
            nameof(Property),
            id.ToString(),
            orgId,
            _currentUser.UserId,
            new
            {
                summary = $"Deleted property '{propName}' along with {units.Count} apartment(s), {propImages.Count} picture(s), and {deletedCloudObjects} cloud object(s)"
            });

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new
        {
            DeletedPropertyId = id,
            DeletedPropertyName = propName,
            DeletedUnits = units.Count,
            DeletedPropertyImages = propImages.Count,
            DeletedCloudObjects = deletedCloudObjects
        }, $"Deleted property '{propName}', all its references, and all pictures on Google Cloud."));
    }

    [HttpPost("properties/{id:guid}/buildings")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateBuilding(Guid id, [FromBody] CreateBuildingRequest req, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        bool propExists = await _db.Properties.AsNoTracking()
            .AnyAsync(p => p.Id == id && p.OrganisationId == orgId && !p.IsDeleted, ct);
        if (!propExists)
            throw new KeyNotFoundException("Property not found in your organisation.");

        var building = new Building
        {
            OrganisationId = orgId,
            PropertyId = id,
            Name = req.Name.Trim(),
            Floors = req.Floors,
            Notes = req.Notes
        };
        _db.Buildings.Add(building);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, building, "Building added."));
    }

    // --- Apartments / Units CRUD, Enable/Disable, Set Vacant (Vacant Date), Charges & Bills ---
    [HttpGet("units")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetUnits([FromQuery] Guid? propertyId, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgAccessAsync(_db, _currentUser, null, null, propertyId, ct);
        var orgId = access.OrganisationId;
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var query = _db.Units.AsNoTracking()
            .Include(u => u.OtherCharges)
            .Include(u => u.Bills)
            .Where(u => u.OrganisationId == orgId && !u.IsDeleted);

        if (!access.CanAccessAllProperties && access.AllowedPropertyIds is not null)
            query = query.Where(u => access.AllowedPropertyIds.Contains(u.PropertyId));

        if (propertyId.HasValue) query = query.Where(u => u.PropertyId == propertyId.Value);

        var units = await query.OrderBy(u => u.UnitNumber).Take(1000).ToListAsync(ct);
        var unitPhotosByUnitId = await LoadSignedUnitPhotosMapAsync(orgId, units.Select(u => u.Id).ToList(), ct);
        var occupiedSet = (await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => t.UnitId)
            .ToListAsync(ct)).ToHashSet();

        var propsMap = await _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId == orgId)
            .ToDictionaryAsync(p => p.Id, p => p.Name, ct);

        var data = units.Select(u => MapUnitDto(
            u,
            occupiedSet.Contains(u.Id),
            propsMap.GetValueOrDefault(u.PropertyId, ""),
            unitPhotosByUnitId.GetValueOrDefault(u.Id)));
        return Ok(new ApiEnvelope<object>(true, data));
    }

    [HttpPost("units")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateUnit([FromBody] CreateUnitRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, req.PropertyId, ct);
        var orgId = access.OrganisationId;
        var ent = await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
            _db, _currentUser, orgId, SubscriptionFeatureCatalog.PropertyManagement, ct);
        if (!_currentUser.IsPlatformAdmin && ent.Usage.UsedUnits >= ent.Limits.MaxUnits)
        {
            throw new InvalidOperationException(
                $"Apartment limit reached ({ent.Usage.UsedUnits}/{ent.Limits.MaxUnits}) on your '{ent.PlanName}' package. Upgrade your subscription package to add more apartments.");
        }
        if (req.PublishToMarketplace && req.IsEnabled)
        {
            await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
                _db, _currentUser, orgId, SubscriptionFeatureCatalog.MarketplacePublishing, ct);
            if (!_currentUser.IsPlatformAdmin && ent.Usage.UsedActiveMarketplaceListings >= ent.Limits.ActiveMarketplaceListingsAllowance)
            {
                throw new InvalidOperationException(
                    $"Active marketplace listing limit reached ({ent.Usage.UsedActiveMarketplaceListings}/{ent.Limits.ActiveMarketplaceListingsAllowance}) on your '{ent.PlanName}' package.");
            }
        }
        var prop = await _db.Properties.FirstOrDefaultAsync(p => p.Id == req.PropertyId && p.OrganisationId == orgId && !p.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Property not found.");

        if (req.BuildingId.HasValue)
        {
            bool validBuilding = await _db.Buildings.AsNoTracking()
                .AnyAsync(b => b.Id == req.BuildingId.Value && b.PropertyId == prop.Id && b.OrganisationId == orgId, ct);
            if (!validBuilding)
                throw new UnauthorizedAccessException("Access denied: Selected building does not belong to this property.");
        }

        string safeCoverUrl = string.IsNullOrWhiteSpace(req.CoverImageUrl)
            ? "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80"
            : SanitiseOwnedOrHttpsImageUrl(orgId, req.CoverImageUrl);

        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);

        var unit = new Unit
        {
            OrganisationId = orgId,
            PropertyId = prop.Id,
            BuildingId = req.BuildingId,
            UnitNumber = req.UnitNumber.Trim(),
            UnitType = req.UnitType,
            UnitTypeLabel = string.IsNullOrWhiteSpace(req.UnitTypeLabel) ? null : req.UnitTypeLabel.Trim(),
            Condition = req.Condition,
            ConditionLabel = string.IsNullOrWhiteSpace(req.ConditionLabel) ? null : req.ConditionLabel.Trim(),
            Furnishing = req.Furnishing,
            FurnishingLabel = string.IsNullOrWhiteSpace(req.FurnishingLabel) ? null : req.FurnishingLabel.Trim(),
            Bedrooms = req.Bedrooms,
            Bathrooms = req.Bathrooms,
            Toilets = req.Toilets,
            FloorAreaSqm = req.FloorAreaSqm,
            StandardRentAmount = decimal.Round(req.StandardRentAmount, 2),
            AnnualServiceCharge = decimal.Round(req.AnnualServiceCharge, 2),
            CautionDepositAmount = decimal.Round(req.CautionDepositAmount, 2),
            LegalFeeAmount = decimal.Round(req.LegalFeeAmount, 2),
            AgencyFeeAmount = decimal.Round(req.AgencyFeeAmount, 2),
            RentFrequency = req.RentFrequency,
            IsEnabled = req.IsEnabled,
            IsMarkedVacant = req.IsMarkedVacant,
            VacantDateUtc = req.VacantDateUtc.HasValue
                ? DateTime.SpecifyKind(req.VacantDateUtc.Value, DateTimeKind.Utc)
                : (req.IsMarkedVacant ? DateTime.UtcNow.Date : null),
            CoverImageUrl = safeCoverUrl
        };
        _db.Units.Add(unit);

        if (req.OtherCharges is not null)
        {
            foreach (var oc in req.OtherCharges.Where(c => !string.IsNullOrWhiteSpace(c.ChargeName)))
            {
                _db.UnitOtherCharges.Add(new UnitOtherCharge
                {
                    OrganisationId = orgId,
                    PropertyId = prop.Id,
                    UnitId = unit.Id,
                    ChargeName = oc.ChargeName.Trim(),
                    Amount = decimal.Round(oc.Amount, 2),
                    IsRefundable = oc.IsRefundable,
                    Notes = oc.Notes
                });
            }
        }

        if (req.Bills is not null)
        {
            foreach (var b in req.Bills.Where(x => !string.IsNullOrWhiteSpace(x.BillName)))
            {
                _db.UnitBills.Add(new UnitBill
                {
                    OrganisationId = orgId,
                    PropertyId = prop.Id,
                    UnitId = unit.Id,
                    BillName = b.BillName.Trim(),
                    Category = string.IsNullOrWhiteSpace(b.Category) ? "General" : b.Category.Trim(),
                    Amount = decimal.Round(b.Amount, 2),
                    Cycle = b.Cycle,
                    IsMandatory = b.IsMandatory,
                    IsActive = true,
                    Notes = b.Notes
                });
            }
        }

        if (req.PublishToMarketplace && unit.IsEnabled)
        {
            var listing = new PropertyListing
            {
                OrganisationId = orgId,
                PropertyId = prop.Id,
                UnitId = unit.Id,
                PublishedByUserId = _currentUser.UserId!.Value,
                Title = $"{unit.Bedrooms}-Bedroom {unit.UnitType} at {prop.Name} ({unit.UnitNumber})",
                Slug = $"{prop.Name.ToLowerInvariant().Replace(" ", "-")}-{unit.UnitNumber.ToLowerInvariant().Replace(" ", "-")}-{Guid.NewGuid().ToString("N")[..5]}",
                Description = prop.Description,
                PropertyType = unit.UnitType,
                Condition = unit.Condition,
                Furnishing = unit.Furnishing,
                Status = ListingStatus.Published,
                StreetAddress = prop.StreetAddress,
                EstateName = prop.EstateOrLandmark,
                Neighbourhood = prop.Neighbourhood,
                CityOrLga = prop.CityOrLga,
                State = prop.State,
                Latitude = prop.Latitude,
                Longitude = prop.Longitude,
                Bedrooms = unit.Bedrooms,
                Bathrooms = unit.Bathrooms,
                Toilets = unit.Toilets,
                FloorAreaSqm = unit.FloorAreaSqm,
                AskingRent = unit.StandardRentAmount,
                ServiceCharge = unit.AnnualServiceCharge,
                CautionDeposit = unit.CautionDepositAmount,
                RentFrequency = unit.RentFrequency,
                HasBoreholeWater = prop.HasBoreholeWater,
                Has24HrSecurity = prop.Has24HrSecurity,
                HasStandbyGenerator = prop.HasStandbyGenerator,
                ParkingSpaces = prop.ParkingSpaces,
                AttributionType = "DirectLandlord",
                AttributionName = org.Name,
                IsVerifiedSource = org.IsVerified
            };
            _db.PropertyListings.Add(listing);
            _db.ListingImages.Add(new ListingImage
            {
                PropertyListingId = listing.Id,
                Url = unit.CoverImageUrl,
                Caption = listing.Title,
                IsCover = true,
                SortOrder = 1
            });

            var val = await _valuationEngine.EvaluateAsync(new ValuationSubjectInput(
                listing.Title, listing.State, listing.CityOrLga, listing.Neighbourhood, listing.EstateName,
                listing.PropertyType, listing.Condition, listing.Furnishing, listing.Bedrooms, listing.Bathrooms,
                listing.FloorAreaSqm, listing.AskingRent, listing.RentFrequency, listing.Latitude, listing.Longitude,
                listing.Has24HrSecurity, listing.HasStandbyGenerator, listing.Id, null, prop.Id, unit.Id), ct);
            _db.PropertyValuations.Add(val);
            listing.LatestValuationId = val.Id;
        }

        _audit.EnqueueAudit("Unit.Created", nameof(Unit), unit.Id.ToString(), orgId);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, unit, "Apartment added."));
    }

    [HttpPost("units/{id:guid}/clone")]
    public async Task<ActionResult<ApiEnvelope<object>>> CloneUnit(
        Guid id,
        [FromBody] CloneUnitRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var ent = await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
            _db, _currentUser, orgId, SubscriptionFeatureCatalog.PropertyManagement, ct);

        int count = Math.Clamp(req.Count <= 0 ? 1 : req.Count, 1, 20);
        if (!_currentUser.IsPlatformAdmin && ent.Usage.UsedUnits + count > ent.Limits.MaxUnits)
        {
            throw new InvalidOperationException(
                $"Cloning {count} apartment(s) would exceed your apartment limit ({ent.Usage.UsedUnits}/{ent.Limits.MaxUnits}) on your '{ent.PlanName}' package. Upgrade your subscription package to add more apartments.");
        }

        var sourceUnit = await _db.Units.AsNoTracking()
            .Include(u => u.OtherCharges)
            .Include(u => u.Bills)
            .FirstOrDefaultAsync(u => u.Id == id && u.OrganisationId == orgId && !u.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Source apartment to clone was not found.");

        var prop = await _db.Properties.AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == sourceUnit.PropertyId && p.OrganisationId == orgId && !p.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Property not found.");

        var existingUnitNumbers = (await _db.Units.AsNoTracking()
            .Where(u => u.PropertyId == prop.Id && !u.IsDeleted)
            .Select(u => u.UnitNumber)
            .ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var createdUnits = new List<Unit>(count);

        for (int i = 0; i < count; i++)
        {
            string chosenNumber = count == 1 && !string.IsNullOrWhiteSpace(req.NewUnitNumber)
                ? req.NewUnitNumber.Trim()
                : SuggestClonedUnitNumber(sourceUnit.UnitNumber, existingUnitNumbers, i + 1);
            existingUnitNumbers.Add(chosenNumber);

            var cloned = new Unit
            {
                OrganisationId = orgId,
                PropertyId = prop.Id,
                BuildingId = sourceUnit.BuildingId,
                UnitNumber = chosenNumber,
                UnitType = sourceUnit.UnitType,
                UnitTypeLabel = sourceUnit.UnitTypeLabel,
                Condition = sourceUnit.Condition,
                ConditionLabel = sourceUnit.ConditionLabel,
                Furnishing = sourceUnit.Furnishing,
                FurnishingLabel = sourceUnit.FurnishingLabel,
                Bedrooms = sourceUnit.Bedrooms,
                Bathrooms = sourceUnit.Bathrooms,
                Toilets = sourceUnit.Toilets,
                FloorAreaSqm = sourceUnit.FloorAreaSqm,
                StandardRentAmount = sourceUnit.StandardRentAmount,
                AnnualServiceCharge = sourceUnit.AnnualServiceCharge,
                CautionDepositAmount = sourceUnit.CautionDepositAmount,
                LegalFeeAmount = sourceUnit.LegalFeeAmount,
                AgencyFeeAmount = sourceUnit.AgencyFeeAmount,
                RentFrequency = sourceUnit.RentFrequency,
                IsEnabled = sourceUnit.IsEnabled,
                IsMarkedVacant = true,
                VacantDateUtc = DateTime.UtcNow.Date,
                IsAvailableForListing = true,
                CoverImageUrl = sourceUnit.CoverImageUrl
            };
            _db.Units.Add(cloned);

            foreach (var oc in sourceUnit.OtherCharges)
            {
                _db.UnitOtherCharges.Add(new UnitOtherCharge
                {
                    OrganisationId = orgId,
                    PropertyId = prop.Id,
                    UnitId = cloned.Id,
                    ChargeName = oc.ChargeName,
                    Amount = oc.Amount,
                    IsRefundable = oc.IsRefundable,
                    Notes = oc.Notes
                });
            }

            foreach (var b in sourceUnit.Bills)
            {
                _db.UnitBills.Add(new UnitBill
                {
                    OrganisationId = orgId,
                    PropertyId = prop.Id,
                    UnitId = cloned.Id,
                    BillName = b.BillName,
                    Category = b.Category,
                    Amount = b.Amount,
                    Cycle = b.Cycle,
                    IsMandatory = b.IsMandatory,
                    IsActive = b.IsActive,
                    Notes = b.Notes
                });
            }

            _audit.EnqueueAudit("Unit.Cloned", nameof(Unit), cloned.Id.ToString(), orgId, _currentUser.UserId,
                new { sourceUnitNumber = sourceUnit.UnitNumber, clonedUnitNumber = cloned.UnitNumber });
            createdUnits.Add(cloned);
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(
            true,
            createdUnits.Select(u => MapUnitDto(u, false, prop.Name)).ToList(),
            count == 1
                ? $"Cloned '{sourceUnit.UnitNumber}' into new apartment '{createdUnits[0].UnitNumber}'."
                : $"Cloned {count} apartments from '{sourceUnit.UnitNumber}'."));
    }

    private static string SuggestClonedUnitNumber(string baseNumber, HashSet<string> existing, int stepOffset)
    {
        string trimmed = baseNumber.Trim();
        // Pattern 1: ends with letter after digit e.g. "Flat 1A" -> "Flat 1B", "Flat 1C"
        var letterMatch = Regex.Match(trimmed, @"^(.*\d)([A-Za-z])$");
        if (letterMatch.Success)
        {
            string prefix = letterMatch.Groups[1].Value;
            char startChar = letterMatch.Groups[2].Value[0];
            bool isUpper = char.IsUpper(startChar);
            for (int delta = stepOffset; delta < 26; delta++)
            {
                int nextIdx = (char.ToUpperInvariant(startChar) - 'A') + delta;
                if (nextIdx >= 26) break;
                char nextChar = (char)((isUpper ? 'A' : 'a') + nextIdx);
                string candidate = $"{prefix}{nextChar}";
                if (!existing.Contains(candidate))
                    return candidate;
            }
        }

        // Pattern 2: ends with digits e.g. "Flat 1" -> "Flat 2", "Apt 101" -> "Apt 102"
        var numMatch = Regex.Match(trimmed, @"^(.*?)(\d+)$");
        if (numMatch.Success)
        {
            string prefix = numMatch.Groups[1].Value;
            string digits = numMatch.Groups[2].Value;
            if (int.TryParse(digits, out int num))
            {
                for (int next = num + 1; next < num + 200; next++)
                {
                    string formatted = digits.StartsWith('0')
                        ? next.ToString(new string('0', digits.Length))
                        : next.ToString();
                    string candidate = $"{prefix}{formatted}";
                    if (!existing.Contains(candidate))
                        return candidate;
                }
            }
        }

        // Fallback: "{Base} - Copy 2"
        for (int n = 2; n < 200; n++)
        {
            string candidate = n == 2 ? $"{trimmed} (Copy)" : $"{trimmed} (Copy {n})";
            if (!existing.Contains(candidate))
                return candidate;
        }

        return $"{trimmed}-{Guid.NewGuid().ToString("N")[..4].ToUpperInvariant()}";
    }

    [HttpPut("units/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateUnit(Guid id, [FromBody] UpdateUnitRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var unit = await _db.Units
            .Include(u => u.OtherCharges)
            .FirstOrDefaultAsync(u => u.Id == id && u.OrganisationId == orgId && !u.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Apartment not found.");
        access.EnsurePropertyAccess(unit.PropertyId);

        unit.UnitNumber = req.UnitNumber.Trim();
        unit.UnitType = req.UnitType;
        unit.UnitTypeLabel = string.IsNullOrWhiteSpace(req.UnitTypeLabel) ? null : req.UnitTypeLabel.Trim();
        unit.Condition = req.Condition;
        unit.ConditionLabel = string.IsNullOrWhiteSpace(req.ConditionLabel) ? null : req.ConditionLabel.Trim();
        unit.Furnishing = req.Furnishing;
        unit.FurnishingLabel = string.IsNullOrWhiteSpace(req.FurnishingLabel) ? null : req.FurnishingLabel.Trim();
        unit.Bedrooms = req.Bedrooms;
        unit.Bathrooms = req.Bathrooms;
        unit.Toilets = req.Toilets;
        unit.FloorAreaSqm = req.FloorAreaSqm;
        unit.StandardRentAmount = decimal.Round(req.StandardRentAmount, 2);
        unit.RentFrequency = req.RentFrequency;
        unit.AnnualServiceCharge = decimal.Round(req.AnnualServiceCharge, 2);
        unit.CautionDepositAmount = decimal.Round(req.CautionDepositAmount, 2);
        unit.LegalFeeAmount = decimal.Round(req.LegalFeeAmount, 2);
        unit.AgencyFeeAmount = decimal.Round(req.AgencyFeeAmount, 2);
        unit.IsEnabled = req.IsEnabled;

        if (req.OtherCharges is not null)
        {
            _db.UnitOtherCharges.RemoveRange(unit.OtherCharges);
            foreach (var oc in req.OtherCharges.Where(c => !string.IsNullOrWhiteSpace(c.ChargeName)))
            {
                _db.UnitOtherCharges.Add(new UnitOtherCharge
                {
                    OrganisationId = orgId,
                    PropertyId = unit.PropertyId,
                    UnitId = unit.Id,
                    ChargeName = oc.ChargeName.Trim(),
                    Amount = decimal.Round(oc.Amount, 2),
                    IsRefundable = oc.IsRefundable,
                    Notes = oc.Notes
                });
            }
        }

        // Sync linked Marketplace listing if present
        var linkedListings = await _db.PropertyListings
            .Where(l => l.UnitId == unit.Id && l.OrganisationId == orgId)
            .ToListAsync(ct);
        foreach (var l in linkedListings)
        {
            l.Bedrooms = unit.Bedrooms;
            l.Bathrooms = unit.Bathrooms;
            l.Toilets = unit.Toilets;
            l.AskingRent = unit.StandardRentAmount;
            l.ServiceCharge = unit.AnnualServiceCharge;
            l.CautionDeposit = unit.CautionDepositAmount;
            l.RentFrequency = unit.RentFrequency;
            if (!unit.IsEnabled && l.Status == ListingStatus.Published)
                l.Status = ListingStatus.Paused;
        }

        _audit.EnqueueAudit("Unit.Updated", nameof(Unit), unit.Id.ToString(), orgId);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, unit, "Apartment updated."));
    }

    [HttpDelete("units/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> DeleteUnit(Guid id, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.OwnerAndAdmin, null, null, ct);
        var orgId = access.OrganisationId;
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == id && u.OrganisationId == orgId && !u.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Apartment not found.");
        access.EnsurePropertyAccess(unit.PropertyId);

        var now = DateTime.UtcNow;
        bool hasActiveTenancy = await _db.Tenancies.AnyAsync(t =>
            t.UnitId == unit.Id &&
            (t.Status == TenancyStatus.Active || t.Status == TenancyStatus.ExpiringSoon) &&
            t.StartDateUtc <= now && t.EndDateUtc >= now, ct);

        if (hasActiveTenancy)
            throw new InvalidOperationException("Cannot delete an apartment with an active occupied tenancy. Mark the apartment vacant (ending the tenancy) or disable it instead.");

        string unitLabel = unit.UnitNumber;

        // Delete all apartment pictures & prefix objects from Google Cloud Storage
        var unitImages = await _db.PropertyImages
            .Where(img => img.OrganisationId == orgId && img.UnitId == unit.Id)
            .ToListAsync(ct);
        var linkedListings = await _db.PropertyListings
            .Include(l => l.Images)
            .Where(l => l.UnitId == unit.Id && l.OrganisationId == orgId)
            .ToListAsync(ct);
        var listingIds = linkedListings.Select(l => l.Id).ToHashSet();

        var cloudKeys = new HashSet<string>(StringComparer.Ordinal)
        {
            $"organisations/{orgId:N}/apartments/{unit.Id:N}/"
        };
        if (!string.IsNullOrWhiteSpace(unit.CoverImageUrl))
            cloudKeys.Add(unit.CoverImageUrl);

        var storedIds = new HashSet<Guid>();
        foreach (var img in unitImages)
        {
            if (!string.IsNullOrWhiteSpace(img.Url)) cloudKeys.Add(img.Url);
            if (img.StorageFileId.HasValue) storedIds.Add(img.StorageFileId.Value);
        }
        foreach (var l in linkedListings)
        {
            foreach (var li in l.Images)
            {
                if (!string.IsNullOrWhiteSpace(li.Url)) cloudKeys.Add(li.Url);
            }
        }

        var unitStoredFiles = storedIds.Count > 0
            ? await _db.StoredFiles.Where(sf => storedIds.Contains(sf.Id)).ToListAsync(ct)
            : new List<Domain.Modules.Storage.StoredFile>();
        foreach (var sf in unitStoredFiles)
        {
            if (!string.IsNullOrWhiteSpace(sf.ObjectKey)) cloudKeys.Add(sf.ObjectKey);
        }

        await _storage.DeleteObjectsAsync(cloudKeys, null, ct);

        if (unitStoredFiles.Count > 0)
        {
            var sfIds = unitStoredFiles.Select(x => x.Id).ToHashSet();
            _db.FileAccessRecords.RemoveRange(await _db.FileAccessRecords.Where(fa => sfIds.Contains(fa.StoredFileId)).ToListAsync(ct));
            _db.FileProcessingJobs.RemoveRange(await _db.FileProcessingJobs.Where(fj => sfIds.Contains(fj.StoredFileId)).ToListAsync(ct));
            _db.StoredFiles.RemoveRange(unitStoredFiles);
        }

        _db.PropertyImages.RemoveRange(unitImages);
        _db.UnitAmenities.RemoveRange(await _db.UnitAmenities.Where(ua => ua.UnitId == unit.Id).ToListAsync(ct));
        _db.UnitOtherCharges.RemoveRange(await _db.UnitOtherCharges.Where(oc => oc.UnitId == unit.Id).ToListAsync(ct));
        _db.UnitBills.RemoveRange(await _db.UnitBills.Where(ub => ub.UnitId == unit.Id).ToListAsync(ct));
        _db.TenantInvitations.RemoveRange(await _db.TenantInvitations.Where(ti => ti.UnitId == unit.Id && !ti.IsUsed).ToListAsync(ct));

        if (linkedListings.Count > 0)
        {
            foreach (var l in linkedListings) l.LatestValuationId = null;
            await _db.SaveChangesAsync(ct);

            var vals = await _db.PropertyValuations
                .Where(v => v.UnitId == unit.Id || (v.InternalListingId != null && listingIds.Contains(v.InternalListingId.Value)))
                .ToListAsync(ct);
            var valIds = vals.Select(v => v.Id).ToHashSet();

            var hhMatches = await _db.HouseHuntingMatches
                .Where(m => (m.InternalListingId != null && listingIds.Contains(m.InternalListingId.Value)) ||
                            (m.ValuationId != null && valIds.Contains(m.ValuationId.Value)))
                .ToListAsync(ct);
            var hhMatchIds = hhMatches.Select(m => m.Id).ToHashSet();
            if (hhMatchIds.Count > 0 || listingIds.Count > 0)
            {
                _db.HouseHuntingActions.RemoveRange(await _db.HouseHuntingActions
                    .Where(a => (a.MatchId != null && hhMatchIds.Contains(a.MatchId.Value)) ||
                                (a.InternalListingId != null && listingIds.Contains(a.InternalListingId.Value)))
                    .ToListAsync(ct));
                _db.HouseHuntingMatches.RemoveRange(hhMatches);
            }

            _db.HouseHuntingShortlists.RemoveRange(await _db.HouseHuntingShortlists.Where(s => listingIds.Contains(s.PropertyListingId)).ToListAsync(ct));
            _db.ListingEnquiries.RemoveRange(await _db.ListingEnquiries.Where(e => listingIds.Contains(e.PropertyListingId)).ToListAsync(ct));
            _db.ListingReports.RemoveRange(await _db.ListingReports.Where(r => listingIds.Contains(r.PropertyListingId)).ToListAsync(ct));
            _db.ListingModerationRecords.RemoveRange(await _db.ListingModerationRecords.Where(mr => listingIds.Contains(mr.PropertyListingId)).ToListAsync(ct));
            _db.ListingImages.RemoveRange(linkedListings.SelectMany(l => l.Images));
            _db.ValuationComparables.RemoveRange(await _db.ValuationComparables.Where(vc => valIds.Contains(vc.PropertyValuationId) || (vc.ComparableInternalListingId != null && listingIds.Contains(vc.ComparableInternalListingId.Value))).ToListAsync(ct));
            _db.ValuationHistories.RemoveRange(await _db.ValuationHistories.Where(vh => valIds.Contains(vh.PropertyValuationId) || (vh.InternalListingId != null && listingIds.Contains(vh.InternalListingId.Value))).ToListAsync(ct));
            _db.PropertyValuations.RemoveRange(vals);
            _db.PropertyListings.RemoveRange(linkedListings);
        }

        bool hasHistoricalTenancyRefs = await _db.Tenancies.AnyAsync(t => t.UnitId == unit.Id, ct) ||
                                        await _db.MaintenanceRequests.AnyAsync(m => m.UnitId == unit.Id, ct);
        if (hasHistoricalTenancyRefs)
        {
            unit.IsDeleted = true;
            unit.IsEnabled = false;
            unit.DeletedAtUtc = DateTime.UtcNow;
        }
        else
        {
            _db.Units.Remove(unit);
        }

        _audit.EnqueueAudit("Unit.Deleted", nameof(Unit), id.ToString(), orgId, _currentUser.UserId,
            new { summary = $"Deleted apartment '{unitLabel}' and removed {unitImages.Count} picture(s) from Google Cloud" });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, null, $"Apartment '{unitLabel}' and all its cloud pictures were deleted."));
    }

    [HttpPatch("units/{id:guid}/enabled")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleUnitEnabled(Guid id, [FromBody] ToggleUnitEnabledRequest req, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == id && u.OrganisationId == orgId && !u.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Apartment not found.");

        unit.IsEnabled = req.IsEnabled;

        var linkedListings = await _db.PropertyListings.Where(l => l.UnitId == unit.Id).ToListAsync(ct);
        foreach (var l in linkedListings)
        {
            if (!req.IsEnabled && l.Status == ListingStatus.Published)
                l.Status = ListingStatus.Paused;
            else if (req.IsEnabled && l.Status == ListingStatus.Paused)
                l.Status = ListingStatus.Published;
        }

        _audit.EnqueueAudit(req.IsEnabled ? "Unit.Enabled" : "Unit.Disabled", nameof(Unit), unit.Id.ToString(), orgId);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, unit, req.IsEnabled ? "Apartment enabled." : "Apartment disabled."));
    }

    [HttpPatch("units/{id:guid}/vacant")]
    public async Task<ActionResult<ApiEnvelope<object>>> SetUnitVacant(Guid id, [FromBody] SetUnitVacantRequest req, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == id && u.OrganisationId == orgId && !u.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Apartment not found.");

        unit.IsMarkedVacant = req.IsVacant;
        unit.VacantDateUtc = req.IsVacant
            ? (req.VacantDateUtc.HasValue ? DateTime.SpecifyKind(req.VacantDateUtc.Value, DateTimeKind.Utc) : DateTime.UtcNow.Date)
            : null;
        unit.IsAvailableForListing = req.IsVacant;

        if (req.IsVacant && req.EndActiveTenancyNow)
        {
            var activeTenancies = await _db.Tenancies
                .Where(t => t.UnitId == unit.Id && t.OrganisationId == orgId &&
                            (t.Status == TenancyStatus.Active || t.Status == TenancyStatus.ExpiringSoon))
                .ToListAsync(ct);

            foreach (var t in activeTenancies)
            {
                t.Status = TenancyStatus.Terminated;
                t.TerminatedAtUtc = unit.VacantDateUtc ?? DateTime.UtcNow;
                t.TerminationReason = "Apartment set as vacant by landlord/manager";
                if (t.EndDateUtc > DateTime.UtcNow)
                    t.EndDateUtc = DateTime.UtcNow;
            }
        }

        _audit.EnqueueAudit("Unit.VacancyUpdated", nameof(Unit), unit.Id.ToString(), orgId, _currentUser.UserId, new { req.IsVacant, unit.VacantDateUtc });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, unit,
            req.IsVacant
                ? $"Apartment set as vacant (Vacant date: {unit.VacantDateUtc:dd MMM yyyy})."
                : "Vacancy status cleared."));
    }

    // --- Per-Apartment Bills & Cycles (Water, Security, Waste, etc.) ---
    [HttpGet("units/{unitId:guid}/bills")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetUnitBills(Guid unitId, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var bills = await _db.UnitBills.AsNoTracking()
            .Where(b => b.UnitId == unitId && b.OrganisationId == orgId)
            .OrderBy(b => b.BillName)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, bills));
    }

    [HttpPost("units/{unitId:guid}/bills")]
    public async Task<ActionResult<ApiEnvelope<object>>> AddUnitBill(Guid unitId, [FromBody] UnitBillInputDto req, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.RecurringUtilityBills, ct);
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == unitId && u.OrganisationId == orgId && !u.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Apartment not found.");

        var bill = new UnitBill
        {
            OrganisationId = orgId,
            PropertyId = unit.PropertyId,
            UnitId = unit.Id,
            BillName = req.BillName.Trim(),
            Category = string.IsNullOrWhiteSpace(req.Category) ? "General" : req.Category.Trim(),
            Amount = decimal.Round(req.Amount, 2),
            Cycle = req.Cycle,
            IsMandatory = req.IsMandatory,
            IsActive = true,
            Notes = req.Notes
        };
        _db.UnitBills.Add(bill);
        _audit.EnqueueAudit("UnitBill.Added", nameof(UnitBill), bill.Id.ToString(), orgId, _currentUser.UserId, new { bill.BillName, bill.Amount, bill.Cycle });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, bill, "Apartment bill added."));
    }

    [HttpPut("units/{unitId:guid}/bills/{billId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateUnitBill(Guid unitId, Guid billId, [FromBody] UnitBillInputDto req, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var bill = await _db.UnitBills.FirstOrDefaultAsync(b => b.Id == billId && b.UnitId == unitId && b.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Bill not found.");

        bill.BillName = req.BillName.Trim();
        bill.Category = string.IsNullOrWhiteSpace(req.Category) ? "General" : req.Category.Trim();
        bill.Amount = decimal.Round(req.Amount, 2);
        bill.Cycle = req.Cycle;
        bill.IsMandatory = req.IsMandatory;
        bill.Notes = req.Notes;
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, bill, "Apartment bill updated."));
    }

    [HttpDelete("units/{unitId:guid}/bills/{billId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> DeleteUnitBill(Guid unitId, Guid billId, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var bill = await _db.UnitBills.FirstOrDefaultAsync(b => b.Id == billId && b.UnitId == unitId && b.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Bill not found.");

        _db.UnitBills.Remove(bill);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, null, "Apartment bill removed."));
    }

    // --- Per-Apartment Custom Other Charges (Legal, Security Damages, Caution, etc.) ---
    [HttpPost("units/{unitId:guid}/charges")]
    public async Task<ActionResult<ApiEnvelope<object>>> AddUnitOtherCharge(Guid unitId, [FromBody] UnitOtherChargeInputDto req, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == unitId && u.OrganisationId == orgId && !u.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Apartment not found.");

        var charge = new UnitOtherCharge
        {
            OrganisationId = orgId,
            PropertyId = unit.PropertyId,
            UnitId = unit.Id,
            ChargeName = req.ChargeName.Trim(),
            Amount = decimal.Round(req.Amount, 2),
            IsRefundable = req.IsRefundable,
            Notes = req.Notes
        };
        _db.UnitOtherCharges.Add(charge);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, charge, "Charge added to apartment."));
    }

    [HttpDelete("units/{unitId:guid}/charges/{chargeId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> DeleteUnitOtherCharge(Guid unitId, Guid chargeId, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var charge = await _db.UnitOtherCharges.FirstOrDefaultAsync(c => c.Id == chargeId && c.UnitId == unitId && c.OrganisationId == orgId, ct)
                     ?? throw new KeyNotFoundException("Charge not found.");

        _db.UnitOtherCharges.Remove(charge);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, null, "Charge removed."));
    }

    // --- Per-Apartment Picture Gallery (Max 5 Pictures per Apartment) ---
    public const int MaxUnitPhotos = 5;

    private static readonly HashSet<string> AllowedApartmentPhotoContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
    };

    private sealed record UnitPhotoDto(
        Guid Id,
        string Url,
        string? Caption,
        bool IsPrimary,
        int SortOrder,
        DateTime CreatedAtUtc);

    private async Task<Dictionary<Guid, List<UnitPhotoDto>>> LoadSignedUnitPhotosMapAsync(
        Guid orgId,
        IReadOnlyCollection<Guid> unitIds,
        CancellationToken ct)
    {
        var result = new Dictionary<Guid, List<UnitPhotoDto>>();
        if (unitIds.Count == 0)
            return result;

        var rawImages = await _db.PropertyImages.AsNoTracking()
            .Where(img => img.OrganisationId == orgId && img.UnitId.HasValue && unitIds.Contains(img.UnitId.Value))
            .OrderBy(img => img.SortOrder)
            .ThenBy(img => img.CreatedAtUtc)
            .ToListAsync(ct);

        if (rawImages.Count == 0)
            return result;

        foreach (var grp in rawImages.GroupBy(i => i.UnitId!.Value))
        {
            var list = new List<UnitPhotoDto>();
            foreach (var img in grp.Take(MaxUnitPhotos))
            {
                string signedUrl = await _storage.SignObjectReadUrlAsync(img.Url, 240, ct);
                list.Add(new UnitPhotoDto(
                    img.Id,
                    signedUrl,
                    img.Caption,
                    img.IsPrimary,
                    img.SortOrder,
                    img.CreatedAtUtc));
            }
            result[grp.Key] = list;
        }

        return result;
    }

    private async Task SyncLinkedMarketplaceListingImagesAsync(Guid orgId, Unit unit, IReadOnlyList<PropertyImage> orderedPhotos, CancellationToken ct)
    {
        var linkedListings = await _db.PropertyListings
            .Include(l => l.Images)
            .Where(l => l.OrganisationId == orgId && l.UnitId == unit.Id)
            .ToListAsync(ct);

        if (linkedListings.Count == 0)
            return;

        foreach (var listing in linkedListings)
        {
            _db.ListingImages.RemoveRange(listing.Images);

            if (orderedPhotos.Count > 0)
            {
                int order = 1;
                foreach (var ph in orderedPhotos.Take(MaxUnitPhotos))
                {
                    // Persist canonical ObjectKey rather than an expiring signed URL; sign dynamically on read!
                    _db.ListingImages.Add(new ListingImage
                    {
                        PropertyListingId = listing.Id,
                        Url = ph.Url,
                        Caption = ph.Caption ?? listing.Title,
                        IsCover = order == 1,
                        SortOrder = order++
                    });
                }
            }
            else if (!string.IsNullOrWhiteSpace(unit.CoverImageUrl))
            {
                _db.ListingImages.Add(new ListingImage
                {
                    PropertyListingId = listing.Id,
                    Url = unit.CoverImageUrl,
                    Caption = listing.Title,
                    IsCover = true,
                    SortOrder = 1
                });
            }
        }
    }

    [HttpGet("units/{unitId:guid}/photos")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetUnitPhotos(Guid unitId, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        bool exists = await _db.Units.AsNoTracking()
            .AnyAsync(u => u.Id == unitId && u.OrganisationId == orgId && !u.IsDeleted, ct);
        if (!exists)
            throw new KeyNotFoundException("Apartment not found.");

        var map = await LoadSignedUnitPhotosMapAsync(orgId, new[] { unitId }, ct);
        var photos = map.GetValueOrDefault(unitId) ?? new List<UnitPhotoDto>();
        return Ok(new ApiEnvelope<object>(true, new
        {
            UnitId = unitId,
            MaxPhotos = MaxUnitPhotos,
            UploadedCount = photos.Count,
            RemainingSlots = Math.Max(0, MaxUnitPhotos - photos.Count),
            Photos = photos
        }));
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
    [HttpPost("units/{unitId:guid}/photos")]
    [RequestSizeLimit(25_000_000)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadUnitPhotos(
        Guid unitId,
        [FromForm] List<IFormFile>? files,
        IFormFile? file,
        CancellationToken ct = default)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.PropertyManagement, ct);

        var unit = await _db.Units
            .FirstOrDefaultAsync(u => u.Id == unitId && u.OrganisationId == orgId && !u.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Apartment not found.");

        var incomingFiles = new List<IFormFile>();
        if (files is { Count: > 0 })
            incomingFiles.AddRange(files.Where(f => f is not null && f.Length > 0));
        if (file is not null && file.Length > 0 && !incomingFiles.Contains(file))
            incomingFiles.Add(file);

        if (incomingFiles.Count == 0)
            throw new InvalidOperationException("Please select at least one picture file (JPG, PNG, WebP, or GIF) to upload.");

        var existingPhotos = await _db.PropertyImages
            .Where(img => img.OrganisationId == orgId && img.UnitId == unit.Id)
            .OrderBy(img => img.SortOrder)
            .ThenBy(img => img.CreatedAtUtc)
            .ToListAsync(ct);

        if (existingPhotos.Count >= MaxUnitPhotos || existingPhotos.Count + incomingFiles.Count > MaxUnitPhotos)
        {
            int remaining = Math.Max(0, MaxUnitPhotos - existingPhotos.Count);
            throw new InvalidOperationException(
                remaining == 0
                    ? $"Maximum of {MaxUnitPhotos} pictures already uploaded for apartment '{unit.UnitNumber}'. Delete a picture first before uploading a replacement."
                    : $"You can upload at most {MaxUnitPhotos} pictures per apartment ({existingPhotos.Count}/{MaxUnitPhotos} currently uploaded; {remaining} slot(s) remaining).");
        }

        foreach (var f in incomingFiles)
        {
            if (string.IsNullOrWhiteSpace(f.ContentType) || !AllowedApartmentPhotoContentTypes.Contains(f.ContentType))
            {
                throw new InvalidOperationException($"File '{f.FileName}' is not a supported image format. Allowed formats: JPG, PNG, WebP, GIF.");
            }
        }

        var uid = _currentUser.UserId!.Value;
        int nextSortOrder = existingPhotos.Count == 0 ? 1 : existingPhotos.Max(x => x.SortOrder) + 1;

        foreach (var f in incomingFiles)
        {
            await using var stream = f.OpenReadStream();
            var stored = await _storage.UploadDirectAsync(
                uid,
                orgId,
                f.FileName,
                f.ContentType,
                stream,
                isPublic: false,
                scope: "organisation",
                category: $"apartments/{unit.Id:N}/photos",
                ct);

            var imgEntity = new PropertyImage
            {
                OrganisationId = orgId,
                PropertyId = unit.PropertyId,
                UnitId = unit.Id,
                StorageFileId = stored.Id,
                Url = stored.ObjectKey,
                Caption = Path.GetFileNameWithoutExtension(stored.OriginalFileName),
                IsPrimary = existingPhotos.Count == 0,
                SortOrder = nextSortOrder++
            };
            _db.PropertyImages.Add(imgEntity);
            existingPhotos.Add(imgEntity);
        }

        for (int i = 0; i < existingPhotos.Count; i++)
        {
            existingPhotos[i].SortOrder = i + 1;
            existingPhotos[i].IsPrimary = i == 0;
        }

        unit.CoverImageUrl = existingPhotos[0].Url;
        await SyncLinkedMarketplaceListingImagesAsync(orgId, unit, existingPhotos, ct);

        _audit.EnqueueAudit("UnitPhoto.Uploaded", nameof(Unit), unit.Id.ToString(), orgId, uid,
            new { unitNumber = unit.UnitNumber, uploadedCount = incomingFiles.Count, totalPhotos = existingPhotos.Count });
        await _db.SaveChangesAsync(ct);

        var updatedMap = await LoadSignedUnitPhotosMapAsync(orgId, new[] { unit.Id }, ct);
        var updatedPhotos = updatedMap.GetValueOrDefault(unit.Id) ?? new List<UnitPhotoDto>();

        return Ok(new ApiEnvelope<object>(
            true,
            new
            {
                UnitId = unit.Id,
                MaxPhotos = MaxUnitPhotos,
                UploadedCount = updatedPhotos.Count,
                RemainingSlots = Math.Max(0, MaxUnitPhotos - updatedPhotos.Count),
                Photos = updatedPhotos
            },
            $"Uploaded {incomingFiles.Count} picture{(incomingFiles.Count == 1 ? "" : "s")} to '{unit.UnitNumber}' ({updatedPhotos.Count}/{MaxUnitPhotos})."));
    }

    [HttpPatch("units/{unitId:guid}/photos/{photoId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateUnitPhoto(
        Guid unitId,
        Guid photoId,
        [FromBody] UpdateUnitPhotoRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var unit = await _db.Units
            .FirstOrDefaultAsync(u => u.Id == unitId && u.OrganisationId == orgId && !u.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Apartment not found.");

        var photos = await _db.PropertyImages
            .Where(img => img.OrganisationId == orgId && img.UnitId == unit.Id)
            .OrderBy(img => img.SortOrder)
            .ThenBy(img => img.CreatedAtUtc)
            .ToListAsync(ct);

        var idx = photos.FindIndex(img => img.Id == photoId);
        if (idx < 0)
            throw new KeyNotFoundException("Apartment picture not found.");

        var target = photos[idx];
        if (req.Caption is not null)
        {
            target.Caption = string.IsNullOrWhiteSpace(req.Caption) ? null : req.Caption.Trim();
        }

        if (req.MakePrimary == true && idx > 0)
        {
            photos.RemoveAt(idx);
            photos.Insert(0, target);
        }
        else if (req.MoveDirection.HasValue && req.MoveDirection.Value != 0)
        {
            int newIdx = Math.Clamp(idx + (req.MoveDirection.Value < 0 ? -1 : 1), 0, photos.Count - 1);
            if (newIdx != idx)
            {
                photos.RemoveAt(idx);
                photos.Insert(newIdx, target);
            }
        }

        for (int i = 0; i < photos.Count; i++)
        {
            photos[i].SortOrder = i + 1;
            photos[i].IsPrimary = i == 0;
        }

        if (photos.Count > 0)
        {
            unit.CoverImageUrl = photos[0].Url;
        }
        await SyncLinkedMarketplaceListingImagesAsync(orgId, unit, photos, ct);
        await _db.SaveChangesAsync(ct);

        var updatedMap = await LoadSignedUnitPhotosMapAsync(orgId, new[] { unit.Id }, ct);
        var updatedPhotos = updatedMap.GetValueOrDefault(unit.Id) ?? new List<UnitPhotoDto>();
        return Ok(new ApiEnvelope<object>(true, new
        {
            UnitId = unit.Id,
            MaxPhotos = MaxUnitPhotos,
            UploadedCount = updatedPhotos.Count,
            RemainingSlots = Math.Max(0, MaxUnitPhotos - updatedPhotos.Count),
            Photos = updatedPhotos
        }, "Apartment gallery updated."));
    }

    [HttpDelete("units/{unitId:guid}/photos/{photoId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> DeleteUnitPhoto(Guid unitId, Guid photoId, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var unit = await _db.Units
            .FirstOrDefaultAsync(u => u.Id == unitId && u.OrganisationId == orgId && !u.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Apartment not found.");

        var targetPhoto = await _db.PropertyImages
            .FirstOrDefaultAsync(img => img.Id == photoId && img.UnitId == unit.Id && img.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Apartment picture not found.");

        var keysToDelete = new HashSet<string>(StringComparer.Ordinal);
        if (!string.IsNullOrWhiteSpace(targetPhoto.Url))
            keysToDelete.Add(targetPhoto.Url);

        Domain.Modules.Storage.StoredFile? stored = null;
        if (targetPhoto.StorageFileId.HasValue)
        {
            stored = await _db.StoredFiles.FirstOrDefaultAsync(f => f.Id == targetPhoto.StorageFileId.Value && f.OrganisationId == orgId, ct);
            if (stored is not null && !string.IsNullOrWhiteSpace(stored.ObjectKey))
                keysToDelete.Add(stored.ObjectKey);
        }

        if (keysToDelete.Count > 0)
        {
            await _storage.DeleteObjectsAsync(keysToDelete, null, ct);
        }

        if (stored is not null)
        {
            _db.FileAccessRecords.RemoveRange(await _db.FileAccessRecords.Where(fa => fa.StoredFileId == stored.Id).ToListAsync(ct));
            _db.FileProcessingJobs.RemoveRange(await _db.FileProcessingJobs.Where(fj => fj.StoredFileId == stored.Id).ToListAsync(ct));
            _db.StoredFiles.Remove(stored);
        }

        _db.PropertyImages.Remove(targetPhoto);
        await _db.SaveChangesAsync(ct);

        var remaining = await _db.PropertyImages
            .Where(img => img.OrganisationId == orgId && img.UnitId == unit.Id)
            .OrderBy(img => img.SortOrder)
            .ThenBy(img => img.CreatedAtUtc)
            .ToListAsync(ct);

        for (int i = 0; i < remaining.Count; i++)
        {
            remaining[i].SortOrder = i + 1;
            remaining[i].IsPrimary = i == 0;
        }

        unit.CoverImageUrl = remaining.Count > 0
            ? remaining[0].Url
            : "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80";

        await SyncLinkedMarketplaceListingImagesAsync(orgId, unit, remaining, ct);

        _audit.EnqueueAudit("UnitPhoto.Deleted", nameof(Unit), unit.Id.ToString(), orgId, _currentUser.UserId,
            new { unitNumber = unit.UnitNumber, photoId, remainingPhotos = remaining.Count });
        await _db.SaveChangesAsync(ct);

        var updatedMap = await LoadSignedUnitPhotosMapAsync(orgId, new[] { unit.Id }, ct);
        var updatedPhotos = updatedMap.GetValueOrDefault(unit.Id) ?? new List<UnitPhotoDto>();

        return Ok(new ApiEnvelope<object>(
            true,
            new
            {
                UnitId = unit.Id,
                MaxPhotos = MaxUnitPhotos,
                UploadedCount = updatedPhotos.Count,
                RemainingSlots = Math.Max(0, MaxUnitPhotos - updatedPhotos.Count),
                Photos = updatedPhotos
            },
            $"Deleted picture from '{unit.UnitNumber}' ({updatedPhotos.Count}/{MaxUnitPhotos} remaining)."));
    }

    private static object MapUnitDto(
        Unit u,
        bool derivedOccupied,
        string? propertyName = null,
        IReadOnlyList<UnitPhotoDto>? photos = null)
    {
        var safePhotos = photos ?? Array.Empty<UnitPhotoDto>();
        return new
        {
            u.Id,
            u.PropertyId,
            PropertyName = propertyName,
            u.UnitNumber,
            UnitType = u.UnitType.ToString(),
            u.UnitTypeLabel,
            Condition = u.Condition.ToString(),
            u.ConditionLabel,
            Furnishing = u.Furnishing.ToString(),
            u.FurnishingLabel,
            u.Bedrooms,
            u.Bathrooms,
            u.Toilets,
            u.FloorAreaSqm,
            u.StandardRentAmount,
            u.AnnualServiceCharge,
            u.CautionDepositAmount,
            u.LegalFeeAmount,
            u.AgencyFeeAmount,
            RentFrequency = u.RentFrequency.ToString(),
            u.IsEnabled,
            u.IsMarkedVacant,
            u.VacantDateUtc,
            DerivedOccupied = derivedOccupied,
            u.IsAvailableForListing,
            CoverImageUrl = safePhotos.Count > 0 ? safePhotos[0].Url : u.CoverImageUrl,
            PhotoCount = safePhotos.Count,
            Photos = safePhotos,
            OtherCharges = (u.OtherCharges ?? Array.Empty<UnitOtherCharge>()).Select(c => new
            {
                c.Id,
                c.ChargeName,
                c.Amount,
                c.IsRefundable,
                c.Notes
            }),
            Bills = (u.Bills ?? Array.Empty<UnitBill>()).Select(b => new
            {
                b.Id,
                b.BillName,
                b.Category,
                b.Amount,
                Cycle = b.Cycle.ToString(),
                b.IsMandatory,
                b.IsActive,
                b.Notes
            })
        };
    }

    // --- Tenants, Invitations, Tenancies & Agreements ---
    [HttpGet("tenants")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenants(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var now = DateTime.UtcNow;

        var tenants = await _db.Tenants.AsNoTracking()
            .Where(t => t.OrganisationId == orgId)
            .OrderByDescending(t => t.CreatedAtUtc)
            .ToListAsync(ct);

        var tenancyRows = await (
            from tnc in _db.Tenancies.AsNoTracking()
            join p in _db.Properties.AsNoTracking() on tnc.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on tnc.UnitId equals u.Id
            where tnc.OrganisationId == orgId
            orderby tnc.EndDateUtc descending
            select new
            {
                tnc.Id,
                tnc.TenantId,
                PropertyName = p.Name,
                u.UnitNumber,
                tnc.StartDateUtc,
                tnc.EndDateUtc,
                tnc.RentAmount,
                RentFrequency = tnc.RentFrequency.ToString(),
                RawStatus = tnc.Status
            }).ToListAsync(ct);

        var allInvitations = await _db.TenantInvitations.AsNoTracking()
            .Where(i => i.OrganisationId == orgId)
            .OrderByDescending(i => i.CreatedAtUtc)
            .ToListAsync(ct);

        // Every tenant exposed in the directory is tied to a tenancy
        var enrichedTenants = tenants
            .Select(t =>
            {
                var myTenancies = tenancyRows.Where(x => x.TenantId == t.Id).ToList();
                var primary = myTenancies.FirstOrDefault(x =>
                                  x.RawStatus != TenancyStatus.Expired &&
                                  x.RawStatus != TenancyStatus.Terminated &&
                                  x.EndDateUtc >= now)
                              ?? myTenancies.FirstOrDefault();

                bool isOngoing = primary is not null &&
                                 primary.RawStatus != TenancyStatus.Expired &&
                                 primary.RawStatus != TenancyStatus.Terminated &&
                                 primary.EndDateUtc >= now;

                var latestInv = primary is null
                    ? null
                    : allInvitations.FirstOrDefault(i => i.DraftTenancyId == primary.Id);
                bool invActivated = latestInv is { IsUsed: true, IsDeactivated: false } ||
                                    (latestInv is null && t.PortalConsentAccepted);
                bool invDeactivated = latestInv is { IsDeactivated: true };
                string? openCode = latestInv is { IsUsed: false, IsDeactivated: false }
                    ? latestInv.InvitationCodePreview
                    : null;

                return new
                {
                    t.Id,
                    t.UserId,
                    t.FullName,
                    t.Email,
                    t.PhoneNumber,
                    t.EmployerOrOccupation,
                    t.EmergencyContactName,
                    t.EmergencyContactPhone,
                    PortalConsentAccepted = invActivated,
                    TenancyCount = myTenancies.Count,
                    CurrentTenancy = primary is null ? null : new
                    {
                        TenancyId = primary.Id,
                        primary.PropertyName,
                        primary.UnitNumber,
                        primary.StartDateUtc,
                        primary.EndDateUtc,
                        primary.RentAmount,
                        primary.RentFrequency,
                        IsOngoing = isOngoing,
                        PortalConsentAccepted = invActivated,
                        InvitationDeactivated = invDeactivated,
                        InvitationCode = openCode,
                        DisplayStatus = isOngoing ? "Ongoing" : (primary.RawStatus == TenancyStatus.Terminated ? "Ended" : "Expired")
                    }
                };
            })
            .Where(x => x.TenancyCount > 0)
            .ToList();

        var invitations = allInvitations
            .Where(i => !i.IsUsed && !i.IsDeactivated)
            .ToList();

        return Ok(new ApiEnvelope<object>(true, new { Tenants = enrichedTenants, PendingInvitations = invitations }));
    }

    [HttpPut("tenants/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateTenant(
        Guid id,
        [FromBody] UpdateTenantRequest req,
        CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var updated = await _tenancyService.UpdateTenantAsync(
            access.OrganisationId,
            id,
            _currentUser.UserId!.Value,
            req,
            ct);

        return Ok(new ApiEnvelope<object>(true, updated, $"Tenant information updated for {updated.FullName}."));
    }

    [HttpGet("tenancies")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenancies([FromQuery] string? statusFilter = null, CancellationToken ct = default)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var now = DateTime.UtcNow;

        var rawData = await (
            from t in _db.Tenancies.AsNoTracking()
            join ten in _db.Tenants.AsNoTracking() on t.TenantId equals ten.Id
            join p in _db.Properties.AsNoTracking() on t.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on t.UnitId equals u.Id
            where t.OrganisationId == orgId
            orderby t.EndDateUtc descending
            select new
            {
                t.Id,
                t.PropertyId,
                PropertyName = p.Name,
                PropertyLocation = $"{p.Neighbourhood}, {p.State}",
                t.UnitId,
                u.UnitNumber,
                u.Bedrooms,
                t.TenantId,
                TenantName = ten.FullName,
                TenantEmail = ten.Email,
                TenantPhone = ten.PhoneNumber,
                TenantEmployerOrOccupation = ten.EmployerOrOccupation,
                TenantEmergencyContactName = ten.EmergencyContactName,
                TenantEmergencyContactPhone = ten.EmergencyContactPhone,
                ten.PortalConsentAccepted,
                t.StartDateUtc,
                t.EndDateUtc,
                t.RentAmount,
                RentFrequency = t.RentFrequency.ToString(),
                t.SecurityDepositAmount,
                t.ServiceChargeAmount,
                RawStatus = t.Status,
                t.CurrentTermVersion,
                t.TerminatedAtUtc,
                t.TerminationReason
            }).ToListAsync(ct);

        var tenancyIds = rawData.Select(x => x.Id).ToList();
        var agreements = await _db.Agreements.AsNoTracking()
            .Include(a => a.Versions)
            .Include(a => a.Acknowledgements)
            .Where(a => tenancyIds.Contains(a.TenancyId))
            .ToListAsync(ct);

        var storedFileIds = agreements
            .SelectMany(a => a.Versions)
            .Where(v => v.UploadedFileId.HasValue)
            .Select(v => v.UploadedFileId!.Value)
            .Distinct()
            .ToList();

        var fileNamesById = storedFileIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.StoredFiles.AsNoTracking()
                .Where(f => storedFileIds.Contains(f.Id))
                .ToDictionaryAsync(f => f.Id, f => f.OriginalFileName, ct);

        var balancesByTenancy = await _db.RentObligations.AsNoTracking()
            .Where(o => tenancyIds.Contains(o.TenancyId) && o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .GroupBy(o => o.TenancyId)
            .Select(g => new { TenancyId = g.Key, Balance = g.Sum(x => x.BalanceAmount) })
            .ToDictionaryAsync(x => x.TenancyId, x => x.Balance, ct);

        var invitationsByTenancy = await _db.TenantInvitations.AsNoTracking()
            .Where(i => i.OrganisationId == orgId && i.DraftTenancyId != null && tenancyIds.Contains(i.DraftTenancyId.Value))
            .OrderByDescending(i => i.CreatedAtUtc)
            .ToListAsync(ct);

        var otherDocCountsByTenancy = tenancyIds.Count == 0
            ? new Dictionary<Guid, int>()
            : await _db.TenancyDocuments.AsNoTracking()
                .Where(d => tenancyIds.Contains(d.TenancyId))
                .GroupBy(d => d.TenancyId)
                .Select(g => new { TenancyId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TenancyId, x => x.Count, ct);

        var data = rawData.Select(t =>
        {
            bool isOngoing = t.RawStatus != TenancyStatus.Expired &&
                             t.RawStatus != TenancyStatus.Terminated &&
                             t.EndDateUtc >= now;
            int daysDelta = (int)Math.Ceiling((t.EndDateUtc - now).TotalDays);
            string displayStatus = !isOngoing
                ? (t.RawStatus == TenancyStatus.Terminated ? "Ended" : "Expired")
                : (t.RawStatus == TenancyStatus.PendingInvitation
                    ? "Awaiting Tenant"
                    : (daysDelta <= 60 ? "Ongoing (Expiring Soon)" : "Ongoing"));

            var agr = agreements.FirstOrDefault(a => a.TenancyId == t.Id);
            var latestVer = agr?.Versions.OrderByDescending(v => v.VersionNumber).FirstOrDefault();
            string? uploadedFileName = latestVer?.UploadedFileId.HasValue == true
                ? fileNamesById.GetValueOrDefault(latestVer.UploadedFileId.Value)
                : null;
            var latestInv = invitationsByTenancy.FirstOrDefault(i => i.DraftTenancyId == t.Id);
            bool invActivated = latestInv is { IsUsed: true, IsDeactivated: false } ||
                                (latestInv is null && t.PortalConsentAccepted);
            bool invDeactivated = latestInv is { IsDeactivated: true };
            string? openCode = latestInv is { IsUsed: false, IsDeactivated: false }
                ? latestInv.InvitationCodePreview
                : null;
            string? agreementShareUrl = agr is not null
                ? $"/api/v1/agreements/{agr.Id}/shared?sig={TenancyDomainService.ComputeAgreementShareSignature(agr.Id, t.Id)}"
                : null;

            return new
            {
                t.Id,
                t.PropertyId,
                t.PropertyName,
                t.PropertyLocation,
                t.UnitId,
                t.UnitNumber,
                t.Bedrooms,
                t.TenantId,
                t.TenantName,
                t.TenantEmail,
                t.TenantPhone,
                t.TenantEmployerOrOccupation,
                t.TenantEmergencyContactName,
                t.TenantEmergencyContactPhone,
                PortalConsentAccepted = invActivated,
                InvitationDeactivated = invDeactivated,
                InvitationCode = openCode,
                t.StartDateUtc,
                t.EndDateUtc,
                t.RentAmount,
                t.RentFrequency,
                t.SecurityDepositAmount,
                t.ServiceChargeAmount,
                Status = isOngoing ? t.RawStatus.ToString() : (t.RawStatus == TenancyStatus.Terminated ? "Terminated" : "Expired"),
                DisplayStatus = displayStatus,
                IsOngoing = isOngoing,
                DaysRemaining = daysDelta,
                OutstandingBalance = balancesByTenancy.GetValueOrDefault(t.Id, 0m),
                t.CurrentTermVersion,
                HasAgreement = agr is not null,
                AgreementId = agr?.Id,
                AgreementFileName = uploadedFileName,
                AgreementShareUrl = agreementShareUrl,
                AgreementConfirmedByTenant = agr?.Acknowledgements.Any(ack => ack.SignerRole == "Tenant") ?? false,
                OtherDocumentsCount = otherDocCountsByTenancy.GetValueOrDefault(t.Id, 0)
            };
        }).ToList();

        if (string.Equals(statusFilter, "ongoing", StringComparison.OrdinalIgnoreCase))
            data = data.Where(d => d.IsOngoing).ToList();
        else if (string.Equals(statusFilter, "expired", StringComparison.OrdinalIgnoreCase))
            data = data.Where(d => !d.IsOngoing).ToList();

        return Ok(new ApiEnvelope<object>(true, data));
    }

    [HttpGet("tenancies/{id:guid}/overview")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenancyOverview(Guid id, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var now = DateTime.UtcNow;

        var tenancy = await _db.Tenancies.AsNoTracking()
            .Include(t => t.Terms)
            .Include(t => t.Renewals)
            .FirstOrDefaultAsync(t => t.Id == id && t.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenancy not found.");

        var tenant = await _db.Tenants.AsNoTracking()
            .FirstOrDefaultAsync(tn => tn.Id == tenancy.TenantId && tn.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenant record not found.");

        var prop = await _db.Properties.AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId && p.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Property record not found.");

        var unit = await _db.Units.AsNoTracking()
            .Include(u => u.Bills)
            .Include(u => u.OtherCharges)
            .FirstOrDefaultAsync(u => u.Id == tenancy.UnitId && u.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Apartment unit not found.");

        var invitation = await _db.TenantInvitations.AsNoTracking()
            .OrderByDescending(i => i.CreatedAtUtc)
            .FirstOrDefaultAsync(i => i.OrganisationId == orgId && i.DraftTenancyId == tenancy.Id, ct);

        var agreements = await _db.Agreements.AsNoTracking()
            .Include(a => a.Versions)
            .Include(a => a.Acknowledgements)
            .Where(a => a.TenancyId == tenancy.Id && a.OrganisationId == orgId)
            .OrderByDescending(a => a.UpdatedAtUtc)
            .ToListAsync(ct);

        var agrFileIds = agreements
            .SelectMany(a => a.Versions)
            .Where(v => v.UploadedFileId.HasValue)
            .Select(v => v.UploadedFileId!.Value)
            .Distinct()
            .ToList();

        var agrFilesMap = agrFileIds.Count == 0
            ? new Dictionary<Guid, Domain.Modules.Storage.StoredFile>()
            : await _db.StoredFiles.AsNoTracking()
                .Where(f => agrFileIds.Contains(f.Id))
                .ToDictionaryAsync(f => f.Id, ct);

        var mappedAgreements = agreements.Select(a =>
        {
            var latest = a.Versions.OrderByDescending(v => v.VersionNumber).FirstOrDefault();
            var latestFile = latest?.UploadedFileId.HasValue == true
                ? agrFilesMap.GetValueOrDefault(latest.UploadedFileId.Value)
                : null;

            return new
            {
                a.Id,
                a.TenancyId,
                a.Title,
                a.GoverningState,
                Status = a.Status.ToString(),
                a.CurrentVersion,
                a.EffectiveFromUtc,
                a.ExpiresAtUtc,
                HasUploadedFile = latestFile is not null,
                FileName = latestFile?.OriginalFileName,
                FileContentType = latestFile?.ContentType,
                FileSizeBytes = latestFile?.SizeBytes,
                Notes = latest?.ChangeSummary,
                ShareUrl = $"/api/v1/agreements/{a.Id}/shared?sig={TenancyDomainService.ComputeAgreementShareSignature(a.Id, tenancy.Id)}",
                Versions = a.Versions
                    .OrderByDescending(v => v.VersionNumber)
                    .Select(v =>
                    {
                        var vf = v.UploadedFileId.HasValue ? agrFilesMap.GetValueOrDefault(v.UploadedFileId.Value) : null;
                        return new
                        {
                            v.Id,
                            v.VersionNumber,
                            v.ChangeSummary,
                            HasUploadedFile = vf is not null,
                            FileName = vf?.OriginalFileName,
                            FileContentType = vf?.ContentType,
                            FileSizeBytes = vf?.SizeBytes,
                            v.CreatedAtUtc
                        };
                    }).ToList(),
                Acknowledgements = a.Acknowledgements
                    .OrderByDescending(ack => ack.AcknowledgedAtUtc)
                    .Select(ack => new
                    {
                        ack.Id,
                        ack.SignerRole,
                        ack.SignerFullName,
                        ack.VersionNumber,
                        ack.AcknowledgedAtUtc
                    }).ToList(),
                a.UpdatedAtUtc
            };
        }).ToList();

        var tenancyDocs = await _db.TenancyDocuments.AsNoTracking()
            .Where(d => d.TenancyId == tenancy.Id && d.OrganisationId == orgId)
            .OrderByDescending(d => d.CreatedAtUtc)
            .Select(d => new
            {
                d.Id,
                d.TenancyId,
                d.Title,
                d.DocumentCategory,
                d.OriginalFileName,
                d.ContentType,
                d.SizeBytes,
                d.Notes,
                d.IsSharedWithTenant,
                d.UploadedByUserId,
                d.CreatedAtUtc
            })
            .ToListAsync(ct);

        var receipts = await _db.Receipts.AsNoTracking()
            .Where(r => r.OrganisationId == orgId && r.TenantId == tenancy.TenantId && r.UnitId == tenancy.UnitId)
            .OrderByDescending(r => r.PaymentDateUtc)
            .Select(r => new
            {
                r.Id,
                r.ReceiptNumber,
                r.Amount,
                r.Currency,
                r.PaymentMethod,
                r.PaymentReference,
                r.PaymentDateUtc
            })
            .ToListAsync(ct);

        var maintenanceItems = await _db.MaintenanceRequests.AsNoTracking()
            .Where(m => m.OrganisationId == orgId && m.TenancyId == tenancy.Id)
            .OrderByDescending(m => m.CreatedAtUtc)
            .Take(10)
            .Select(m => new
            {
                m.Id,
                m.TicketNumber,
                m.Title,
                Category = m.Category.ToString(),
                Priority = m.Priority.ToString(),
                Status = m.Status.ToString(),
                m.AssignedContractorOrStaffName,
                m.CreatedAtUtc
            })
            .ToListAsync(ct);

        bool isOngoing = tenancy.Status != TenancyStatus.Expired &&
                         tenancy.Status != TenancyStatus.Terminated &&
                         tenancy.EndDateUtc >= now;
        int daysRemaining = (int)Math.Ceiling((tenancy.EndDateUtc - now).TotalDays);
        string displayStatus = !isOngoing
            ? (tenancy.Status == TenancyStatus.Terminated ? "Ended" : "Expired")
            : (tenancy.Status == TenancyStatus.PendingInvitation
                ? "Awaiting Tenant"
                : (daysRemaining <= 60 ? "Ongoing (Expiring Soon)" : "Ongoing"));

        return Ok(new ApiEnvelope<object>(true, new
        {
            Tenancy = new
            {
                tenancy.Id,
                Status = isOngoing ? tenancy.Status.ToString() : (tenancy.Status == TenancyStatus.Terminated ? "Terminated" : "Expired"),
                DisplayStatus = displayStatus,
                IsOngoing = isOngoing,
                DaysRemaining = daysRemaining,
                tenancy.StartDateUtc,
                tenancy.EndDateUtc,
                tenancy.RentAmount,
                RentFrequency = tenancy.RentFrequency.ToString(),
                tenancy.ServiceChargeAmount,
                tenancy.SecurityDepositAmount,
                tenancy.Currency,
                tenancy.PaymentTerms,
                tenancy.RenewalTerms,
                tenancy.SpecialConditions,
                tenancy.CurrentTermVersion,
                tenancy.TerminatedAtUtc,
                tenancy.TerminationReason,
                tenancy.CreatedAtUtc,
                tenancy.UpdatedAtUtc,
                Terms = tenancy.Terms
                    .OrderByDescending(tm => tm.VersionNumber)
                    .Select(tm => new
                    {
                        tm.Id,
                        tm.VersionNumber,
                        tm.StartDateUtc,
                        tm.EndDateUtc,
                        tm.RentAmount,
                        RentFrequency = tm.RentFrequency.ToString(),
                        tm.ServiceChargeAmount,
                        tm.SecurityDepositAmount,
                        tm.SpecialConditions,
                        tm.CreatedAtUtc
                    }).ToList(),
                Renewals = tenancy.Renewals
                    .OrderByDescending(rn => rn.NewVersion)
                    .Select(rn => new
                    {
                        rn.Id,
                        rn.PreviousVersion,
                        rn.NewVersion,
                        rn.PreviousEndDateUtc,
                        rn.NewStartDateUtc,
                        rn.NewEndDateUtc,
                        rn.PreviousRentAmount,
                        rn.NewRentAmount,
                        rn.Notes,
                        rn.CreatedAtUtc
                    }).ToList()
            },
            PropertyAndApartment = new
            {
                PropertyId = prop.Id,
                PropertyName = prop.Name,
                PropertyCode = prop.Code,
                PropertyType = prop.PropertyTypeLabel ?? prop.PropertyType.ToString(),
                PropertyCondition = prop.ConditionLabel ?? prop.Condition.ToString(),
                prop.StreetAddress,
                prop.Neighbourhood,
                prop.CityOrLga,
                prop.State,
                UnitId = unit.Id,
                unit.UnitNumber,
                UnitType = unit.UnitTypeLabel ?? unit.UnitType.ToString(),
                unit.Bedrooms,
                unit.Bathrooms,
                unit.Toilets,
                unit.FloorAreaSqm,
                Furnishing = unit.FurnishingLabel ?? unit.Furnishing.ToString(),
                UnitBills = (unit.Bills ?? Array.Empty<UnitBill>()).Where(b => b.IsActive).Select(b => new
                {
                    b.Id,
                    Name = b.BillName,
                    b.Category,
                    b.Amount,
                    Cycle = b.Cycle.ToString(),
                    b.IsMandatory
                }).ToList(),
                UnitOtherCharges = (unit.OtherCharges ?? Array.Empty<UnitOtherCharge>()).Select(c => new
                {
                    c.Id,
                    c.ChargeName,
                    c.Amount,
                    c.IsRefundable,
                    c.Notes
                }).ToList()
            },
            Tenant = new
            {
                tenant.Id,
                tenant.UserId,
                tenant.FullName,
                tenant.Email,
                tenant.PhoneNumber,
                tenant.EmergencyContactName,
                tenant.EmergencyContactPhone,
                tenant.EmployerOrOccupation,
                PortalConsentAccepted = invitation is { IsUsed: true, IsDeactivated: false } || (invitation is null && tenant.PortalConsentAccepted),
                PortalConsentAcceptedAtUtc = invitation is { IsUsed: true, IsDeactivated: false }
                    ? (invitation.AcceptedAtUtc ?? tenant.PortalConsentAcceptedAtUtc)
                    : (invitation is null ? tenant.PortalConsentAcceptedAtUtc : null),
                tenant.ContactVerified,
                tenant.IsEnabled,
                InvitationCode = invitation is { IsUsed: false, IsDeactivated: false } ? invitation.InvitationCodePreview : null,
                InvitationExpiresAtUtc = invitation is { IsUsed: false, IsDeactivated: false } ? invitation.ExpiresAtUtc : (DateTime?)null,
                InvitationUsed = invitation is { IsUsed: true, IsDeactivated: false },
                InvitationDeactivated = invitation is { IsDeactivated: true },
                InvitationDeactivatedAtUtc = invitation is { IsDeactivated: true } ? invitation.DeactivatedAtUtc : null
            },
            Agreements = mappedAgreements,
            PrimaryAgreement = mappedAgreements.FirstOrDefault(),
            Documents = tenancyDocs,
            Receipts = receipts,
            MaintenanceRequests = maintenanceItems
        }));
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
    [HttpPost("tenancies/{id:guid}/documents")]
    [RequestSizeLimit(52_428_800)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadTenancyDocument(
        Guid id,
        [FromForm] IFormFile file,
        [FromForm] string? title = null,
        [FromForm] string documentCategory = "OtherTenancyDocument",
        [FromForm] string? notes = null,
        [FromForm] bool isSharedWithTenant = true,
        CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            throw new InvalidOperationException("Please select a document file to upload.");

        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var uid = _currentUser.UserId!.Value;

        var tenancy = await _db.Tenancies.AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == id && t.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenancy not found.");
        var prop = await _db.Properties.AsNoTracking().FirstAsync(p => p.Id == tenancy.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstAsync(u => u.Id == tenancy.UnitId, ct);

        await using var stream = file.OpenReadStream();
        var stored = await _storage.UploadDirectAsync(
            uid,
            orgId,
            file.FileName,
            file.ContentType ?? "application/octet-stream",
            stream,
            isPublic: false,
            scope: "organisation",
            category: "tenancies/documents",
            ct);

        string resolvedTitle = string.IsNullOrWhiteSpace(title)
            ? Path.GetFileNameWithoutExtension(file.FileName)
            : title.Trim();
        string resolvedCategory = string.IsNullOrWhiteSpace(documentCategory)
            ? "OtherTenancyDocument"
            : documentCategory.Trim();

        var doc = new TenancyDocument
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            PropertyId = tenancy.PropertyId,
            UnitId = tenancy.UnitId,
            TenantId = tenancy.TenantId,
            StoredFileId = stored.Id,
            Title = resolvedTitle,
            DocumentCategory = resolvedCategory,
            OriginalFileName = stored.OriginalFileName,
            ContentType = stored.ContentType,
            SizeBytes = stored.SizeBytes,
            ObjectKey = stored.ObjectKey,
            Notes = string.IsNullOrWhiteSpace(notes) ? null : notes.Trim(),
            IsSharedWithTenant = isSharedWithTenant,
            UploadedByUserId = uid
        };

        _db.TenancyDocuments.Add(doc);
        _audit.EnqueueAudit(
            "TenancyDocument.Uploaded",
            nameof(TenancyDocument),
            doc.Id.ToString(),
            orgId,
            uid,
            new { summary = $"Uploaded tenancy document '{doc.Title}' ({stored.OriginalFileName}) for {prop.Name} ({unit.UnitNumber})" });

        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            doc.Id,
            doc.TenancyId,
            doc.Title,
            doc.DocumentCategory,
            doc.OriginalFileName,
            doc.ContentType,
            doc.SizeBytes,
            doc.Notes,
            doc.IsSharedWithTenant,
            doc.UploadedByUserId,
            doc.CreatedAtUtc
        }, $"Uploaded document '{doc.Title}' to tenancy."));
    }

    [HttpGet("tenancies/{tenancyId:guid}/documents/{docId:guid}/file-url")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenancyDocumentUrl(Guid tenancyId, Guid docId, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var doc = await _db.TenancyDocuments.AsNoTracking()
            .FirstOrDefaultAsync(d => d.Id == docId && d.TenancyId == tenancyId, ct)
            ?? throw new KeyNotFoundException("Tenancy document not found.");

        bool isOrgStaff = await _db.UserOrganisationMemberships.AnyAsync(
            m => m.OrganisationId == doc.OrganisationId && m.UserId == uid && m.IsActive, ct);
        bool isAllowedTenant = doc.IsSharedWithTenant &&
                               await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, tenancyId, uid, ct);

        if (!isOrgStaff && !isAllowedTenant && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Tenancy documents are locked until an active tenancy is activated on your account.");

        var sf = await _db.StoredFiles.AsNoTracking().FirstOrDefaultAsync(f => f.Id == doc.StoredFileId, ct);
        if (sf is not null)
        {
            string signedUrl = await _storage.GenerateAuthorisedReadUrlAsync(sf, uid, ct);
            bool isCloudSigned = !string.IsNullOrWhiteSpace(signedUrl) &&
                                 (signedUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                                  signedUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase));
            if (isCloudSigned)
            {
                return Ok(new ApiEnvelope<object>(true, new
                {
                    IsDirectUrl = true,
                    FileName = doc.OriginalFileName,
                    doc.ContentType,
                    Url = signedUrl
                }));
            }
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            IsDirectUrl = false,
            FileName = doc.OriginalFileName,
            doc.ContentType,
            Url = $"/api/v1/tenancies/{tenancyId}/documents/{docId}/download"
        }));
    }

    [HttpGet("tenancies/{tenancyId:guid}/documents/{docId:guid}/download")]
    public async Task<IActionResult> DownloadTenancyDocument(Guid tenancyId, Guid docId, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var doc = await _db.TenancyDocuments.AsNoTracking()
            .FirstOrDefaultAsync(d => d.Id == docId && d.TenancyId == tenancyId, ct)
            ?? throw new KeyNotFoundException("Tenancy document not found.");

        bool isOrgStaff = await _db.UserOrganisationMemberships.AnyAsync(
            m => m.OrganisationId == doc.OrganisationId && m.UserId == uid && m.IsActive, ct);
        bool isAllowedTenant = doc.IsSharedWithTenant &&
                               await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, tenancyId, uid, ct);

        if (!isOrgStaff && !isAllowedTenant && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Tenancy documents are locked until an active tenancy is activated on your account.");

        var sf = await _db.StoredFiles.AsNoTracking().FirstOrDefaultAsync(f => f.Id == doc.StoredFileId, ct);
        if (sf is not null)
        {
            string signedUrl = await _storage.GenerateAuthorisedReadUrlAsync(sf, uid, ct);
            if (!string.IsNullOrWhiteSpace(signedUrl) &&
                (signedUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                 signedUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase)))
            {
                return Redirect(signedUrl);
            }
        }

        string summaryBody = $"Tenancy Document: {doc.Title}\nOriginal File: {doc.OriginalFileName} ({doc.ContentType}, {doc.SizeBytes:N0} bytes)\nCategory: {doc.DocumentCategory}\nUploaded At (UTC): {doc.CreatedAtUtc:O}\nNotes: {doc.Notes ?? "None"}\n";
        return File(Encoding.UTF8.GetBytes(summaryBody), "text/plain; charset=utf-8", $"{Path.GetFileNameWithoutExtension(doc.OriginalFileName)}-Summary.txt");
    }

    [HttpPatch("tenancies/{tenancyId:guid}/documents/{docId:guid}/share")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleTenancyDocumentShare(
        Guid tenancyId,
        Guid docId,
        [FromBody] ToggleTenancyDocumentShareRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var uid = _currentUser.UserId!.Value;
        var doc = await _db.TenancyDocuments
            .FirstOrDefaultAsync(d => d.Id == docId && d.TenancyId == tenancyId && d.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenancy document not found.");

        doc.IsSharedWithTenant = req.IsSharedWithTenant;
        _audit.EnqueueAudit(
            req.IsSharedWithTenant ? "TenancyDocument.SharedWithTenant" : "TenancyDocument.UnsharedWithTenant",
            nameof(TenancyDocument),
            doc.Id.ToString(),
            orgId,
            uid,
            new { summary = $"{(req.IsSharedWithTenant ? "Shared" : "Unshared")} document '{doc.Title}' with tenant" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            doc.Id,
            doc.TenancyId,
            doc.Title,
            doc.IsSharedWithTenant
        }, req.IsSharedWithTenant ? "Document is now visible to the tenant." : "Document hidden from tenant portal."));
    }

    [HttpDelete("tenancies/{tenancyId:guid}/documents/{docId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> DeleteTenancyDocument(Guid tenancyId, Guid docId, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var uid = _currentUser.UserId!.Value;

        var doc = await _db.TenancyDocuments
            .FirstOrDefaultAsync(d => d.Id == docId && d.TenancyId == tenancyId && d.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenancy document not found.");
        access.EnsurePropertyAccess(doc.PropertyId);

        string removedTitle = doc.Title;
        var storedFile = await _db.StoredFiles
            .FirstOrDefaultAsync(f => f.Id == doc.StoredFileId && f.OrganisationId == orgId, ct);
        if (storedFile is not null)
        {
            storedFile.Status = "Deleted";
            if (!string.IsNullOrWhiteSpace(storedFile.ObjectKey))
            {
                await _storage.DeleteObjectsAsync(new[] { storedFile.ObjectKey }, null, ct);
            }
        }

        _db.TenancyDocuments.Remove(doc);
        _audit.EnqueueAudit(
            "TenancyDocument.Removed",
            nameof(TenancyDocument),
            docId.ToString(),
            orgId,
            uid,
            new { summary = $"Removed tenancy document '{removedTitle}' ({doc.OriginalFileName})" });

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { Id = docId, TenancyId = tenancyId, Title = removedTitle },
            $"Removed document '{removedTitle}' from tenancy."));
    }

    [HttpPost("tenancies/rent-out")]
    public async Task<ActionResult<ApiEnvelope<object>>> RentOutApartment([FromBody] RentOutApartmentRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, req.PropertyId, ct);
        var orgId = access.OrganisationId;
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.RentOutTenancy, ct);
        var targetUnit = await _db.Units.AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == req.UnitId && u.OrganisationId == orgId && !u.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Selected apartment was not found.");
        if (!targetUnit.IsEnabled)
            throw new InvalidOperationException("This apartment is currently disabled. Enable the apartment before renting it out.");

        var outcome = await _tenancyService.RentOutApartmentAsync(orgId, _currentUser.UserId!.Value, req, ct);
        return Ok(new ApiEnvelope<object>(true, new
        {
            Tenant = outcome.Tenant,
            Tenancy = outcome.Tenancy,
            InvitationCode = outcome.InvitationCode,
            AgreementId = outcome.Agreement.Id,
            AgreementUrl = outcome.AgreementShareUrl,
            EmailDispatched = outcome.EmailDispatched
        }, $"Tenancy created for {outcome.Tenant.FullName}. Invitation code ({outcome.InvitationCode}) and agreement link sent to {outcome.Tenant.Email}."));
    }

    [HttpPost("tenancies/rent-out-with-agreement")]
    [RequestSizeLimit(52_428_800)]
    public async Task<ActionResult<ApiEnvelope<object>>> RentOutApartmentWithAgreement(
        [FromForm] Guid propertyId,
        [FromForm] Guid unitId,
        [FromForm] string tenantFullName,
        [FromForm] string tenantEmail,
        [FromForm] string tenantPhone,
        [FromForm] DateTime startDateUtc,
        [FromForm] DateTime endDateUtc,
        [FromForm] decimal rentAmount,
        [FromForm] RentFrequency rentFrequency = RentFrequency.Annual,
        [FromForm] decimal securityDepositAmount = 0m,
        [FromForm] decimal serviceChargeAmount = 0m,
        [FromForm] bool confirmChargesPaid = false,
        [FromForm] string? specialConditions = null,
        [FromForm] IFormFile? agreementFile = null,
        CancellationToken ct = default)
    {
        if (!confirmChargesPaid)
        {
            throw new InvalidOperationException(
                "Please ensure and confirm that rent, service charge, and all other applicable charges have been paid off-platform before creating this tenancy.");
        }

        if (agreementFile is null || agreementFile.Length == 0)
        {
            throw new InvalidOperationException(
                "Please upload the Tenancy Agreement document (PDF, Word, or image) before creating the tenancy.");
        }

        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, propertyId, ct);
        var orgId = access.OrganisationId;
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.RentOutTenancy, ct);
        var uid = _currentUser.UserId!.Value;

        var targetUnit = await _db.Units.AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == unitId && u.OrganisationId == orgId && !u.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Selected apartment was not found.");
        if (!targetUnit.IsEnabled)
            throw new InvalidOperationException("This apartment is currently disabled. Enable the apartment before renting it out.");

        var prop = await _db.Properties.AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == propertyId && p.OrganisationId == orgId && !p.IsDeleted, ct)
            ?? throw new KeyNotFoundException("Selected property was not found.");

        await using var stream = agreementFile.OpenReadStream();
        var stored = await _storage.UploadDirectAsync(
            uid,
            orgId,
            agreementFile.FileName,
            agreementFile.ContentType ?? "application/pdf",
            stream,
            isPublic: false,
            scope: "organisation",
            category: "agreements/generated",
            ct);

        var rentReq = new RentOutApartmentRequest(
            PropertyId: propertyId,
            UnitId: unitId,
            TenantFullName: tenantFullName,
            TenantEmail: tenantEmail,
            TenantPhone: tenantPhone,
            StartDateUtc: startDateUtc,
            EndDateUtc: endDateUtc,
            RentAmount: rentAmount,
            RentFrequency: rentFrequency,
            SecurityDepositAmount: securityDepositAmount,
            ServiceChargeAmount: serviceChargeAmount,
            SpecialConditions: specialConditions,
            CreateInitialRentObligation: false,
            ConfirmRentAndChargesPaidOffPlatform: true,
            UploadedAgreementFileId: stored.Id,
            AgreementTitle: $"Tenancy Agreement — {prop.Name} ({targetUnit.UnitNumber})");

        var outcome = await _tenancyService.RentOutApartmentAsync(orgId, uid, rentReq, ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Tenant = outcome.Tenant,
            Tenancy = outcome.Tenancy,
            InvitationCode = outcome.InvitationCode,
            AgreementId = outcome.Agreement.Id,
            AgreementFileName = stored.OriginalFileName,
            AgreementUrl = outcome.AgreementShareUrl,
            EmailDispatched = outcome.EmailDispatched
        }, $"Tenancy created for {outcome.Tenant.FullName}. Invitation code ({outcome.InvitationCode}) and link to '{stored.OriginalFileName}' have been emailed to {outcome.Tenant.Email}."));
    }

    [HttpPost("tenancies/{id:guid}/end")]
    public async Task<ActionResult<ApiEnvelope<object>>> EndTenancy(Guid id, [FromBody] EndTenancyRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var tenancyProp = await _db.Tenancies.AsNoTracking()
            .Where(t => t.Id == id && t.OrganisationId == orgId)
            .Select(t => (Guid?)t.PropertyId)
            .FirstOrDefaultAsync(ct);
        if (tenancyProp.HasValue)
            access.EnsurePropertyAccess(tenancyProp.Value);

        var ended = await _tenancyService.EndTenancyAsync(orgId, id, _currentUser.UserId!.Value, req, ct);
        return Ok(new ApiEnvelope<object>(true, ended, "Tenancy closed and apartment marked available."));
    }

    [HttpPost("tenant-invitations")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateTenantInvitation([FromBody] CreateTenantInvitationRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, req.PropertyId, ct);
        var orgId = access.OrganisationId;
        var (tenant, tenancy, inv, rawToken) = await _tenancyService.InviteTenantAndCreatePendingTenancyAsync(
            orgId, _currentUser.UserId!.Value, req, ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Tenant = tenant,
            Tenancy = tenancy,
            InvitationId = inv.Id,
            OneTimeToken = rawToken,
            ExpiresAtUtc = inv.ExpiresAtUtc
        }, "One-time expiring tenant invitation generated. Tenancy portal activates only after explicit tenant consent."));
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("auth-strict")]
    [HttpPost("tenant-invitations/preview")]
    public async Task<ActionResult<ApiEnvelope<object>>> PreviewTenantInvitation(
        [FromBody] PreviewTenantInvitationRequest req,
        CancellationToken ct)
    {
        var preview = await _tenancyService.PreviewInvitationAsync(req.InvitationToken, ct);
        return Ok(new ApiEnvelope<object>(true, preview, "Invitation code verified. Review your tenancy details and confirm consent to activate."));
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("auth-strict")]
    [HttpPost("tenant-invitations/accept")]
    public async Task<ActionResult<ApiEnvelope<object>>> AcceptTenantInvitation([FromBody] AcceptTenantInvitationRequest req, CancellationToken ct)
    {
        var tenancy = await _tenancyService.AcceptInvitationExplicitConsentAsync(
            _currentUser.UserId!.Value,
            req.InvitationToken,
            ct,
            _currentUser.Email);
        return Ok(new ApiEnvelope<object>(true, tenancy, "Invitation accepted, tenant email synced to your login account, and tenancy portal unlocked."));
    }

    [HttpPost("tenancies/{id:guid}/invitation/deactivate")]
    public async Task<ActionResult<ApiEnvelope<object>>> DeactivateTenancyInvitation(
        Guid id,
        [FromBody] DeactivateTenancyInvitationRequest? req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var count = await _tenancyService.DeactivateTenancyInvitationAsync(
            orgId,
            id,
            _currentUser.UserId!.Value,
            req?.Reason,
            ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            TenancyId = id,
            DeactivatedInvitations = count
        }, "Tenancy invitation code deactivated. Regenerate a new code whenever you are ready to re-invite the tenant."));
    }

    [HttpPost("tenancies/{id:guid}/invitation/regenerate")]
    public async Task<ActionResult<ApiEnvelope<object>>> RegenerateTenancyInvitation(
        Guid id,
        [FromBody] RegenerateTenancyInvitationRequest? req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var result = await _tenancyService.RegenerateTenancyInvitationAsync(
            orgId,
            id,
            _currentUser.UserId!.Value,
            req?.Reason,
            ct);

        return Ok(new ApiEnvelope<object>(true, result,
            $"Previous invitation code deactivated and new code ({result.InvitationCode}) generated and emailed to {result.TenantEmail}."));
    }

    [HttpPost("tenancies/{id:guid}/invitation/resend")]
    public async Task<ActionResult<ApiEnvelope<object>>> ResendTenancyInvitation(
        Guid id,
        [FromBody] ResendTenancyInvitationRequest? req,
        CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var result = await _tenancyService.ResendTenancyInvitationAsync(
            access.OrganisationId,
            id,
            _currentUser.UserId!.Value,
            req?.Reason,
            ct);

        return Ok(new ApiEnvelope<object>(true, result,
            $"Invitation code ({result.InvitationCode}) resent to {result.TenantEmail}."));
    }

    [HttpPost("tenancies/{id:guid}/renew")]
    public async Task<ActionResult<ApiEnvelope<object>>> RenewTenancy(Guid id, [FromBody] RenewTenancyRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var tenancyProp = await _db.Tenancies.AsNoTracking()
            .Where(t => t.Id == id && t.OrganisationId == orgId)
            .Select(t => (Guid?)t.PropertyId)
            .FirstOrDefaultAsync(ct);
        if (tenancyProp.HasValue)
            access.EnsurePropertyAccess(tenancyProp.Value);

        var renewed = await _tenancyService.RenewTenancyAsync(orgId, id, _currentUser.UserId!.Value, req, ct);
        return Ok(new ApiEnvelope<object>(true, renewed, $"Tenancy renewed to Term v{renewed.CurrentTermVersion}. Historical terms preserved."));
    }

    [HttpGet("tenant-portal/summary")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetTenantPortalSummary(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var uid = _currentUser.UserId!.Value;
        var tenantRecords = await _db.Tenants.AsNoTracking()
            .Where(t => t.UserId == uid && t.PortalConsentAccepted && t.IsEnabled)
            .ToListAsync(ct);

        var tenantIds = tenantRecords.Select(t => t.Id).ToList();

        var rawTenancies = await (
            from t in _db.Tenancies.AsNoTracking()
            join p in _db.Properties.AsNoTracking() on t.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on t.UnitId equals u.Id
            join o in _db.Organisations.AsNoTracking() on t.OrganisationId equals o.Id
            where tenantIds.Contains(t.TenantId)
            orderby t.CreatedAtUtc descending
            select new
            {
                t.Id,
                t.OrganisationId,
                t.PropertyId,
                t.UnitId,
                t.TenantId,
                LandlordOwnerUserId = o.OwnerUserId,
                LandlordName = o.Name,
                LandlordEmail = o.ContactEmail,
                LandlordPhone = o.ContactPhone,
                PropertyName = p.Name,
                PropertyType = p.PropertyType.ToString(),
                PropertyCondition = p.Condition.ToString(),
                StreetAddress = p.StreetAddress,
                Neighbourhood = p.Neighbourhood,
                CityOrLga = p.CityOrLga,
                State = p.State,
                PropertyAddress = $"{p.StreetAddress}, {p.Neighbourhood}, {p.CityOrLga}, {p.State}",
                p.YearBuilt,
                p.ParkingSpaces,
                p.HasBoreholeWater,
                p.Has24HrSecurity,
                p.HasStandbyGenerator,
                u.UnitNumber,
                u.Bedrooms,
                u.Bathrooms,
                u.Toilets,
                u.FloorAreaSqm,
                Furnishing = u.Furnishing.ToString(),
                t.StartDateUtc,
                t.EndDateUtc,
                t.RentAmount,
                RentFrequency = t.RentFrequency.ToString(),
                t.ServiceChargeAmount,
                t.SecurityDepositAmount,
                RawStatus = t.Status,
                Status = t.Status.ToString(),
                t.CurrentTermVersion
            }).ToListAsync(ct);

        var candidateTenancyIds = rawTenancies.Select(t => t.Id).ToList();
        var latestInvitesForSummary = candidateTenancyIds.Count == 0
            ? new List<TenantInvitation>()
            : await _db.TenantInvitations.AsNoTracking()
                .Where(i => i.DraftTenancyId != null && candidateTenancyIds.Contains(i.DraftTenancyId.Value))
                .OrderByDescending(i => i.CreatedAtUtc)
                .ToListAsync(ct);

        // Only active, ongoing, consented tenancies whose invitation code has NOT been deactivated unlock tenancy features
        var tenancies = rawTenancies.Where(t =>
        {
            if ((t.RawStatus != TenancyStatus.Active && t.RawStatus != TenancyStatus.ExpiringSoon) ||
                t.EndDateUtc < now)
            {
                return false;
            }
            var latest = latestInvitesForSummary.FirstOrDefault(i => i.DraftTenancyId == t.Id);
            if (latest is null) return true;
            return latest.IsUsed && !latest.IsDeactivated && (latest.AcceptedByUserId == null || latest.AcceptedByUserId == uid);
        }).ToList();

        bool hasActiveTenancy = tenancies.Count > 0;
        var activeTenantIds = tenancies.Select(t => t.TenantId).Distinct().ToList();
        var orgIds = tenancies.Select(t => t.OrganisationId).Distinct().ToList();

        var unitIds = tenancies.Select(t => t.UnitId).Distinct().ToList();
        var unitBills = !hasActiveTenancy || unitIds.Count == 0
            ? new List<object>()
            : (await _db.UnitBills.AsNoTracking()
                .Where(b => unitIds.Contains(b.UnitId) && b.IsActive)
                .OrderBy(b => b.BillName)
                .Select(b => (object)new
                {
                    b.Id,
                    b.UnitId,
                    Name = b.BillName,
                    b.Category,
                    b.Amount,
                    BillingCycle = b.Cycle.ToString(),
                    b.IsMandatory
                }).ToListAsync(ct));

        var tenancyIds = tenancies.Select(t => t.Id).ToList();
        var obligations = !hasActiveTenancy || tenancyIds.Count == 0
            ? new List<RentObligation>()
            : await _db.RentObligations.AsNoTracking()
                .Where(o => tenancyIds.Contains(o.TenancyId))
                .OrderByDescending(o => o.DueDateUtc)
                .ToListAsync(ct);

        var payments = !hasActiveTenancy || tenancyIds.Count == 0
            ? new List<object>()
            : (await _db.Payments.AsNoTracking()
                .Where(pay => pay.TenancyId.HasValue && tenancyIds.Contains(pay.TenancyId.Value))
                .OrderByDescending(pay => pay.PaidAtUtc)
                .Select(pay => (object)new
                {
                    pay.Id,
                    pay.TenancyId,
                    pay.PaymentReference,
                    Purpose = pay.Purpose.ToString(),
                    SourceType = pay.SourceType.ToString(),
                    Status = pay.Status.ToString(),
                    pay.Amount,
                    pay.Currency,
                    pay.PaymentMethod,
                    GatewayProvider = pay.Provider,
                    pay.IsReversed,
                    pay.PaidAtUtc
                })
                .ToListAsync(ct));

        var deposits = !hasActiveTenancy || tenancyIds.Count == 0
            ? new List<object>()
            : (await _db.Deposits.AsNoTracking()
                .Where(d => tenancyIds.Contains(d.TenancyId))
                .OrderByDescending(d => d.CreatedAtUtc)
                .Select(d => (object)new
                {
                    d.Id,
                    d.TenancyId,
                    d.AmountHeld,
                    d.AmountRefunded,
                    DeductionAmount = d.DeductionsAmount,
                    DeductionReason = d.DeductionNotes,
                    d.Status
                }).ToListAsync(ct));

        var receipts = !hasActiveTenancy || activeTenantIds.Count == 0
            ? new List<Receipt>()
            : await _db.Receipts.AsNoTracking()
                .Where(r => activeTenantIds.Contains(r.TenantId))
                .OrderByDescending(r => r.PaymentDateUtc)
                .ToListAsync(ct);

        var rawAgreements = !hasActiveTenancy || tenancyIds.Count == 0
            ? new List<Agreement>()
            : await _db.Agreements.AsNoTracking()
                .Include(a => a.Versions)
                .Include(a => a.Acknowledgements)
                .Where(a => tenancyIds.Contains(a.TenancyId))
                .OrderByDescending(a => a.UpdatedAtUtc)
                .ToListAsync(ct);

        var tenantAgrFileIds = rawAgreements
            .SelectMany(a => a.Versions)
            .Where(v => v.UploadedFileId.HasValue)
            .Select(v => v.UploadedFileId!.Value)
            .Distinct()
            .ToList();
        var tenantAgrFiles = tenantAgrFileIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.StoredFiles.AsNoTracking()
                .Where(f => tenantAgrFileIds.Contains(f.Id))
                .ToDictionaryAsync(f => f.Id, f => f.OriginalFileName, ct);

        var agreements = rawAgreements.Select(a =>
        {
            var latest = a.Versions.OrderByDescending(v => v.VersionNumber).FirstOrDefault();
            var tncInfo = tenancies.FirstOrDefault(t => t.Id == a.TenancyId);
            return new
            {
                a.Id,
                a.TenancyId,
                a.Title,
                PropertyName = tncInfo?.PropertyName ?? "",
                UnitNumber = tncInfo?.UnitNumber ?? "",
                Status = a.Status.ToString(),
                a.CurrentVersion,
                HasUploadedFile = latest?.UploadedFileId.HasValue == true,
                FileName = latest?.UploadedFileId.HasValue == true
                    ? tenantAgrFiles.GetValueOrDefault(latest.UploadedFileId.Value)
                    : null,
                IsConfirmedByMe = a.Acknowledgements.Any(ack => ack.UserId == uid),
                a.UpdatedAtUtc
            };
        }).ToList();

        var rawMaint = !hasActiveTenancy || tenancyIds.Count == 0
            ? new List<Domain.Modules.Maintenance.MaintenanceRequest>()
            : await _db.MaintenanceRequests.AsNoTracking()
                .Where(m => tenancyIds.Contains(m.TenancyId))
                .OrderByDescending(m => m.CreatedAtUtc)
                .ToListAsync(ct);

        var mntIds = rawMaint.Select(m => m.Id).ToList();
        var mntAttsLookup = (mntIds.Count == 0
            ? new List<Domain.Modules.Maintenance.MaintenanceAttachment>()
            : await _db.MaintenanceAttachments.AsNoTracking()
                .Where(att => mntIds.Contains(att.MaintenanceRequestId))
                .ToListAsync(ct))
            .ToLookup(x => x.MaintenanceRequestId);
        var mntUpdatesLookup = (mntIds.Count == 0
            ? new List<Domain.Modules.Maintenance.MaintenanceUpdate>()
            : await _db.MaintenanceUpdates.AsNoTracking()
                .Where(up => mntIds.Contains(up.MaintenanceRequestId))
                .OrderBy(up => up.CreatedAtUtc)
                .ToListAsync(ct))
            .ToLookup(x => x.MaintenanceRequestId);

        var maintenance = new List<object>(rawMaint.Count);
        foreach (var m in rawMaint)
        {
            var tncInfo = tenancies.FirstOrDefault(t => t.Id == m.TenancyId);
            var photos = new List<object>();
            foreach (var att in mntAttsLookup[m.Id])
            {
                string signed = await _storage.SignObjectReadUrlAsync(att.FileUrl, 120, ct);
                photos.Add(new { att.Id, Url = signed, att.Caption });
            }
            // Tenant portal: repair costs are landlord-only, so cost adjustments are hidden and amounts redacted.
            var updates = mntUpdatesLookup[m.Id]
                .Where(u => !MaintenanceCostPrivacy.IsCostOnlyUpdate(u.Note))
                .Select(u => (object)new
                {
                    u.Id,
                    FromStatus = u.FromStatus.ToString(),
                    ToStatus = u.ToStatus.ToString(),
                    Note = MaintenanceCostPrivacy.RedactNoteForTenant(u.Note),
                    u.CreatedAtUtc
                })
                .ToList();
            string initiatedBy = (m.SubmittedByUserId != Guid.Empty && m.SubmittedByUserId != uid)
                ? "Landlord"
                : "Tenant";
            maintenance.Add(new
            {
                m.Id,
                m.TicketNumber,
                m.TenancyId,
                PropertyName = tncInfo?.PropertyName ?? "",
                UnitNumber = tncInfo?.UnitNumber ?? "",
                InitiatedBy = initiatedBy,
                Category = m.Category.ToString(),
                Priority = m.Priority.ToString(),
                Status = m.Status.ToString(),
                m.Title,
                m.Description,
                ResolutionNotes = MaintenanceCostPrivacy.RedactNoteForTenant(m.ResolutionNotes),
                m.ResolvedAtUtc,
                m.AssignedContractorOrStaffName,
                m.AssignedContractorPhone,
                m.IsSafetyCriticalEscalated,
                Photos = photos,
                Updates = updates,
                m.CreatedAtUtc
            });
        }

        var activePropertyIdsSet = tenancies.Select(t => t.PropertyId).ToHashSet();
        var activeUnitIdsSet = tenancies.Select(t => t.UnitId).ToHashSet();
        var activeTenantIdsSet = tenancies.Select(t => t.TenantId).ToHashSet();

        var rawAnnouncements = !hasActiveTenancy || orgIds.Count == 0
            ? new List<Domain.Modules.Communications.Announcement>()
            : await _db.Announcements.AsNoTracking()
                .Where(a => orgIds.Contains(a.OrganisationId) && (a.ExpiresAtUtc == null || a.ExpiresAtUtc > DateTime.UtcNow))
                .OrderByDescending(a => a.PublishAtUtc)
                .Take(100)
                .ToListAsync(ct);

        var announcements = rawAnnouncements
            .Where(a => IsAnnouncementVisibleToTenant(a, activePropertyIdsSet, activeUnitIdsSet, activeTenantIdsSet, uid))
            .ToList();

        string? currentEmail = (await _db.Users.AsNoTracking()
            .Where(u => u.Id == uid)
            .Select(u => u.Email)
            .FirstOrDefaultAsync(ct))?.ToLowerInvariant();

        var pendingInvites = string.IsNullOrWhiteSpace(currentEmail)
            ? new List<object>()
            : (await (
                from inv in _db.TenantInvitations.AsNoTracking()
                join p in _db.Properties.AsNoTracking() on inv.PropertyId equals p.Id
                join u in _db.Units.AsNoTracking() on inv.UnitId equals u.Id
                join o in _db.Organisations.AsNoTracking() on inv.OrganisationId equals o.Id
                where !inv.IsUsed && !inv.IsDeactivated && inv.ExpiresAtUtc > DateTime.UtcNow && inv.Email.ToLower() == currentEmail
                orderby inv.CreatedAtUtc descending
                select (object)new
                {
                    inv.Id,
                    PropertyName = p.Name,
                    u.UnitNumber,
                    LandlordName = o.Name,
                    inv.ExpiresAtUtc
                }).ToListAsync(ct));

        var sharedTenancyDocs = tenancyIds.Count == 0
            ? new List<object>()
            : (await _db.TenancyDocuments.AsNoTracking()
                .Where(d => tenancyIds.Contains(d.TenancyId) && d.IsSharedWithTenant)
                .OrderByDescending(d => d.CreatedAtUtc)
                .Select(d => (object)new
                {
                    d.Id,
                    d.TenancyId,
                    d.Title,
                    d.DocumentCategory,
                    d.OriginalFileName,
                    d.ContentType,
                    d.SizeBytes,
                    d.Notes,
                    d.CreatedAtUtc
                }).ToListAsync(ct));

        return Ok(new ApiEnvelope<object>(true, new
        {
            HasActiveTenancy = hasActiveTenancy,
            Tenancies = tenancies,
            UnitBills = unitBills,
            PendingInvitations = pendingInvites,
            Obligations = obligations,
            Payments = payments,
            Deposits = deposits,
            Receipts = receipts,
            Agreements = agreements,
            TenancyDocuments = sharedTenancyDocs,
            MaintenanceRequests = maintenance,
            Announcements = announcements
        }));
    }

    [HttpGet("agreements")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAgreements(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var list = await _db.Agreements.AsNoTracking()
            .Include(a => a.Versions)
            .Include(a => a.Acknowledgements)
            .Where(a => a.OrganisationId == orgId)
            .OrderByDescending(a => a.UpdatedAtUtc)
            .ToListAsync(ct);

        var tenancies = await (
            from t in _db.Tenancies.AsNoTracking()
            join ten in _db.Tenants.AsNoTracking() on t.TenantId equals ten.Id
            join p in _db.Properties.AsNoTracking() on t.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on t.UnitId equals u.Id
            where t.OrganisationId == orgId
            select new
            {
                t.Id,
                PropertyName = p.Name,
                u.UnitNumber,
                TenantName = ten.FullName,
                TenantEmail = ten.Email,
                t.StartDateUtc,
                t.EndDateUtc
            }).ToDictionaryAsync(x => x.Id, ct);

        var fileIds = list
            .SelectMany(a => a.Versions)
            .Where(v => v.UploadedFileId.HasValue)
            .Select(v => v.UploadedFileId!.Value)
            .Distinct()
            .ToList();
        var filesMap = fileIds.Count == 0
            ? new Dictionary<Guid, Domain.Modules.Storage.StoredFile>()
            : await _db.StoredFiles.AsNoTracking()
                .Where(f => fileIds.Contains(f.Id))
                .ToDictionaryAsync(f => f.Id, ct);

        var enriched = list.Select(a =>
        {
            var latest = a.Versions.OrderByDescending(v => v.VersionNumber).FirstOrDefault();
            var sf = latest?.UploadedFileId.HasValue == true ? filesMap.GetValueOrDefault(latest.UploadedFileId.Value) : null;
            var tnc = tenancies.GetValueOrDefault(a.TenancyId);
            return new
            {
                a.Id,
                a.TenancyId,
                a.Title,
                a.GoverningState,
                Status = a.Status.ToString(),
                a.CurrentVersion,
                PropertyName = tnc?.PropertyName ?? "",
                UnitNumber = tnc?.UnitNumber ?? "",
                TenantName = tnc?.TenantName ?? "",
                TenantEmail = tnc?.TenantEmail ?? "",
                StartDateUtc = tnc?.StartDateUtc ?? a.EffectiveFromUtc,
                EndDateUtc = tnc?.EndDateUtc ?? a.ExpiresAtUtc,
                HasUploadedFile = sf is not null,
                FileName = sf?.OriginalFileName,
                FileContentType = sf?.ContentType,
                FileSizeBytes = sf?.SizeBytes,
                Notes = latest?.ChangeSummary,
                Acknowledgements = a.Acknowledgements.Select(ack => new
                {
                    ack.Id,
                    ack.SignerRole,
                    ack.SignerFullName,
                    ack.VersionNumber,
                    ack.AcknowledgedAtUtc
                }),
                a.UpdatedAtUtc
            };
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, enriched));
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
    [HttpPost("agreements/upload")]
    [RequestSizeLimit(52_428_800)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadTenancyAgreement(
        [FromForm] Guid tenancyId,
        [FromForm] IFormFile file,
        [FromForm] string? title = null,
        [FromForm] string? notes = null,
        CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            throw new InvalidOperationException("Please select an agreement document (PDF, Word, or image) to upload.");

        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.TenancyAgreements, ct);
        var uid = _currentUser.UserId!.Value;

        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == tenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        access.EnsurePropertyAccess(tenancy.PropertyId);
        var prop = await _db.Properties.AsNoTracking().FirstAsync(p => p.Id == tenancy.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstAsync(u => u.Id == tenancy.UnitId, ct);

        await using var stream = file.OpenReadStream();
        var stored = await _storage.UploadDirectAsync(
            uid,
            orgId,
            file.FileName,
            file.ContentType ?? "application/pdf",
            stream,
            isPublic: false,
            scope: "organisation",
            category: "agreements/generated",
            ct);

        var existing = await _db.Agreements
            .Include(a => a.Versions)
            .FirstOrDefaultAsync(a => a.TenancyId == tenancy.Id && a.OrganisationId == orgId, ct);

        string resolvedTitle = string.IsNullOrWhiteSpace(title)
            ? $"Tenancy Agreement — {prop.Name} ({unit.UnitNumber})"
            : title.Trim();

        if (existing is null)
        {
            existing = new Agreement
            {
                OrganisationId = orgId,
                TenancyId = tenancy.Id,
                PropertyId = prop.Id,
                UnitId = unit.Id,
                TenantId = tenancy.TenantId,
                Title = resolvedTitle,
                GoverningState = prop.State,
                Status = AgreementStatus.UnderReview,
                CurrentVersion = 1,
                EffectiveFromUtc = tenancy.StartDateUtc,
                ExpiresAtUtc = tenancy.EndDateUtc
            };
            _db.Agreements.Add(existing);
            _db.AgreementVersions.Add(new AgreementVersion
            {
                OrganisationId = orgId,
                AgreementId = existing.Id,
                VersionNumber = 1,
                ContentBody = $"Uploaded agreement document: {stored.OriginalFileName}",
                UploadedFileId = stored.Id,
                DocumentUrl = stored.ObjectKey,
                ChangeSummary = string.IsNullOrWhiteSpace(notes) ? $"Uploaded {stored.OriginalFileName}" : notes.Trim(),
                CreatedByUserId = uid
            });
        }
        else
        {
            existing.Title = resolvedTitle;
            existing.CurrentVersion += 1;
            existing.Status = AgreementStatus.UnderReview;
            existing.UpdatedAtUtc = DateTime.UtcNow;

            _db.AgreementVersions.Add(new AgreementVersion
            {
                OrganisationId = orgId,
                AgreementId = existing.Id,
                VersionNumber = existing.CurrentVersion,
                ContentBody = $"Uploaded agreement document (v{existing.CurrentVersion}): {stored.OriginalFileName}",
                UploadedFileId = stored.Id,
                DocumentUrl = stored.ObjectKey,
                ChangeSummary = string.IsNullOrWhiteSpace(notes) ? $"Uploaded {stored.OriginalFileName}" : notes.Trim(),
                CreatedByUserId = uid
            });
        }

        _audit.EnqueueAudit(
            "Agreement.Uploaded",
            nameof(Agreement),
            existing.Id.ToString(),
            orgId,
            uid,
            new { summary = $"{prop.Name} ({unit.UnitNumber}) — {stored.OriginalFileName}" });

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { AgreementId = existing.Id, FileName = stored.OriginalFileName, existing.CurrentVersion },
            $"Tenancy agreement '{stored.OriginalFileName}' uploaded and shared with the tenant."));
    }

    [HttpGet("agreements/{id:guid}/file-url")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAgreementDownloadUrl(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var agr = await _db.Agreements.AsNoTracking()
            .Include(a => a.Versions)
            .FirstOrDefaultAsync(a => a.Id == id, ct)
            ?? throw new KeyNotFoundException("Agreement not found.");

        bool isOrgStaff = await _db.UserOrganisationMemberships.AnyAsync(m => m.OrganisationId == agr.OrganisationId && m.UserId == uid && m.IsActive, ct);
        bool isTenant = await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, agr.TenancyId, uid, ct);
        if (!isTenant && !isOrgStaff && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Tenancy agreements in the portal are locked until an active tenancy is activated on your account.");

        var latest = agr.Versions.OrderByDescending(v => v.VersionNumber).FirstOrDefault();
        if (latest?.UploadedFileId.HasValue == true)
        {
            var sf = await _db.StoredFiles.AsNoTracking().FirstOrDefaultAsync(f => f.Id == latest.UploadedFileId.Value, ct);
            if (sf is not null)
            {
                string signedUrl = await _storage.GenerateAuthorisedReadUrlAsync(sf, uid, ct);
                return Ok(new ApiEnvelope<object>(true, new
                {
                    IsUploadedFile = true,
                    FileName = sf.OriginalFileName,
                    sf.ContentType,
                    Url = signedUrl
                }));
            }
        }

        return Ok(new ApiEnvelope<object>(true, new
        {
            IsUploadedFile = false,
            FileName = $"Agreement-v{agr.CurrentVersion}.md",
            ContentType = "text/markdown",
            Url = $"/api/v1/agreements/{agr.Id}/download"
        }));
    }

    [HttpGet("agreements/templates")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAgreementTemplates(CancellationToken ct)
    {
        var list = await _db.AgreementTemplates.AsNoTracking().Where(t => t.IsActive).ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [HttpPost("agreements/generate")]
    public async Task<ActionResult<ApiEnvelope<object>>> GenerateAgreement([FromBody] GenerateAgreementRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        var agr = await _tenancyService.GenerateOrVersionAgreementAsync(orgId, _currentUser.UserId!.Value, req, ct);
        return Ok(new ApiEnvelope<object>(true, agr, "Agreement generated from reviewed state-aligned template."));
    }

    [HttpPost("agreements/{id:guid}/acknowledge")]
    public async Task<ActionResult<ApiEnvelope<object>>> AcknowledgeAgreement(Guid id, [FromBody] AcknowledgeAgreementRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var agr = await _db.Agreements.FirstOrDefaultAsync(a => a.Id == id, ct)
                  ?? throw new KeyNotFoundException("Agreement not found.");

        bool isTenant = await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, agr.TenancyId, uid, ct);
        bool isAuthorisedLandlordSigner = false;
        if (!isTenant)
        {
            var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, agr.OrganisationId, agr.PropertyId, ct);
            isAuthorisedLandlordSigner = access.OrganisationId == agr.OrganisationId;
        }

        if (!isTenant && !isAuthorisedLandlordSigner)
            throw new UnauthorizedAccessException("Confirming tenancy agreements is locked until an active tenancy is activated on your account.");

        _db.AgreementAcknowledgements.Add(new AgreementAcknowledgement
        {
            OrganisationId = agr.OrganisationId,
            AgreementId = agr.Id,
            VersionNumber = agr.CurrentVersion,
            UserId = uid,
            SignerRole = isTenant ? "Tenant" : "Landlord",
            SignerFullName = req.SignerFullName.Trim(),
            IpAddress = _currentUser.IpAddress
        });

        agr.Status = AgreementStatus.Acknowledged;
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, agr, "Agreement version acknowledged."));
    }

    [HttpGet("agreements/{id:guid}/download")]
    public async Task<IActionResult> DownloadAgreement(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var agr = await _db.Agreements.AsNoTracking()
            .Include(a => a.Versions)
            .FirstOrDefaultAsync(a => a.Id == id, ct)
            ?? throw new KeyNotFoundException("Agreement not found.");

        bool isOrgStaff = await _db.UserOrganisationMemberships.AnyAsync(m => m.OrganisationId == agr.OrganisationId && m.UserId == uid && m.IsActive, ct);
        bool isTenant = await TenancyDomainService.IsTenancyActivatedForTenantUserAsync(_db, agr.TenancyId, uid, ct);
        if (!isTenant && !isOrgStaff && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Tenancy agreements in the portal are locked until an active tenancy is activated on your account.");

        var latest = agr.Versions.OrderByDescending(v => v.VersionNumber).FirstOrDefault();
        var bytes = Encoding.UTF8.GetBytes(latest?.ContentBody ?? agr.Title);
        return File(bytes, "text/markdown", $"Agreement-v{agr.CurrentVersion}-{agr.Id.ToString()[..8]}.md");
    }

    /// <summary>
    /// Token-signed shareable link sent to the Tenant's email when a tenancy is created, allowing immediate viewing/downloading of the uploaded Tenancy Agreement.
    /// </summary>
    [AllowAnonymous]
    [HttpGet("agreements/{id:guid}/shared")]
    public async Task<IActionResult> GetSharedAgreementDocument(Guid id, [FromQuery] string? sig, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(sig))
            return Unauthorized(new { message = "Missing agreement access signature." });

        var agr = await _db.Agreements.AsNoTracking()
            .Include(a => a.Versions)
            .FirstOrDefaultAsync(a => a.Id == id, ct);
        if (agr is null)
            return NotFound(new { message = "Tenancy agreement not found." });

        string expectedSig = TenancyDomainService.ComputeAgreementShareSignature(agr.Id, agr.TenancyId);
        byte[] providedBytes = Encoding.UTF8.GetBytes(sig.Trim().ToLowerInvariant());
        byte[] expectedBytes = Encoding.UTF8.GetBytes(expectedSig);
        if (providedBytes.Length != expectedBytes.Length ||
            !CryptographicOperations.FixedTimeEquals(providedBytes, expectedBytes))
        {
            return Unauthorized(new { message = "Invalid agreement access signature." });
        }

        var latest = agr.Versions.OrderByDescending(v => v.VersionNumber).FirstOrDefault();
        if (latest?.UploadedFileId.HasValue == true)
        {
            var sf = await _db.StoredFiles.AsNoTracking().FirstOrDefaultAsync(f => f.Id == latest.UploadedFileId.Value, ct);
            if (sf is not null)
            {
                string signedUrl = await _storage.SignObjectReadUrlAsync(sf.ObjectKey, 120, ct);
                if (!string.IsNullOrWhiteSpace(signedUrl) &&
                    signedUrl.Contains("X-Goog-Signature=", StringComparison.OrdinalIgnoreCase))
                {
                    return Redirect(signedUrl);
                }

                string fallbackHtml = $@"<!DOCTYPE html>
<html><head><meta charset='utf-8'><title>{System.Net.WebUtility.HtmlEncode(agr.Title)}</title>
<style>body{{font-family:Inter,Arial,sans-serif;padding:32px;background:#F6F7F3;color:#17211D;}}
.card{{max-width:680px;margin:auto;background:#fff;border:1px solid #E2E7E4;border-radius:16px;padding:28px;}}</style></head>
<body><div class='card'><h2 style='color:#123D32;margin-top:0;'>{System.Net.WebUtility.HtmlEncode(agr.Title)}</h2>
<p><strong>Uploaded Agreement File:</strong> {System.Net.WebUtility.HtmlEncode(sf.OriginalFileName)} ({sf.ContentType}, {sf.SizeBytes:N0} bytes)</p>
<p><strong>Version:</strong> v{agr.CurrentVersion} · <strong>Effective:</strong> {agr.EffectiveFromUtc:dd MMM yyyy} – {agr.ExpiresAtUtc:dd MMM yyyy}</p>
<p style='font-size:13px;color:#65716B;'>Sign in to your Oga-Landlord Tenant Portal to review and confirm this agreement.</p></div></body></html>";
                return Content(fallbackHtml, "text/html; charset=utf-8");
            }
        }

        var mdBytes = Encoding.UTF8.GetBytes(latest?.ContentBody ?? agr.Title);
        return File(mdBytes, "text/markdown; charset=utf-8", $"Tenancy-Agreement-v{agr.CurrentVersion}.md");
    }
}
