using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Domain.Common;

namespace OgaLandLord.Api.Infrastructure;

public class HttpUserContext : ICurrentUserContext
{
    private readonly IHttpContextAccessor _httpContextAccessor;

    public HttpUserContext(IHttpContextAccessor httpContextAccessor)
    {
        _httpContextAccessor = httpContextAccessor;
    }

    private HttpContext? Ctx => _httpContextAccessor.HttpContext;

    public Guid? UserId
    {
        get
        {
            var sub = Ctx?.User?.FindFirstValue(ClaimTypes.NameIdentifier) ?? Ctx?.User?.FindFirstValue("sub");
            return Guid.TryParse(sub, out var id) ? id : null;
        }
    }

    public string? Email => Ctx?.User?.FindFirstValue(ClaimTypes.Email) ?? Ctx?.User?.FindFirstValue("email");

    public Guid? ActiveOrganisationId
    {
        get
        {
            var headerOrg = Ctx?.Request.Headers["X-Organisation-Id"].FirstOrDefault();
            if (Guid.TryParse(headerOrg, out var hId)) return hId;

            var claimOrg = Ctx?.User?.FindFirstValue("org_id");
            return Guid.TryParse(claimOrg, out var cId) ? cId : null;
        }
    }

    public string CorrelationId =>
        Ctx?.Items["CorrelationId"]?.ToString()
        ?? Ctx?.Request.Headers["X-Correlation-Id"].FirstOrDefault()
        ?? Guid.NewGuid().ToString("N");

    public string? IpAddress => Ctx?.Connection.RemoteIpAddress?.ToString();

    public IReadOnlyList<SystemRole> Roles
    {
        get
        {
            var roleClaims = Ctx?.User?.FindAll(ClaimTypes.Role).Select(c => c.Value) ?? Enumerable.Empty<string>();
            var parsed = new List<SystemRole>();
            foreach (var r in roleClaims)
            {
                if (Enum.TryParse<SystemRole>(r, true, out var sr))
                    parsed.Add(sr);
            }
            return parsed;
        }
    }

    public bool IsAuthenticated => Ctx?.User?.Identity?.IsAuthenticated == true;

    public bool IsPlatformAdmin => Roles.Contains(SystemRole.PlatformAdministrator);

    public bool IsSupportAdmin => Roles.Contains(SystemRole.SupportAdministrator);

    public bool IsAdminOrSupport => IsPlatformAdmin || IsSupportAdmin;
}

public static class OrgAccessGuard
{
    public static async Task<Guid> RequireOrgMembershipAsync(
        IAppDbContext db,
        ICurrentUserContext user,
        Guid? requestedOrgId = null,
        CancellationToken ct = default)
    {
        if (!user.UserId.HasValue)
            throw new UnauthorizedAccessException("Authentication required.");

        if (user.IsPlatformAdmin && requestedOrgId.HasValue)
            return requestedOrgId.Value;

        var targetOrgId = requestedOrgId ?? user.ActiveOrganisationId;

        if (targetOrgId.HasValue)
        {
            bool member = await db.UserOrganisationMemberships.AsNoTracking()
                .AnyAsync(m => m.UserId == user.UserId.Value && m.OrganisationId == targetOrgId.Value && m.IsActive, ct);

            if (!member)
                throw new UnauthorizedAccessException("Access denied: You are not an active member of this organisation.");

            return targetOrgId.Value;
        }

        var fallbackOrg = await db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.UserId == user.UserId.Value && m.IsActive)
            .Select(m => (Guid?)m.OrganisationId)
            .FirstOrDefaultAsync(ct);

        if (!fallbackOrg.HasValue)
            throw new UnauthorizedAccessException("No active landlord or property management organisation found on your account.");

        return fallbackOrg.Value;
    }
}

[Authorize]
public class CommunicationsHub : Hub
{
    private readonly IAppDbContext _db;

    public CommunicationsHub(IAppDbContext db)
    {
        _db = db;
    }

    public override async Task OnConnectedAsync()
    {
        var sub = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier) ?? Context.User?.FindFirstValue("sub");
        if (Guid.TryParse(sub, out var userId))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"user:{userId}");
        }
        await base.OnConnectedAsync();
    }

    public async Task JoinConversation(Guid conversationId)
    {
        var sub = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier) ?? Context.User?.FindFirstValue("sub");
        if (!Guid.TryParse(sub, out var userId))
            throw new HubException("Unauthenticated.");

        // SRS FR-COM-007: Enforce conversation membership authorisation
        bool isMember = await _db.ConversationMembers.AsNoTracking()
            .AnyAsync(m => m.ConversationId == conversationId && m.UserId == userId && !m.IsBlocked);

        if (!isMember)
            throw new HubException("Not authorised to join this conversation.");

        await Groups.AddToGroupAsync(Context.ConnectionId, $"conv:{conversationId}");
    }

    public async Task SendTyping(Guid conversationId, string? senderName, bool isTyping)
    {
        var sub = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier) ?? Context.User?.FindFirstValue("sub");
        if (!Guid.TryParse(sub, out var userId))
            return;

        var members = await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.ConversationId == conversationId && !m.IsBlocked)
            .Select(m => m.UserId)
            .ToListAsync();

        if (!members.Contains(userId))
            return;

        string resolvedName = !string.IsNullOrWhiteSpace(senderName)
            ? senderName.Trim()
            : (Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Participant");

        var targetGroups = members
            .Where(id => id != userId)
            .Select(id => $"user:{id}")
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var payload = new
        {
            ConversationId = conversationId,
            SenderUserId = userId,
            SenderName = resolvedName,
            IsTyping = isTyping,
            TimestampUtc = DateTime.UtcNow
        };

        var tasks = new List<Task>
        {
            Clients.OthersInGroup($"conv:{conversationId}").SendAsync("UserTyping", payload)
        };
        if (targetGroups.Count > 0)
        {
            tasks.Add(Clients.Groups(targetGroups).SendAsync("UserTyping", payload));
        }

        await Task.WhenAll(tasks);
    }
}

public class SignalRRealtimeMessenger : IRealtimeMessenger
{
    private readonly IHubContext<CommunicationsHub> _hub;
    private readonly IServiceScopeFactory _scopeFactory;

    public SignalRRealtimeMessenger(IHubContext<CommunicationsHub> hub, IServiceScopeFactory scopeFactory)
    {
        _hub = hub;
        _scopeFactory = scopeFactory;
    }

    public async Task BroadcastConversationMessageAsync(Guid conversationId, object messagePayload, CancellationToken ct = default)
    {
        var targetGroups = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            $"conv:{conversationId}"
        };

        try
        {
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<IAppDbContext>();
            var memberIds = await db.ConversationMembers.AsNoTracking()
                .Where(m => m.ConversationId == conversationId && !m.IsBlocked)
                .Select(m => m.UserId)
                .ToListAsync(ct);

            foreach (var uid in memberIds)
            {
                targetGroups.Add($"user:{uid}");
            }
        }
        catch
        {
            // Fallback to conversation group if scope lookup fails
        }

        var clients = _hub.Clients.Groups(targetGroups.ToList());
        await Task.WhenAll(
            clients.SendAsync("ReceiveConversationMessage", messagePayload, ct),
            clients.SendAsync("ReceiveMessage", messagePayload, ct));
    }

    public async Task BroadcastTypingStatusAsync(
        Guid conversationId,
        Guid senderUserId,
        string senderName,
        bool isTyping,
        CancellationToken ct = default)
    {
        var targetGroups = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            $"conv:{conversationId}"
        };

        try
        {
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<IAppDbContext>();
            var memberIds = await db.ConversationMembers.AsNoTracking()
                .Where(m => m.ConversationId == conversationId && !m.IsBlocked && m.UserId != senderUserId)
                .Select(m => m.UserId)
                .ToListAsync(ct);

            foreach (var uid in memberIds)
            {
                targetGroups.Add($"user:{uid}");
            }
        }
        catch
        {
            // Fallback to conversation group
        }

        var payload = new
        {
            ConversationId = conversationId,
            SenderUserId = senderUserId,
            SenderName = senderName,
            IsTyping = isTyping,
            TimestampUtc = DateTime.UtcNow
        };

        await _hub.Clients.Groups(targetGroups.ToList()).SendAsync("UserTyping", payload, ct);
    }

    public Task SendUserNotificationAsync(Guid userId, object notificationPayload, CancellationToken ct = default) =>
        _hub.Clients.Group($"user:{userId}").SendAsync("ReceiveNotification", notificationPayload, ct);
}

public class CorrelationAndExceptionMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<CorrelationAndExceptionMiddleware> _logger;

    public CorrelationAndExceptionMiddleware(RequestDelegate next, ILogger<CorrelationAndExceptionMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    private static string SanitiseCorrelationId(string? incoming)
    {
        if (string.IsNullOrWhiteSpace(incoming))
            return Guid.NewGuid().ToString("N");

        var trimmed = incoming.Trim();
        if (trimmed.Length > 64)
            trimmed = trimmed[..64];

        foreach (char c in trimmed)
        {
            if (!char.IsLetterOrDigit(c) && c != '-' && c != '_')
                return Guid.NewGuid().ToString("N");
        }

        return trimmed;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        string correlationId = SanitiseCorrelationId(context.Request.Headers["X-Correlation-Id"].FirstOrDefault());
        context.Items["CorrelationId"] = correlationId;
        context.Response.Headers["X-Correlation-Id"] = correlationId;

        // Baseline OWASP HTTP security headers
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        context.Response.Headers["X-Frame-Options"] = "DENY";
        context.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        context.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(self)";
        context.Response.Headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";

        var sw = System.Diagnostics.Stopwatch.StartNew();

        try
        {
            await _next(context);
            sw.Stop();
            if (sw.ElapsedMilliseconds >= 500)
            {
                _logger.LogWarning(
                    "Slow HTTP request {Method} {Path} responded {StatusCode} in {ElapsedMs}ms (CorrelationId={CorrelationId})",
                    context.Request.Method,
                    context.Request.Path.Value,
                    context.Response.StatusCode,
                    sw.ElapsedMilliseconds,
                    correlationId);
            }
        }
        catch (UnauthorizedAccessException ex)
        {
            sw.Stop();
            _logger.LogWarning(
                "Authorisation denied on {Method} {Path}: {Reason} (CorrelationId={CorrelationId}, Ip={Ip})",
                context.Request.Method,
                context.Request.Path.Value,
                ex.Message,
                correlationId,
                context.Connection.RemoteIpAddress?.ToString());
            await WriteErrorEnvelopeAsync(
                context,
                StatusCodes.Status403Forbidden,
                string.IsNullOrWhiteSpace(ex.Message) ? "You do not have permission to perform this action." : ex.Message,
                "FORBIDDEN",
                correlationId);
        }
        catch (InvalidOperationException ex)
        {
            sw.Stop();
            await WriteErrorEnvelopeAsync(
                context,
                StatusCodes.Status400BadRequest,
                string.IsNullOrWhiteSpace(ex.Message) ? "The requested operation could not be completed due to a validation rule." : ex.Message,
                "DOMAIN_VALIDATION_ERROR",
                correlationId);
        }
        catch (KeyNotFoundException ex)
        {
            sw.Stop();
            await WriteErrorEnvelopeAsync(
                context,
                StatusCodes.Status404NotFound,
                string.IsNullOrWhiteSpace(ex.Message) ? "The requested record could not be found." : ex.Message,
                "NOT_FOUND",
                correlationId);
        }
        catch (BadHttpRequestException ex)
        {
            sw.Stop();
            string message = ex.StatusCode == StatusCodes.Status413PayloadTooLarge
                ? "The uploaded file or request payload exceeds the maximum allowed size (50 MB). Please choose a smaller file and try again."
                : $"Invalid request format: {CleanExceptionMessage(ex.Message, "Please check your submitted form fields and try again.")}";
            await WriteErrorEnvelopeAsync(
                context,
                ex.StatusCode is >= 400 and < 500 ? ex.StatusCode : StatusCodes.Status400BadRequest,
                message,
                "INVALID_REQUEST",
                correlationId);
        }
        catch (Exception ex) when (ex is ArgumentException or FormatException)
        {
            sw.Stop();
            string cleanMsg = CleanExceptionMessage(ex.Message, "One or more entered values have an invalid format. Please review your input and try again.");
            await WriteErrorEnvelopeAsync(
                context,
                StatusCodes.Status400BadRequest,
                cleanMsg,
                "INVALID_INPUT",
                correlationId);
        }
        catch (Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException)
        {
            sw.Stop();
            await WriteErrorEnvelopeAsync(
                context,
                StatusCodes.Status409Conflict,
                "This record was updated by another session while you were editing it. Please refresh and try again.",
                "CONCURRENCY_CONFLICT",
                correlationId);
        }
        catch (Microsoft.EntityFrameworkCore.DbUpdateException dbEx)
        {
            sw.Stop();
            _logger.LogWarning(
                dbEx,
                "Database constraint or update failure on {Method} {Path} (CorrelationId={CorrelationId})",
                context.Request.Method,
                context.Request.Path.Value,
                correlationId);
            var (statusCode, errorCode, descriptiveMessage) = DescribeDatabaseUpdateException(dbEx);
            await WriteErrorEnvelopeAsync(context, statusCode, descriptiveMessage, errorCode, correlationId);
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            sw.Stop();
            // Client disconnected; nothing to write.
        }
        catch (OperationCanceledException ex)
        {
            sw.Stop();
            _logger.LogWarning(ex, "Upstream operation timed out on {Method} {Path} (CorrelationId={CorrelationId})",
                context.Request.Method, context.Request.Path.Value, correlationId);
            await WriteErrorEnvelopeAsync(
                context,
                StatusCodes.Status504GatewayTimeout,
                "The request timed out while waiting for an external or database service. Please try again in a moment.",
                "UPSTREAM_TIMEOUT",
                correlationId);
        }
        catch (Exception ex)
        {
            sw.Stop();
            _logger.LogError(ex, "Unhandled API error on {Method} {Path} (CorrelationId={CorrelationId})",
                context.Request.Method, context.Request.Path.Value, correlationId);
            string shortRef = correlationId.Length > 8 ? correlationId[..8].ToUpperInvariant() : correlationId.ToUpperInvariant();
            string safeDetail = BuildSafeUnexpectedErrorMessage(ex, shortRef);
            await WriteErrorEnvelopeAsync(
                context,
                StatusCodes.Status500InternalServerError,
                safeDetail,
                "INTERNAL_ERROR",
                correlationId);
        }
    }

    private static async Task WriteErrorEnvelopeAsync(
        HttpContext context,
        int statusCode,
        string message,
        string errorCode,
        string correlationId)
    {
        if (context.Response.HasStarted)
            return;

        context.Response.Clear();
        context.Response.StatusCode = statusCode;
        await context.Response.WriteAsJsonAsync(
            new ApiEnvelope<object>(false, null, message, errorCode, correlationId));
    }

    private static string CleanExceptionMessage(string? raw, string fallback)
    {
        if (string.IsNullOrWhiteSpace(raw))
            return fallback;

        string cleaned = raw.Trim();
        int paramIdx = cleaned.IndexOf(" (Parameter '", StringComparison.Ordinal);
        if (paramIdx > 0)
            cleaned = cleaned[..paramIdx].Trim();

        return string.IsNullOrWhiteSpace(cleaned) ? fallback : cleaned;
    }

    public static (int StatusCode, string ErrorCode, string Message) DescribeDatabaseUpdateException(
        Microsoft.EntityFrameworkCore.DbUpdateException dbEx)
    {
        if (dbEx.InnerException is Npgsql.PostgresException pgEx)
        {
            string constraint = pgEx.ConstraintName ?? string.Empty;
            string table = pgEx.TableName ?? string.Empty;
            string column = pgEx.ColumnName ?? string.Empty;

            return pgEx.SqlState switch
            {
                "23505" => (
                    StatusCodes.Status409Conflict,
                    "DUPLICATE_RECORD",
                    DescribeUniqueConstraintViolation(constraint, table)),
                "23503" => (
                    StatusCodes.Status400BadRequest,
                    "REFERENTIAL_INTEGRITY_ERROR",
                    DescribeForeignKeyViolation(constraint, table)),
                "23502" => (
                    StatusCodes.Status400BadRequest,
                    "MISSING_REQUIRED_FIELD",
                    string.IsNullOrWhiteSpace(column)
                        ? "A required database field was left empty. Please complete all required fields and try again."
                        : $"Required field '{column}' was missing and could not be saved. Please provide a valid value and try again."),
                "22001" => (
                    StatusCodes.Status400BadRequest,
                    "VALUE_TOO_LONG",
                    "One of the entered text values exceeds the maximum allowed length. Please shorten your input and try again."),
                "22003" => (
                    StatusCodes.Status400BadRequest,
                    "NUMERIC_OUT_OF_RANGE",
                    "One of the numeric amounts entered is outside the supported range. Please check your numbers and try again."),
                _ => (
                    StatusCodes.Status400BadRequest,
                    "DATABASE_CONSTRAINT_ERROR",
                    $"Unable to save changes to {HumaniseIdentifier(table, "the database")} due to a data validation constraint. Please review your entries and try again.")
            };
        }

        return (
            StatusCodes.Status400BadRequest,
            "DATABASE_SAVE_ERROR",
            "Unable to save your changes to the database. Please verify that all required fields are valid and try again.");
    }

    private static string DescribeUniqueConstraintViolation(string constraint, string table)
    {
        string key = $"{constraint} {table}".ToLowerInvariant();
        if (key.Contains("users_email") || key.Contains("email"))
            return "An account or record with this email address already exists.";
        if (key.Contains("phonenumber") || key.Contains("phone"))
            return "An account with this phone number already exists.";
        if (key.Contains("organisations_slug"))
            return "An organisation with a matching name or URL slug already exists. Please choose a distinct name.";
        if (key.Contains("propertylistings_slug"))
            return "A marketplace listing with this title slug already exists.";
        if (key.Contains("paymentreference"))
            return "This payment reference has already been processed.";
        if (key.Contains("nigeriastates_code"))
            return "A State with this 2-letter code already exists.";
        if (key.Contains("nigeriastates_name"))
            return "A State with this name already exists.";
        if (key.Contains("nigerialgas"))
            return "A Local Government Area with this name already exists under the selected State.";
        if (key.Contains("nigerianeighbourhoods"))
            return "A Neighbourhood with this name already exists under the selected State.";
        if (key.Contains("lookupitems"))
            return "A lookup option with this key code already exists in the selected category.";
        if (key.Contains("subscriptionplans_code"))
            return "A subscription package with this package code already exists. Please enter a unique package code.";
        if (key.Contains("listingsources_code"))
            return "A data connector with this unique source code already exists.";

        return $"A duplicate record already exists in {HumaniseIdentifier(table, "this module")}. Please use a unique name, code, or identifier.";
    }

    private static string DescribeForeignKeyViolation(string constraint, string table)
    {
        string key = $"{constraint} {table}".ToLowerInvariant();
        if (key.Contains("agreements_tenancies"))
            return "Unable to link the tenancy agreement because the parent tenancy record could not be saved first.";
        if (key.Contains("tenancies_properties"))
            return "The selected property does not exist or cannot be modified because tenancies are still linked to it.";
        if (key.Contains("tenancies_units"))
            return "The selected apartment does not exist or cannot be removed while tenancies are linked to it.";
        if (key.Contains("tenancies_organisations") || key.Contains("organisationsubscriptions_organisations"))
            return "The selected landlord organisation record could not be found.";
        if (key.Contains("rentobligations_tenancies"))
            return "Unable to link rent schedule or obligation to the target tenancy record.";
        if (key.Contains("maintenancerequests_tenancies"))
            return "Unable to link the maintenance ticket because no active tenancy record was found.";

        return $"Unable to complete this action because a related record in {HumaniseIdentifier(table, "the system")} is missing or still referenced by other records.";
    }

    private static string HumaniseIdentifier(string raw, string fallback)
    {
        if (string.IsNullOrWhiteSpace(raw))
            return fallback;
        var sb = new System.Text.StringBuilder(raw.Length + 8);
        for (int i = 0; i < raw.Length; i++)
        {
            char c = raw[i];
            if (i > 0 && char.IsUpper(c) && char.IsLower(raw[i - 1]))
                sb.Append(' ');
            sb.Append(c);
        }
        return sb.ToString();
    }

    private static string BuildSafeUnexpectedErrorMessage(Exception ex, string shortRef)
    {
        if (ex is HttpRequestException)
            return $"Unable to reach a required cloud or upstream service while processing your request. Please retry shortly (Ref: {shortRef}).";
        if (ex is IOException)
            return $"File storage or document upload failed due to an I/O error. Please re-select the file and try again (Ref: {shortRef}).";
        if (ex is System.Text.Json.JsonException)
            return $"The submitted data or upstream service response contained malformed JSON (Ref: {shortRef}).";

        return $"The server encountered an unexpected error ({ex.GetType().Name}) while processing your request. Please check your entries and try again (Ref: {shortRef}).";
    }
}
