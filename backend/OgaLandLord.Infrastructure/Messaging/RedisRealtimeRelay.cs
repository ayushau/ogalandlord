using System.Text.Json;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;
using StackExchange.Redis;

namespace OgaLandLord.Infrastructure.Messaging;

/// <summary>Redis pub/sub channels used to relay events between Workers and every API instance.</summary>
public static class RealtimeRelayChannels
{
    public const string Realtime = "ogalandlord:relay:realtime";
    public const string SessionRevocations = "ogalandlord:relay:session-revocations";

    public static RedisChannel RealtimeChannel => RedisChannel.Literal(Realtime);
    public static RedisChannel RevocationChannel => RedisChannel.Literal(SessionRevocations);

    /// <summary>Unique id of this process so publishers can ignore their own echoes.</summary>
    public static readonly string InstanceId = $"{Environment.MachineName}:{Environment.ProcessId}:{Guid.NewGuid():N}";
}

public enum RealtimeRelayKind
{
    ConversationMessage,
    Typing,
    UserNotification,
}

/// <summary>Wire format for a realtime event relayed over Redis.</summary>
public sealed record RealtimeRelayEnvelope(
    Guid MessageId,
    RealtimeRelayKind Kind,
    Guid? ConversationId,
    Guid? UserId,
    string? SenderName,
    bool IsTyping,
    JsonElement? Payload,
    string OriginInstanceId);

public sealed record SessionRevocationEnvelope(Guid UserId, DateTime RevokedAtUtc, string OriginInstanceId);

public static class RealtimeRelayJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    public static JsonElement ToElement(object payload) =>
        JsonSerializer.SerializeToElement(payload, payload.GetType(), Options);
}

/// <summary>
/// <see cref="IRealtimeMessenger"/> for processes without SignalR hubs (the Workers host).
/// Publishes events to Redis; every API instance relays them to connected SignalR clients.
/// When Redis is not configured the events are dropped with a debug log (DB/email delivery still happens).
/// </summary>
public sealed class RedisRealtimeRelayPublisher : IRealtimeMessenger
{
    private readonly IConnectionMultiplexer? _redis;
    private readonly ILogger<RedisRealtimeRelayPublisher> _logger;

    public RedisRealtimeRelayPublisher(ILogger<RedisRealtimeRelayPublisher> logger, IConnectionMultiplexer? redis = null)
    {
        _redis = redis;
        _logger = logger;
    }

    public Task BroadcastConversationMessageAsync(Guid conversationId, object messagePayload, CancellationToken ct = default) =>
        PublishAsync(new RealtimeRelayEnvelope(
            Guid.NewGuid(), RealtimeRelayKind.ConversationMessage, conversationId, null, null, false,
            RealtimeRelayJson.ToElement(messagePayload), RealtimeRelayChannels.InstanceId));

    public Task BroadcastTypingStatusAsync(Guid conversationId, Guid senderUserId, string senderName, bool isTyping, CancellationToken ct = default) =>
        PublishAsync(new RealtimeRelayEnvelope(
            Guid.NewGuid(), RealtimeRelayKind.Typing, conversationId, senderUserId, senderName, isTyping,
            null, RealtimeRelayChannels.InstanceId));

    public Task SendUserNotificationAsync(Guid userId, object notificationPayload, CancellationToken ct = default) =>
        PublishAsync(new RealtimeRelayEnvelope(
            Guid.NewGuid(), RealtimeRelayKind.UserNotification, null, userId, null, false,
            RealtimeRelayJson.ToElement(notificationPayload), RealtimeRelayChannels.InstanceId));

    private async Task PublishAsync(RealtimeRelayEnvelope envelope)
    {
        if (_redis is null)
        {
            _logger.LogDebug("Realtime relay skipped ({Kind}): Redis is not configured.", envelope.Kind);
            return;
        }

        try
        {
            string json = JsonSerializer.Serialize(envelope, RealtimeRelayJson.Options);
            await _redis.GetSubscriber().PublishAsync(RealtimeRelayChannels.RealtimeChannel, json);
        }
        catch (Exception ex)
        {
            // Realtime is best-effort; the notification is already persisted and emailed.
            _logger.LogWarning(ex, "Failed to publish realtime relay event {Kind}.", envelope.Kind);
        }
    }
}
