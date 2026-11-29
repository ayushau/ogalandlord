using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Communications;

public class Conversation : BaseEntity
{
    public Guid? OrganisationId { get; set; }
    public Guid? PropertyId { get; set; }
    public Guid? ListingId { get; set; }
    public ConversationType ConversationType { get; set; } = ConversationType.PrivateLandlordTenant;
    public string Subject { get; set; } = string.Empty;
    public DateTime LastMessageAtUtc { get; set; } = DateTime.UtcNow;
    public bool IsClosed { get; set; }
    public bool UnansweredEmailSent { get; set; }
    public DateTime? UnansweredEmailSentAtUtc { get; set; }

    public ICollection<ConversationMember> Members { get; set; } = new List<ConversationMember>();
    public ICollection<Message> Messages { get; set; } = new List<Message>();
}

public class ConversationMember : BaseEntity
{
    public Guid ConversationId { get; set; }
    public Guid UserId { get; set; }
    public string DisplayRole { get; set; } = "Participant";
    public DateTime? LastReadAtUtc { get; set; }
    public bool IsBlocked { get; set; }
    public bool IsMuted { get; set; }
}

public class Message : BaseEntity
{
    public Guid ConversationId { get; set; }
    public Guid SenderUserId { get; set; }
    public string SenderName { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public bool IsReported { get; set; }
    public string? ReportReason { get; set; }

    public ICollection<MessageAttachment> Attachments { get; set; } = new List<MessageAttachment>();
}

public class MessageAttachment : BaseEntity
{
    public Guid MessageId { get; set; }
    public Guid? StorageFileId { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string FileUrl { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
}

public class Announcement : OrgScopedEntity
{
    public string Title { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public AnnouncementTargetType TargetType { get; set; } = AnnouncementTargetType.AllTenants;
    public string? TargetIdsJson { get; set; } // JSONB array of PropertyId, UnitId, or TenantId
    public DateTime PublishAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? ExpiresAtUtc { get; set; }
    public bool IsUrgent { get; set; }
    public Guid CreatedByUserId { get; set; }
}
