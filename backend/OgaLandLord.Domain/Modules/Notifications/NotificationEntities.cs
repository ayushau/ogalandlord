using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Notifications;

public class Notification : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid? OrganisationId { get; set; }
    public string EventType { get; set; } = string.Empty; // RentDue, PaymentReceived, NewPropertyMatch, MaintenanceUpdate, etc.
    public string Title { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public string SafePushPreviewText { get; set; } = string.Empty; // Never exposes sensitive financial/personal details per PRD §6.13
    public string? ActionRoute { get; set; }
    public string? DeduplicationKey { get; set; }
    public bool IsRead { get; set; }
    public DateTime? ReadAtUtc { get; set; }
}

public class NotificationPreference : BaseEntity
{
    public Guid UserId { get; set; }
    public bool InAppEnabled { get; set; } = true;
    public bool EmailEnabled { get; set; } = true;
    public bool PushEnabled { get; set; } = true;
    public bool SmsEnabled { get; set; }
    public bool WhatsAppEnabled { get; set; }
}

public class NotificationDelivery : BaseEntity
{
    public Guid NotificationId { get; set; }
    public NotificationChannel Channel { get; set; }
    public string Status { get; set; } = "Delivered"; // Queued, Delivered, Failed
    public int RetryCount { get; set; }
    public string? ProviderResponse { get; set; }
    public DateTime? DeliveredAtUtc { get; set; }
}

public class PushSubscription : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid? DeviceId { get; set; }
    public string Platform { get; set; } = "expo"; // expo, fcm, apns, webpush
    public string EndpointOrToken { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
}
