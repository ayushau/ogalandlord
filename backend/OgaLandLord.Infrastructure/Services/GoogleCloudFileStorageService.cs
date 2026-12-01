using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Google.Apis.Auth.OAuth2;
using Google.Cloud.Storage.V1;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Storage;

namespace OgaLandLord.Infrastructure.Services;

public class GoogleCloudFileStorageService : IFileStorageService
{
    private const long MaxUploadSizeBytes = 50L * 1024 * 1024;
    private static readonly ConcurrentDictionary<string, (StorageClient Client, UrlSigner Signer)> CachedGcsClients = new(StringComparer.Ordinal);
    private static readonly Regex SafeCategoryRegex = new(@"^[a-z0-9][a-z0-9/_-]{0,80}$", RegexOptions.Compiled);

    private static readonly Dictionary<string, string[]> AllowedMimeToExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ["image/jpeg"] = [".jpg", ".jpeg"],
        ["image/png"] = [".png"],
        ["image/webp"] = [".webp"],
        ["image/gif"] = [".gif"],
        ["application/pdf"] = [".pdf"],
        ["video/mp4"] = [".mp4"],
        ["text/csv"] = [".csv"],
        ["text/plain"] = [".txt"],
        ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"] = [".docx"],
        ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] = [".xlsx"]
    };

    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp", ".gif",
        ".pdf", ".mp4", ".csv", ".txt", ".docx", ".xlsx"
    };

    private static string SanitiseUploadFileName(string fileName, string contentType)
    {
        string baseName = Path.GetFileName(fileName ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(baseName))
            throw new InvalidOperationException("A valid file name is required.");

        string ext = Path.GetExtension(baseName);
        if (string.IsNullOrWhiteSpace(ext) || !AllowedExtensions.Contains(ext))
            throw new InvalidOperationException($"Unsupported or disallowed file extension '{ext}'.");

        string normCt = (contentType ?? string.Empty).Trim().ToLowerInvariant();
        if (!AllowedMimeToExtensions.TryGetValue(normCt, out var validExts) ||
            !validExts.Any(e => string.Equals(e, ext, StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException(
                $"File extension '{ext}' does not match declared MIME content type '{contentType}'.");
        }

        string stem = Path.GetFileNameWithoutExtension(baseName);
        string cleanedStem = Regex.Replace(stem, @"[^A-Za-z0-9._-]", "-").Trim('-', '.');
        if (string.IsNullOrWhiteSpace(cleanedStem))
            cleanedStem = "document";
        if (cleanedStem.Length > 96)
            cleanedStem = cleanedStem[..96];

        return $"{cleanedStem}{ext.ToLowerInvariant()}";
    }

    private static void ValidateFileSignatureMagicBytes(ReadOnlySpan<byte> bytes, string contentType, string safeName)
    {
        if (bytes.Length == 0)
            throw new InvalidOperationException("Uploaded file content cannot be empty.");

        // Reject Windows PE / ELF / Mach-O / script shebang binaries universally
        if ((bytes.Length >= 2 && bytes[0] == 0x4D && bytes[1] == 0x5A) ||
            (bytes.Length >= 4 && bytes[0] == 0x7F && bytes[1] == (byte)'E' && bytes[2] == (byte)'L' && bytes[3] == (byte)'F') ||
            (bytes.Length >= 2 && bytes[0] == (byte)'#' && bytes[1] == (byte)'!'))
        {
            throw new InvalidOperationException("Executable binary or shell script files are strictly prohibited.");
        }

        string ct = contentType.Trim().ToLowerInvariant();
        string ext = Path.GetExtension(safeName).ToLowerInvariant();
        if (!AllowedMimeToExtensions.TryGetValue(ct, out var allowedExts) ||
            !allowedExts.Any(e => string.Equals(e, ext, StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException($"MIME type '{ct}' does not match file extension '{ext}'.");
        }

        if (ct == "application/pdf")
        {
            if (bytes.Length < 5 || bytes[0] != (byte)'%' || bytes[1] != (byte)'P' || bytes[2] != (byte)'D' || bytes[3] != (byte)'F' || bytes[4] != (byte)'-')
                throw new InvalidOperationException("File content does not match a valid PDF document signature.");
            return;
        }

        if (ct == "image/png")
        {
            if (bytes.Length < 8 || bytes[0] != 0x89 || bytes[1] != (byte)'P' || bytes[2] != (byte)'N' || bytes[3] != (byte)'G')
                throw new InvalidOperationException("File content does not match a valid PNG image signature.");
            return;
        }

        if (ct == "image/jpeg")
        {
            if (bytes.Length < 3 || bytes[0] != 0xFF || bytes[1] != 0xD8 || bytes[2] != 0xFF)
                throw new InvalidOperationException("File content does not match a valid JPEG image signature.");
            return;
        }

        if (ct == "image/gif")
        {
            if (bytes.Length < 6 || bytes[0] != (byte)'G' || bytes[1] != (byte)'I' || bytes[2] != (byte)'F' || bytes[3] != (byte)'8')
                throw new InvalidOperationException("File content does not match a valid GIF image signature.");
            return;
        }

        if (ct == "image/webp")
        {
            if (bytes.Length < 12 ||
                bytes[0] != (byte)'R' || bytes[1] != (byte)'I' || bytes[2] != (byte)'F' || bytes[3] != (byte)'F' ||
                bytes[8] != (byte)'W' || bytes[9] != (byte)'E' || bytes[10] != (byte)'B' || bytes[11] != (byte)'P')
                throw new InvalidOperationException("File content does not match a valid WebP image signature.");
            return;
        }

        if (ext is ".docx" or ".xlsx")
        {
            if (bytes.Length < 4 || bytes[0] != 0x50 || bytes[1] != 0x4B || bytes[2] != 0x03 || bytes[3] != 0x04)
                throw new InvalidOperationException("File content does not match a valid Office Open XML archive signature.");
            return;
        }

        if (ct == "video/mp4")
        {
            if (bytes.Length < 12 || bytes[4] != (byte)'f' || bytes[5] != (byte)'t' || bytes[6] != (byte)'y' || bytes[7] != (byte)'p')
                throw new InvalidOperationException("File content does not match a valid MP4 media container signature.");
            return;
        }

        if (ct is "text/plain" or "text/csv")
        {
            int sampleLen = Math.Min(bytes.Length, 4096);
            for (int i = 0; i < sampleLen; i++)
            {
                if (bytes[i] == 0x00)
                    throw new InvalidOperationException("Binary data is not permitted in plain-text or CSV uploads.");
            }
            string preview = Encoding.UTF8.GetString(bytes[..Math.Min(bytes.Length, 512)]);
            if (preview.Contains("<script", StringComparison.OrdinalIgnoreCase) ||
                preview.Contains("<!DOCTYPE html", StringComparison.OrdinalIgnoreCase) ||
                preview.Contains("<html", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("HTML or script markup is not permitted inside plain-text or CSV uploads.");
            }
        }
    }

    /// <summary>
    /// Canonical directory structure provisioned inside the Google Cloud Storage bucket (`ogalandlord-bucket`).
    /// Note: `organisations/` and `personal/` roots contain ONLY `{organisationId}/` and `{userId}/` folders respectively —
    /// never un-scoped category folders at the root level.
    /// </summary>
    public static readonly string[] CanonicalBaseFolders =
    [
        // 1. Public folders (marketplace & platform branding)
        "public/",
        "public/marketplace/listings/",
        "public/branding/",

        // 2. Tenant / Individual user root (only `{userId}/` folders live inside)
        "personal/",

        // 3. Landlord / Organisation root (only `{organisationId}/` folders live inside)
        "organisations/",

        // 4. Platform / System root
        "system/",
        "system/temp-uploads/"
    ];

    private readonly IAppDbContext _db;
    private readonly ITokenService _tokens;
    private readonly IAuditService _audit;
    private readonly IConfiguration _config;
    private readonly ILogger<GoogleCloudFileStorageService> _logger;

    public GoogleCloudFileStorageService(
        IAppDbContext db,
        ITokenService tokens,
        IAuditService audit,
        IConfiguration config,
        ILogger<GoogleCloudFileStorageService> logger)
    {
        _db = db;
        _tokens = tokens;
        _audit = audit;
        _config = config;
        _logger = logger;
    }

    private string BucketName => _config["GoogleCloudStorage:BucketName"] ?? "ogalandlord-bucket";
    private string ProjectId => _config["GoogleCloudStorage:ProjectId"] ?? "oga-landlord-515908";
    private bool IsGcsEnabled => _config.GetValue("GoogleCloudStorage:Enabled", true);

    private string? ResolveCredentialFilePath()
    {
        string configured = _config["GoogleCloudStorage:ServiceAccountKeyPath"] ?? "Credentials/gcp-service-account.json";
        if (Path.IsPathRooted(configured) && File.Exists(configured))
            return configured;

        string[] candidates =
        [
            Path.Combine(AppContext.BaseDirectory, configured),
            Path.Combine(Directory.GetCurrentDirectory(), configured),
            Path.Combine(Directory.GetCurrentDirectory(), "..", "OgaLandLord.Infrastructure", configured),
            Path.Combine(Directory.GetCurrentDirectory(), "backend", "OgaLandLord.Infrastructure", configured),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "OgaLandLord.Infrastructure", configured))
        ];

        return candidates.FirstOrDefault(File.Exists);
    }

    private string ComputeKeyedSignature(string message)
    {
        string key = _config["Security:ShareSigningKey"]
                     ?? _config["Jwt:SecretKey"]
                     ?? "OgaLandLord-Storage-Hmac-Key-2026";
        byte[] mac = HMACSHA256.HashData(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(message));
        return Convert.ToHexString(mac).ToLowerInvariant();
    }

    private async Task<(bool ScannedByDaemon, string Summary)> ScanStreamWithOptionalClamAvAsync(Stream stream, CancellationToken ct)
    {
        string? clamHost = _config["GoogleCloudStorage:ClamAvHost"] ?? Environment.GetEnvironmentVariable("CLAMAV_HOST");
        if (string.IsNullOrWhiteSpace(clamHost))
            return (false, "PolicyVerified (Magic-byte + strict MIME/extension + 50MB limit enforced; external ClamAV daemon not configured)");

        int clamPort = _config.GetValue("GoogleCloudStorage:ClamAvPort", 3310);
        using var tcp = new TcpClient();
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeoutCts.CancelAfter(TimeSpan.FromSeconds(15));
        await tcp.ConnectAsync(clamHost.Trim(), clamPort, timeoutCts.Token);

        await using var net = tcp.GetStream();
        byte[] cmd = Encoding.ASCII.GetBytes("zINSTREAM\0");
        await net.WriteAsync(cmd, timeoutCts.Token);

        stream.Position = 0;
        byte[] chunkBuf = new byte[16 * 1024];
        byte[] lenBytes = new byte[4];
        int read;
        while ((read = await stream.ReadAsync(chunkBuf.AsMemory(0, chunkBuf.Length), timeoutCts.Token)) > 0)
        {
            lenBytes[0] = (byte)((read >> 24) & 0xFF);
            lenBytes[1] = (byte)((read >> 16) & 0xFF);
            lenBytes[2] = (byte)((read >> 8) & 0xFF);
            lenBytes[3] = (byte)(read & 0xFF);
            await net.WriteAsync(lenBytes, timeoutCts.Token);
            await net.WriteAsync(chunkBuf.AsMemory(0, read), timeoutCts.Token);
        }

        await net.WriteAsync(new byte[4], timeoutCts.Token);
        await net.FlushAsync(timeoutCts.Token);
        stream.Position = 0;

        byte[] respBuf = new byte[512];
        int respLen = await net.ReadAsync(respBuf, timeoutCts.Token);
        string reply = Encoding.ASCII.GetString(respBuf, 0, Math.Max(0, respLen)).Trim('\0', '\r', '\n', ' ');
        if (reply.Contains("FOUND", StringComparison.OrdinalIgnoreCase))
        {
            _audit.LogSecurityEvent("MalwareUploadBlocked", "Critical", $"ClamAV rejected infected upload ({reply}).");
            throw new InvalidOperationException("Security alert: Uploaded file failed malware signature inspection and was rejected.");
        }

        if (!reply.EndsWith("OK", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"Malware scanner returned unexpected status: {reply}");

        return (true, $"ClamAV Clean ({reply})");
    }

    private (StorageClient Client, UrlSigner Signer)? TryGetCachedGcsClients()
    {
        if (!IsGcsEnabled) return null;
        var credPath = ResolveCredentialFilePath();
        if (string.IsNullOrWhiteSpace(credPath)) return null;

        return CachedGcsClients.GetOrAdd(credPath, static path =>
        {
#pragma warning disable CS0618
            var credential = GoogleCredential.FromFile(path)
                .CreateScoped("https://www.googleapis.com/auth/devstorage.full_control");
            var client = StorageClient.Create(credential);
            var signer = UrlSigner.FromCredentialFile(path);
#pragma warning restore CS0618
            return (client, signer);
        });
    }

    public async Task<IReadOnlyList<string>> EnsureBucketFoldersProvisionedAsync(CancellationToken ct = default)
    {
        var gcs = TryGetCachedGcsClients();
        if (gcs is null)
        {
            _logger.LogWarning("GCS service account key not found or disabled; skipping live bucket folder provisioning.");
            return Array.Empty<string>();
        }

        var client = gcs.Value.Client;
        var desiredFolders = new HashSet<string>(CanonicalBaseFolders, StringComparer.Ordinal);

        // Provision clean, relevant subfolders strictly inside each active organisation (`organisations/{orgId}/...`)
        var orgIds = await _db.Organisations.AsNoTracking().Select(o => o.Id).ToListAsync(ct);
        foreach (var orgId in orgIds)
        {
            string prefix = $"organisations/{orgId:N}";
            desiredFolders.Add($"{prefix}/");
            desiredFolders.Add($"{prefix}/properties/");
            desiredFolders.Add($"{prefix}/apartments/");
            desiredFolders.Add($"{prefix}/agreements/");
            desiredFolders.Add($"{prefix}/maintenance/");
        }

        // Provision clean, relevant subfolders strictly inside each active user (`personal/{userId}/...`)
        var userIds = await _db.Users.AsNoTracking().Select(u => u.Id).ToListAsync(ct);
        foreach (var uid in userIds)
        {
            string uPrefix = $"personal/{uid:N}";
            desiredFolders.Add($"{uPrefix}/");
            desiredFolders.Add($"{uPrefix}/avatars/");
            desiredFolders.Add($"{uPrefix}/agreements/");
            desiredFolders.Add($"{uPrefix}/maintenance/");
        }

        var existingFolders = new HashSet<string>(StringComparer.Ordinal);
        var realFileKeys = new List<string>();
        await foreach (var obj in client.ListObjectsAsync(BucketName, null).WithCancellation(ct))
        {
            if (obj.Name.EndsWith('/'))
            {
                if ((obj.Size ?? 0UL) == 0UL)
                    existingFolders.Add(obj.Name);
            }
            else
            {
                realFileKeys.Add(obj.Name);
            }
        }

        // Prune obsolete / irrelevant empty directory placeholder objects (e.g. un-scoped root folders under organisations/ & personal/ or stale subfolders)
        int prunedCount = 0;
        foreach (var existingFolder in existingFolders)
        {
            if (desiredFolders.Contains(existingFolder))
                continue;

            bool containsLiveFile = realFileKeys.Any(f => f.StartsWith(existingFolder, StringComparison.Ordinal));
            if (containsLiveFile)
                continue;

            try
            {
                await client.DeleteObjectAsync(BucketName, existingFolder, cancellationToken: ct);
                prunedCount++;
            }
            catch (Google.GoogleApiException ex) when (ex.HttpStatusCode == System.Net.HttpStatusCode.NotFound)
            {
                // Already removed
            }
        }

        var created = new List<string>();
        foreach (var folder in desiredFolders.OrderBy(x => x, StringComparer.Ordinal))
        {
            if (existingFolders.Contains(folder))
                continue;

            using var empty = new MemoryStream(Array.Empty<byte>());
            await client.UploadObjectAsync(
                BucketName,
                folder,
                "application/x-directory",
                empty,
                cancellationToken: ct);
            created.Add(folder);
        }

        _logger.LogInformation(
            "Verified Google Cloud Storage bucket '{Bucket}' (Project '{Project}'): {Total} folder paths active ({NewCount} created, {PrunedCount} irrelevant/stale folders removed).",
            BucketName, ProjectId, desiredFolders.Count, created.Count, prunedCount);

        return desiredFolders.OrderBy(x => x, StringComparer.Ordinal).ToList();
    }

    public async Task<IReadOnlyList<string>> EnsureEntityFoldersAsync(Guid? userId, Guid? organisationId, CancellationToken ct = default)
    {
        var gcs = TryGetCachedGcsClients();
        if (gcs is null) return Array.Empty<string>();

        var client = gcs.Value.Client;
        var targets = new List<string>();

        if (userId.HasValue)
        {
            string p = $"personal/{userId.Value:N}";
            targets.AddRange([$"{p}/", $"{p}/avatars/", $"{p}/agreements/", $"{p}/maintenance/"]);
        }

        if (organisationId.HasValue)
        {
            string o = $"organisations/{organisationId.Value:N}";
            targets.AddRange([
                $"{o}/",
                $"{o}/properties/",
                $"{o}/apartments/",
                $"{o}/agreements/",
                $"{o}/maintenance/"
            ]);
        }

        foreach (var folder in targets)
        {
            using var empty = new MemoryStream(Array.Empty<byte>());
            await client.UploadObjectAsync(BucketName, folder, "application/x-directory", empty, cancellationToken: ct);
        }

        return targets;
    }

    private static string SanitiseCategorySegment(string? category, bool isPublic)
    {
        if (string.IsNullOrWhiteSpace(category))
            return isPublic ? "marketplace/listings" : "documents";

        string cleaned = category.Trim().Replace('\\', '/').Trim('/').ToLowerInvariant();
        while (cleaned.Contains("..", StringComparison.Ordinal))
            cleaned = cleaned.Replace("..", "", StringComparison.Ordinal);
        while (cleaned.Contains("//", StringComparison.Ordinal))
            cleaned = cleaned.Replace("//", "/", StringComparison.Ordinal);
        cleaned = cleaned.Trim('/');

        if (string.IsNullOrWhiteSpace(cleaned) || !SafeCategoryRegex.IsMatch(cleaned))
            throw new InvalidOperationException("Invalid storage category format.");

        return cleaned;
    }

    public static (string FolderCategory, string ObjectPrefix) BuildStructuredPrefix(
        Guid userId,
        Guid? orgId,
        bool isPublic,
        string? scope,
        string? category)
    {
        string normScope = (scope ?? string.Empty).Trim().ToLowerInvariant();
        string normCat = SanitiseCategorySegment(category, isPublic);

        if (isPublic || normScope == "public")
        {
            return ("public", $"public/{normCat}/{DateTime.UtcNow:yyyy/MM}");
        }

        if (normScope == "system")
        {
            return ("system", $"system/{normCat}/{DateTime.UtcNow:yyyy/MM}");
        }

        if (orgId.HasValue && normScope != "personal")
        {
            return ("organisation", $"organisations/{orgId.Value:N}/{normCat}/{DateTime.UtcNow:yyyy/MM}");
        }

        return ("personal", $"personal/{userId:N}/{normCat}/{DateTime.UtcNow:yyyy/MM}");
    }

    public async Task<(StoredFile FileRecord, string SignedUploadUrl)> CreateSignedUploadAsync(
        Guid userId,
        Guid? orgId,
        string fileName,
        string contentType,
        long sizeBytes,
        bool isPublic,
        string? scope = null,
        string? category = null,
        CancellationToken ct = default)
    {
        string normContentType = (contentType ?? string.Empty).Trim().ToLowerInvariant();
        if (!AllowedMimeToExtensions.ContainsKey(normContentType))
            throw new InvalidOperationException($"Unsupported file content type '{contentType}'.");
        if (sizeBytes <= 0 || sizeBytes > MaxUploadSizeBytes)
            throw new InvalidOperationException("File size must be between 1 byte and 50 MB.");

        string safeName = SanitiseUploadFileName(fileName, normContentType);
        var (folderCat, prefix) = BuildStructuredPrefix(userId, orgId, isPublic, scope, category);
        string objectKey = $"{prefix}/{Guid.NewGuid():N}-{safeName}";

        var record = new StoredFile
        {
            UploadedByUserId = userId,
            OrganisationId = orgId,
            BucketCategory = $"{BucketName}:{folderCat}",
            ObjectKey = objectKey,
            OriginalFileName = safeName,
            ContentType = normContentType,
            SizeBytes = sizeBytes,
            Status = "PendingUpload",
            IsPublic = isPublic
        };
        _db.StoredFiles.Add(record);

        string signedUploadUrl;
        var gcs = TryGetCachedGcsClients();
        int expiryMins = Math.Clamp(_config.GetValue("GoogleCloudStorage:SignedUrlExpiryMinutes", 15), 5, 60);

        if (gcs is not null)
        {
            var contentHeaders = new Dictionary<string, IEnumerable<string>>
            {
                ["Content-Type"] = [normContentType],
                ["Content-Length"] = [sizeBytes.ToString()]
            };
            var reqTemplate = UrlSigner.RequestTemplate
                .FromBucket(BucketName)
                .WithObjectName(objectKey)
                .WithHttpMethod(HttpMethod.Put)
                .WithContentHeaders(contentHeaders);

            signedUploadUrl = await gcs.Value.Signer.SignAsync(
                reqTemplate,
                UrlSigner.Options.FromDuration(TimeSpan.FromMinutes(expiryMins)),
                ct);
        }
        else
        {
            long expUnix = DateTimeOffset.UtcNow.AddMinutes(expiryMins).ToUnixTimeSeconds();
            string sig = ComputeKeyedSignature($"put:{record.Id}:{objectKey}:{sizeBytes}:{expUnix}");
            signedUploadUrl = $"/api/v1/files/{record.Id}/upload-content?expires={expUnix}&sig={sig[..32]}";
        }

        _audit.EnqueueAudit("File.GcsSignedUploadCreated", nameof(StoredFile), record.Id.ToString(), orgId, userId);
        await _db.SaveChangesAsync(ct);
        return (record, signedUploadUrl);
    }

    public async Task<StoredFile> UploadDirectAsync(
        Guid userId,
        Guid? orgId,
        string fileName,
        string contentType,
        Stream contentStream,
        bool isPublic,
        string? scope = null,
        string? category = null,
        CancellationToken ct = default)
    {
        string normContentType = (contentType ?? string.Empty).Trim().ToLowerInvariant();
        if (!AllowedMimeToExtensions.ContainsKey(normContentType))
            throw new InvalidOperationException($"Unsupported file content type '{contentType}'.");

        string safeName = SanitiseUploadFileName(fileName, normContentType);

        // Stream in bounded chunks, verify magic signature on the first 4 KB immediately, and avoid ms.ToArray() LOH duplication
        using var boundedBuffer = new MemoryStream();
        using var sha256Hasher = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        byte[] chunk = new byte[64 * 1024];
        byte[] headerSample = new byte[4096];
        int headerLen = 0;
        bool signatureValidated = false;
        long totalRead = 0;

        int read;
        while ((read = await contentStream.ReadAsync(chunk.AsMemory(0, chunk.Length), ct)) > 0)
        {
            totalRead += read;
            if (totalRead > MaxUploadSizeBytes)
                throw new InvalidOperationException("File size must not exceed 50 MB.");

            if (headerLen < headerSample.Length)
            {
                int toCopy = Math.Min(read, headerSample.Length - headerLen);
                Buffer.BlockCopy(chunk, 0, headerSample, headerLen, toCopy);
                headerLen += toCopy;
            }

            if (!signatureValidated && headerLen >= 512)
            {
                ValidateFileSignatureMagicBytes(headerSample.AsSpan(0, headerLen), normContentType, safeName);
                signatureValidated = true;
            }

            sha256Hasher.AppendData(chunk, 0, read);
            boundedBuffer.Write(chunk, 0, read);
        }

        if (totalRead <= 0)
            throw new InvalidOperationException("File size must be between 1 byte and 50 MB.");

        if (!signatureValidated)
        {
            ValidateFileSignatureMagicBytes(headerSample.AsSpan(0, headerLen), normContentType, safeName);
        }

        var (scannedByClamAv, scanSummary) = await ScanStreamWithOptionalClamAvAsync(boundedBuffer, ct);

        string sha256 = Convert.ToHexString(sha256Hasher.GetHashAndReset()).ToLowerInvariant();
        var (folderCat, prefix) = BuildStructuredPrefix(userId, orgId, isPublic, scope, category);
        string objectKey = $"{prefix}/{Guid.NewGuid():N}-{safeName}";

        var gcs = TryGetCachedGcsClients();
        if (gcs is not null)
        {
            boundedBuffer.Position = 0;
            await gcs.Value.Client.UploadObjectAsync(
                BucketName,
                objectKey,
                normContentType,
                boundedBuffer,
                cancellationToken: ct);
        }

        var record = new StoredFile
        {
            UploadedByUserId = userId,
            OrganisationId = orgId,
            BucketCategory = $"{BucketName}:{folderCat}",
            ObjectKey = objectKey,
            OriginalFileName = safeName,
            ContentType = normContentType,
            SizeBytes = totalRead,
            ChecksumSha256 = sha256,
            Status = "Active",
            IsPublic = isPublic,
            PublicOrSignedPath = isPublic
                ? $"https://storage.googleapis.com/{BucketName}/{objectKey}"
                : null
        };
        _db.StoredFiles.Add(record);

        _db.FileProcessingJobs.Add(new FileProcessingJob
        {
            StoredFileId = record.Id,
            JobType = scannedByClamAv ? "ClamAvMalwareAndMagicByteScan" : "MagicByteAndSizePolicyCheck",
            Status = "Completed",
            ResultNotes = $"Uploaded to gs://{BucketName}/{objectKey} (SHA-256: {sha256[..16]}... | {scanSummary})."
        });

        _audit.EnqueueAudit("File.GcsUploaded", nameof(StoredFile), record.Id.ToString(), orgId, userId);
        _audit.EnqueueOutboxEvent(EventRoutingKeys.DocumentUploaded, record.Id, orgId, userId);
        await _db.SaveChangesAsync(ct);

        return record;
    }

    public async Task<StoredFile> CompleteAndVerifyUploadAsync(Guid fileId, string? sha256Checksum, CancellationToken ct = default)
    {
        var file = await _db.StoredFiles.FirstOrDefaultAsync(f => f.Id == fileId, ct)
                   ?? throw new InvalidOperationException("Pending file record not found.");

        string scanNote = "Verified pending upload metadata (local non-GCS test mode)";
        bool scannedByDaemon = false;
        var gcs = TryGetCachedGcsClients();
        if (gcs is not null)
        {
            var client = gcs.Value.Client;
            Google.Apis.Storage.v1.Data.Object meta;
            try
            {
                meta = await client.GetObjectAsync(BucketName, file.ObjectKey, cancellationToken: ct);
            }
            catch (Google.GoogleApiException ex) when (ex.HttpStatusCode == System.Net.HttpStatusCode.NotFound)
            {
                throw new InvalidOperationException("Uploaded object was not found in Google Cloud Storage. Complete the signed PUT upload before activating the file.");
            }

            long actualBytes = (long)(meta.Size ?? 0UL);
            if (actualBytes <= 0 || actualBytes > MaxUploadSizeBytes)
            {
                try { await client.DeleteObjectAsync(BucketName, file.ObjectKey, cancellationToken: ct); } catch { /* best-effort */ }
                file.Status = "Rejected";
                await _db.SaveChangesAsync(ct);
                throw new InvalidOperationException("Uploaded object violates the 50 MB size policy and was removed.");
            }

            file.SizeBytes = actualBytes;

            // Range-download the first 4 KB from GCS to enforce magic-byte file signature on pre-signed uploads!
            using var headerStream = new MemoryStream(4096);
            await client.DownloadObjectAsync(
                BucketName,
                file.ObjectKey,
                headerStream,
                new DownloadObjectOptions { Range = new RangeHeaderValue(0, Math.Min(actualBytes - 1, 4095)) },
                ct);
            ValidateFileSignatureMagicBytes(headerStream.GetBuffer().AsSpan(0, (int)headerStream.Length), file.ContentType, file.OriginalFileName);
            scanNote = $"Verified GCS object size ({actualBytes} B) and magic-byte signature in gs://{BucketName}/{file.ObjectKey}.";
        }

        if (!string.IsNullOrWhiteSpace(sha256Checksum) &&
            (sha256Checksum.Trim().Length != 64 || !sha256Checksum.Trim().All(Uri.IsHexDigit)))
        {
            throw new InvalidOperationException("Provided SHA-256 checksum must be a 64-character hexadecimal string.");
        }

        file.ChecksumSha256 = string.IsNullOrWhiteSpace(sha256Checksum)
            ? _tokens.ComputeSha256(file.ObjectKey)
            : sha256Checksum.Trim().ToLowerInvariant();
        file.Status = "Active";
        file.PublicOrSignedPath = file.IsPublic
            ? $"https://storage.googleapis.com/{BucketName}/{file.ObjectKey}"
            : null;

        _db.FileProcessingJobs.Add(new FileProcessingJob
        {
            StoredFileId = file.Id,
            JobType = scannedByDaemon ? "ClamAvMalwareAndMagicByteScan" : "GcsMagicByteAndSizeVerification",
            Status = "Completed",
            ResultNotes = scanNote
        });

        _audit.EnqueueOutboxEvent(EventRoutingKeys.DocumentUploaded, file.Id, file.OrganisationId, file.UploadedByUserId);
        await _db.SaveChangesAsync(ct);
        return file;
    }

    public async Task<string> GenerateAuthorisedReadUrlAsync(StoredFile file, Guid accessorUserId, CancellationToken ct = default)
    {
        int expiryMins = Math.Clamp(_config.GetValue("GoogleCloudStorage:SignedUrlExpiryMinutes", 15), 5, 60);
        var expires = DateTime.UtcNow.AddMinutes(expiryMins);

        _db.FileAccessRecords.Add(new FileAccessRecord
        {
            StoredFileId = file.Id,
            AccessedByUserId = accessorUserId,
            AccessType = file.IsPublic ? "PublicOrSignedReadUrl" : "PrivateSignedReadUrl",
            ExpiresAtUtc = expires
        });
        await _db.SaveChangesAsync(ct);

        var gcs = TryGetCachedGcsClients();
        if (gcs is not null)
        {
            var reqTemplate = UrlSigner.RequestTemplate
                .FromBucket(BucketName)
                .WithObjectName(file.ObjectKey)
                .WithHttpMethod(HttpMethod.Get);

            return await gcs.Value.Signer.SignAsync(
                reqTemplate,
                UrlSigner.Options.FromDuration(TimeSpan.FromMinutes(expiryMins)),
                ct);
        }

        if (file.IsPublic)
            return file.PublicOrSignedPath ?? $"/api/v1/files/{file.Id}/public";

        long expUnix = new DateTimeOffset(expires).ToUnixTimeSeconds();
        string sig = ComputeKeyedSignature($"get:{file.Id}:{accessorUserId}:{expUnix}");
        return $"/api/v1/files/{file.Id}/private?exp={expUnix}&sig={sig[..32]}";
    }

    public static string? TryExtractBucketObjectKey(string? rawKeyOrUrl, string bucketName)
    {
        if (string.IsNullOrWhiteSpace(rawKeyOrUrl))
            return null;

        string trimmed = rawKeyOrUrl.Trim();
        if (!trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            return trimmed;
        }

        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri))
            return null;

        // Path-style GCS URL: https://storage.googleapis.com/{bucket}/{objectKey}?X-Goog-...
        if (uri.Host.Equals("storage.googleapis.com", StringComparison.OrdinalIgnoreCase) ||
            uri.Host.Equals("storage.cloud.google.com", StringComparison.OrdinalIgnoreCase))
        {
            string path = uri.AbsolutePath.TrimStart('/');
            string expectedPrefix = $"{bucketName}/";
            if (path.StartsWith(expectedPrefix, StringComparison.OrdinalIgnoreCase))
            {
                string decoded = Uri.UnescapeDataString(path[expectedPrefix.Length..]);
                return string.IsNullOrWhiteSpace(decoded) ? null : decoded;
            }
            return null;
        }

        // Virtual-hosted GCS URL: https://{bucket}.storage.googleapis.com/{objectKey}?X-Goog-...
        if (uri.Host.Equals($"{bucketName}.storage.googleapis.com", StringComparison.OrdinalIgnoreCase))
        {
            string decoded = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/'));
            return string.IsNullOrWhiteSpace(decoded) ? null : decoded;
        }

        // Non-GCS external URL (e.g. Unsplash placeholder)
        return null;
    }

    public async Task<string> SignObjectReadUrlAsync(string objectKey, int expiryMinutes = 60, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(objectKey)) return string.Empty;
        if (objectKey.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            objectKey.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            if (objectKey.Contains("X-Goog-Signature=", StringComparison.OrdinalIgnoreCase))
                return objectKey;

            string? extracted = TryExtractBucketObjectKey(objectKey, BucketName);
            if (string.IsNullOrWhiteSpace(extracted))
                return objectKey;
            objectKey = extracted;
        }

        var gcs = TryGetCachedGcsClients();
        if (gcs is null)
            return $"https://storage.googleapis.com/{BucketName}/{objectKey}";

        var reqTemplate = UrlSigner.RequestTemplate
            .FromBucket(BucketName)
            .WithObjectName(objectKey)
            .WithHttpMethod(HttpMethod.Get);

        return await gcs.Value.Signer.SignAsync(
            reqTemplate,
            UrlSigner.Options.FromDuration(TimeSpan.FromMinutes(Math.Clamp(expiryMinutes, 5, 240))),
            ct);
    }

    private static bool IsSafeScopedDeletionPrefix(string prefix)
    {
        if (string.IsNullOrWhiteSpace(prefix) || !prefix.EndsWith('/') || prefix.Contains("..", StringComparison.Ordinal))
            return false;

        var segments = prefix.Trim('/').Split('/', StringSplitOptions.RemoveEmptyEntries);
        // Require at least 4 segments for organisation entity sweeps: organisations/{orgId}/{properties|apartments}/{entityId}/
        if (segments.Length >= 4 &&
            string.Equals(segments[0], "organisations", StringComparison.Ordinal) &&
            segments[1].Length >= 32 &&
            segments[3].Length >= 32)
        {
            return true;
        }

        return false;
    }

    public async Task<int> DeleteObjectsAsync(
        IEnumerable<string> objectKeys,
        IEnumerable<Guid>? deletedUserIds = null,
        CancellationToken ct = default)
    {
        var gcs = TryGetCachedGcsClients();
        if (gcs is null) return 0;

        var client = gcs.Value.Client;
        int deletedCount = 0;
        var exactKeys = new HashSet<string>(StringComparer.Ordinal);
        var prefixesToSweep = new HashSet<string>(StringComparer.Ordinal);

        foreach (var raw in objectKeys ?? Array.Empty<string>())
        {
            string? resolved = TryExtractBucketObjectKey(raw, BucketName);
            if (string.IsNullOrWhiteSpace(resolved) || resolved.Contains("..", StringComparison.Ordinal))
                continue;

            if (resolved.EndsWith('/'))
            {
                if (IsSafeScopedDeletionPrefix(resolved))
                {
                    prefixesToSweep.Add(resolved);
                }
                else
                {
                    _logger.LogWarning("Blocked unsafe root or cross-tenant GCS deletion prefix '{Prefix}'.", resolved);
                }
            }
            else
            {
                exactKeys.Add(resolved);
            }
        }

        if (deletedUserIds is not null)
        {
            foreach (var uid in deletedUserIds.Distinct())
            {
                if (uid != Guid.Empty)
                    prefixesToSweep.Add($"personal/{uid:N}/");
            }
        }

        foreach (var prefix in prefixesToSweep)
        {
            try
            {
                await foreach (var obj in client.ListObjectsAsync(BucketName, prefix).WithCancellation(ct))
                {
                    if (!string.IsNullOrWhiteSpace(obj.Name))
                        exactKeys.Add(obj.Name);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Unable to list GCS prefix '{Prefix}' during object deletion.", prefix);
            }
        }

        foreach (var objectKey in exactKeys)
        {
            try
            {
                await client.DeleteObjectAsync(BucketName, objectKey, cancellationToken: ct);
                deletedCount++;
            }
            catch (Google.GoogleApiException ex) when (ex.HttpStatusCode == System.Net.HttpStatusCode.NotFound)
            {
                // Object already absent in bucket
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Warning deleting GCS object '{ObjectKey}'.", objectKey);
            }
        }

        return deletedCount;
    }

    public async Task<object> GetStorageOverviewAsync(CancellationToken ct = default)
    {
        var gcs = TryGetCachedGcsClients();
        var folders = new List<string>();
        int objectCount = 0;
        long totalBytes = 0;

        if (gcs is not null)
        {
            var client = gcs.Value.Client;
            await foreach (var obj in client.ListObjectsAsync(BucketName, null).WithCancellation(ct))
            {
                if (obj.Name.EndsWith('/'))
                {
                    folders.Add(obj.Name);
                }
                else
                {
                    objectCount++;
                    totalBytes += (long)(obj.Size ?? 0UL);
                }
            }
        }

        return new
        {
            Provider = "GoogleCloudStorage",
            ProjectId,
            BucketName,
            Connected = gcs is not null,
            FolderCount = folders.Count,
            FileObjectCount = objectCount,
            TotalStoredBytes = totalBytes,
            Folders = folders.OrderBy(f => f, StringComparer.Ordinal).ToList()
        };
    }
}
