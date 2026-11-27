using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Audit;

public class AuditLog : BaseEntity
{
    public Guid? ActorUserId { get; set; }
    public Guid? OrganisationId { get; set; }
    public string Action { get; set; } = string.Empty; // e.g., Payment.Verified, Tenancy.Renewed, ValuationRule.Updated
    public string EntityType { get; set; } = string.Empty;
    public string EntityId { get; set; } = string.Empty;
    public string? CorrelationId { get; set; }
    public string? IpAddress { get; set; }
    public string? MetadataJson { get; set; } // JSONB
}

public class SecurityEvent : BaseEntity
{
    public Guid? UserId { get; set; }
    public string EventCategory { get; set; } = string.Empty; // FailedLogin, TokenRevoked, CrossOrgBlocked, WebhookSignatureFailed, PromptInjectionBlocked
    public string Severity { get; set; } = "Warning"; // Info, Warning, Critical
    public string Description { get; set; } = string.Empty;
    public string? IpAddress { get; set; }
}

/// <summary>
/// Transactional Outbox table committed atomically in the same PostgreSQL transaction (SRS §10.4).
/// Published asynchronously to RabbitMQ exchanges (ogalandlord.events, ogalandlord.commands, ogalandlord.notifications).
/// </summary>
public class OutboxMessage : BaseEntity
{
    public string Exchange { get; set; } = "ogalandlord.events";
    public string RoutingKey { get; set; } = string.Empty;
    public string PayloadJson { get; set; } = "{}";
    public string? CorrelationId { get; set; }
    public int Attempts { get; set; }
    public DateTime? ProcessedAtUtc { get; set; }
    public string? LastError { get; set; }
}
