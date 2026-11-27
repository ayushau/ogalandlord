using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Storage;

public class StoredFile : BaseEntity
{
    public Guid UploadedByUserId { get; set; }
    public Guid? OrganisationId { get; set; }
    public string BucketCategory { get; set; } = "private-documents"; // public-property-images, private-documents, temp-uploads
    public string ObjectKey { get; set; } = string.Empty;
    public string OriginalFileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public string? ChecksumSha256 { get; set; }
    public string Status { get; set; } = "PendingUpload"; // PendingUpload, ScannedClean, Active, Quarantined, Deleted
    public bool IsPublic { get; set; }
    public string? PublicOrSignedPath { get; set; }
}

public class FileAccessRecord : BaseEntity
{
    public Guid StoredFileId { get; set; }
    public Guid AccessedByUserId { get; set; }
    public string AccessType { get; set; } = "SignedReadUrl";
    public DateTime ExpiresAtUtc { get; set; }
}

public class FileProcessingJob : BaseEntity
{
    public Guid StoredFileId { get; set; }
    public string JobType { get; set; } = "MalwareScanAndCompress";
    public string Status { get; set; } = "Completed";
    public string? ResultNotes { get; set; }
}
