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

    public bool IsPlatformAdmin => Roles.Contains(SystemRole.PlatformAdministrator) || Roles.Contains(SystemRole.SupportAdministrator);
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
}

public class SignalRRealtimeMessenger : IRealtimeMessenger
{
    private readonly IHubContext<CommunicationsHub> _hub;

    public SignalRRealtimeMessenger(IHubContext<CommunicationsHub> hub)
    {
        _hub = hub;
    }

    public Task BroadcastConversationMessageAsync(Guid conversationId, object messagePayload, CancellationToken ct = default) =>
        _hub.Clients.Group($"conv:{conversationId}").SendAsync("ReceiveMessage", messagePayload, ct);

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

    public async Task InvokeAsync(HttpContext context)
    {
        string correlationId = context.Request.Headers["X-Correlation-Id"].FirstOrDefault() ?? Guid.NewGuid().ToString("N");
        context.Items["CorrelationId"] = correlationId;
        context.Response.Headers["X-Correlation-Id"] = correlationId;

        try
        {
            await _next(context);
        }
        catch (UnauthorizedAccessException ex)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new ApiEnvelope<object>(false, null, ex.Message, "FORBIDDEN", correlationId));
        }
        catch (InvalidOperationException ex)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsJsonAsync(new ApiEnvelope<object>(false, null, ex.Message, "DOMAIN_VALIDATION_ERROR", correlationId));
        }
        catch (KeyNotFoundException ex)
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            await context.Response.WriteAsJsonAsync(new ApiEnvelope<object>(false, null, ex.Message, "NOT_FOUND", correlationId));
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unhandled API error (CorrelationId={CorrelationId})", correlationId);
            context.Response.StatusCode = StatusCodes.Status500InternalServerError;
            await context.Response.WriteAsJsonAsync(new ApiEnvelope<object>(false, null, "An unexpected server error occurred.", "INTERNAL_ERROR", correlationId));
        }
    }
}
