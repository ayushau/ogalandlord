namespace OgaLandLord.Contracts.Common;

public record ApiEnvelope<T>(
    bool Success,
    T? Data,
    string? Message = null,
    string? ErrorCode = null,
    string? CorrelationId = null);

public record PagedResult<T>(
    IReadOnlyList<T> Items,
    int Page,
    int PageSize,
    int TotalCount,
    int TotalPages);

public static class EventRoutingKeys
{
    public const string PropertyCreated = "property.created";
    public const string PropertyListingPublished = "property.listing.published";
    public const string TenantInvitationCreated = "tenant.invitation.created";
    public const string TenancyActivated = "tenancy.activated";
    public const string RentPaymentRecorded = "rent.payment.recorded";
    public const string RentPaymentVerified = "rent.payment.verified";
    public const string MaintenanceRequestCreated = "maintenance.request.created";
    public const string HouseHuntingRequestActivated = "househunting.request.activated";
    public const string HouseHuntingDiscoveryRequested = "househunting.discovery.requested";
    public const string HouseHuntingMatchFound = "househunting.match.found";
    public const string ValuationRequested = "valuation.requested";
    public const string ValuationCompleted = "valuation.completed";
    public const string SubscriptionExpired = "subscription.expired";
    public const string DocumentUploaded = "document.uploaded";
    public const string NotificationRequested = "notification.requested";
}

public record IntegrationEventEnvelope(
    Guid EventId,
    string RoutingKey,
    Guid? OrganisationId,
    Guid? ActorUserId,
    Guid ResourceId,
    DateTime OccurredAtUtc,
    string MetadataJson = "{}");
