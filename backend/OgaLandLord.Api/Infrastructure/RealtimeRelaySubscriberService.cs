using System.Text.Json;
using OgaLandLord.Application.Common;
using OgaLandLord.Infrastructure.Messaging;
using StackExchange.Redis;

namespace OgaLandLord.Api.Infrastructure;

/// <summary>
/// Subscribes every API instance to the Redis relay channels:
/// <list type="bullet">
/// <item>Realtime events published by the Workers host are forwarded to SignalR clients
/// (the SignalR Redis backplane then fans them out to whichever instance holds each connection).</item>
/// <item>Session revocations from any instance clear this instance's session-validation cache immediately.</item>
/// </list>
/// No-op when Redis is not configured (single-instance development).
/// </summary>
public sealed class RealtimeRelaySubscriberService : BackgroundService
{
    private readonly IServiceProvider _services;
    private readonly ILogger<RealtimeRelaySubscriberService> _logger;

    public RealtimeRelaySubscriberService(IServiceProvider services, ILogger<RealtimeRelaySubscriberService> logger)
    {
        _services = services;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var redis = _services.GetService<IConnectionMultiplexer>();
        if (redis is null)
        {
            _logger.LogInformation("Realtime relay disabled: Redis is not configured (single-instance mode).");
            return;
        }

        var messenger = _services.GetRequiredService<IRealtimeMessenger>();
        var subscriber = redis.GetSubscriber();

        AuthSessionSecurityTracker.RevocationPublisher = userId =>
        {
            var msg = JsonSerializer.Serialize(
                new SessionRevocationEnvelope(userId, DateTime.UtcNow, RealtimeRelayChannels.InstanceId),
                RealtimeRelayJson.Options);
            _ = subscriber.PublishAsync(RealtimeRelayChannels.RevocationChannel, msg, CommandFlags.FireAndForget);
        };

        await subscriber.SubscribeAsync(RealtimeRelayChannels.RevocationChannel, (_, value) =>
        {
            try
            {
                var env = JsonSerializer.Deserialize<SessionRevocationEnvelope>(value.ToString(), RealtimeRelayJson.Options);
                if (env is not null && env.OriginInstanceId != RealtimeRelayChannels.InstanceId)
                    AuthSessionSecurityTracker.InvalidateUserLocal(env.UserId);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Ignoring malformed session revocation relay message.");
            }
        });

        await subscriber.SubscribeAsync(RealtimeRelayChannels.RealtimeChannel, (channel, value) =>
        {
            Task dispatch = DispatchAsync(messenger, value.ToString(), stoppingToken);
        });

        _logger.LogInformation("Realtime relay subscribed to Redis channels.");

        try
        {
            await Task.Delay(Timeout.Infinite, stoppingToken);
        }
        catch (OperationCanceledException)
        {
            // shutting down
        }
        finally
        {
            AuthSessionSecurityTracker.RevocationPublisher = null;
            await subscriber.UnsubscribeAsync(RealtimeRelayChannels.RealtimeChannel);
            await subscriber.UnsubscribeAsync(RealtimeRelayChannels.RevocationChannel);
        }
    }

    private async Task DispatchAsync(IRealtimeMessenger messenger, string json, CancellationToken ct)
    {
        try
        {
            var env = JsonSerializer.Deserialize<RealtimeRelayEnvelope>(json, RealtimeRelayJson.Options);
            if (env is null)
                return;

            // Each API instance receives the message; to avoid N duplicate SignalR sends, only one instance
            // should forward it. The SignalR backplane already fans out a single send to all instances, so we
            // elect the forwarder with a short Redis lock keyed by the message id.
            var redis = _services.GetRequiredService<IConnectionMultiplexer>();
            string dedupeKey = $"ogalandlord:relay:dedupe:{env.MessageId:N}";
            bool won = await redis.GetDatabase().StringSetAsync(dedupeKey, RealtimeRelayChannels.InstanceId, TimeSpan.FromSeconds(30), When.NotExists);
            if (!won)
                return;

            switch (env.Kind)
            {
                case RealtimeRelayKind.ConversationMessage when env.ConversationId.HasValue && env.Payload.HasValue:
                    await messenger.BroadcastConversationMessageAsync(env.ConversationId.Value, env.Payload.Value, ct);
                    break;
                case RealtimeRelayKind.Typing when env.ConversationId.HasValue && env.UserId.HasValue:
                    await messenger.BroadcastTypingStatusAsync(env.ConversationId.Value, env.UserId.Value, env.SenderName ?? string.Empty, env.IsTyping, ct);
                    break;
                case RealtimeRelayKind.UserNotification when env.UserId.HasValue && env.Payload.HasValue:
                    await messenger.SendUserNotificationAsync(env.UserId.Value, env.Payload.Value, ct);
                    break;
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to relay realtime event to SignalR clients.");
        }
    }
}
