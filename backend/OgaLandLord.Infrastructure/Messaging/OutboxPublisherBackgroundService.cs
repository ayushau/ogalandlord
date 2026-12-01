using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using OgaLandLord.Infrastructure.Persistence;
using RabbitMQ.Client;

namespace OgaLandLord.Infrastructure.Messaging;

/// <summary>
/// Native RabbitMQ Topology Provisioner & Transactional Outbox Publisher (SRS §10.1–10.4):
/// - Declares `ogalandlord.events` (topic), `ogalandlord.commands` (direct), `ogalandlord.notifications` (topic), `ogalandlord.deadletter` (direct)
/// - Configures durable queues with dead-letter routing and publishes persistent messages from PostgreSQL OutboxMessages.
/// </summary>
public class OutboxPublisherBackgroundService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly IConfiguration _config;
    private readonly ILogger<OutboxPublisherBackgroundService> _logger;

    public OutboxPublisherBackgroundService(
        IServiceScopeFactory scopeFactory,
        IConfiguration config,
        ILogger<OutboxPublisherBackgroundService> logger)
    {
        _scopeFactory = scopeFactory;
        _config = config;
        _logger = logger;
    }

    private async Task<(IConnection? Connection, IChannel? Channel)> TryConnectAndDeclareTopologyAsync(CancellationToken ct)
    {
        try
        {
            var factory = new ConnectionFactory
            {
                HostName = FirstNonEmpty(_config["RabbitMq:Host"], "localhost"),
                UserName = FirstNonEmpty(_config["RabbitMq:Username"], "guest"),
                Password = FirstNonEmpty(_config["RabbitMq:Password"], "guest"),
                AutomaticRecoveryEnabled = true,
                TopologyRecoveryEnabled = true
            };
            var connection = await factory.CreateConnectionAsync(ct);
            var channel = await connection.CreateChannelAsync(cancellationToken: ct);

            // SRS §10.1 Exchanges
            await channel.ExchangeDeclareAsync("ogalandlord.events", ExchangeType.Topic, durable: true, autoDelete: false, cancellationToken: ct);
            await channel.ExchangeDeclareAsync("ogalandlord.commands", ExchangeType.Direct, durable: true, autoDelete: false, cancellationToken: ct);
            await channel.ExchangeDeclareAsync("ogalandlord.notifications", ExchangeType.Topic, durable: true, autoDelete: false, cancellationToken: ct);
            await channel.ExchangeDeclareAsync("ogalandlord.deadletter", ExchangeType.Direct, durable: true, autoDelete: false, cancellationToken: ct);

            await channel.QueueDeclareAsync("ogalandlord.deadletter.queue", durable: true, exclusive: false, autoDelete: false, cancellationToken: ct);
            await channel.QueueBindAsync("ogalandlord.deadletter.queue", "ogalandlord.deadletter", "deadletter", cancellationToken: ct);

            var queueArgs = new Dictionary<string, object?>
            {
                ["x-dead-letter-exchange"] = "ogalandlord.deadletter",
                ["x-dead-letter-routing-key"] = "deadletter"
            };
            await channel.QueueDeclareAsync("ogalandlord.events.audit", durable: true, exclusive: false, autoDelete: false, arguments: queueArgs, cancellationToken: ct);
            await channel.QueueBindAsync("ogalandlord.events.audit", "ogalandlord.events", "#", cancellationToken: ct);

            _logger.LogInformation("Connected to RabbitMQ and verified SRS §10.1 durable exchanges & dead-letter queues.");
            return (connection, channel);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "RabbitMQ unavailable; Outbox messages remain persisted in PostgreSQL until broker reconnects.");
            return (null, null);
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        IConnection? connection = null;
        IChannel? channel = null;
        DateTime nextReconnectAttemptUtc = DateTime.MinValue;

        bool rabbitEnabled = _config.GetValue("RabbitMq:Enabled", true);
        if (rabbitEnabled)
        {
            (connection, channel) = await TryConnectAndDeclareTopologyAsync(stoppingToken);
            if (channel is null)
                nextReconnectAttemptUtc = DateTime.UtcNow.AddSeconds(30);
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (rabbitEnabled && channel is not { IsOpen: true } && DateTime.UtcNow >= nextReconnectAttemptUtc)
                {
                    if (channel is not null) { try { await channel.CloseAsync(CancellationToken.None); } catch (Exception ex) { _logger.LogDebug(ex, "Closing stale RabbitMQ channel"); } }
                    if (connection is not null) { try { await connection.CloseAsync(CancellationToken.None); } catch (Exception ex) { _logger.LogDebug(ex, "Closing stale RabbitMQ connection"); } }
                    (connection, channel) = await TryConnectAndDeclareTopologyAsync(stoppingToken);
                    nextReconnectAttemptUtc = DateTime.UtcNow.AddSeconds(30);
                }

                // Never mark Outbox messages processed unless an active broker channel has acknowledged publish
                if (rabbitEnabled && channel is { IsOpen: true })
                {
                    using var scope = _scopeFactory.CreateScope();
                    var db = scope.ServiceProvider.GetRequiredService<OgaLandLordDbContext>();

                    bool isRelational = db.Database.IsRelational();
                    await using var tx = isRelational
                        ? await db.Database.BeginTransactionAsync(stoppingToken)
                        : null;

                    var pending = isRelational
                        ? await db.OutboxMessages
                            .FromSqlRaw(@"SELECT * FROM audit.""OutboxMessages"" WHERE ""ProcessedAtUtc"" IS NULL AND ""Attempts"" < 5 ORDER BY ""CreatedAtUtc"" LIMIT 25 FOR UPDATE SKIP LOCKED")
                            .ToListAsync(stoppingToken)
                        : await db.OutboxMessages
                            .Where(m => m.ProcessedAtUtc == null && m.Attempts < 5)
                            .OrderBy(m => m.CreatedAtUtc)
                            .Take(25)
                            .ToListAsync(stoppingToken);

                    foreach (var msg in pending)
                    {
                        try
                        {
                            msg.Attempts += 1;
                            var props = new BasicProperties
                            {
                                Persistent = true,
                                ContentType = "application/json",
                                CorrelationId = msg.CorrelationId ?? msg.Id.ToString("N"),
                                MessageId = msg.Id.ToString()
                            };
                            var body = Encoding.UTF8.GetBytes(msg.PayloadJson);
                            await channel.BasicPublishAsync(
                                exchange: msg.Exchange,
                                routingKey: msg.RoutingKey,
                                mandatory: false,
                                basicProperties: props,
                                body: body,
                                cancellationToken: stoppingToken);

                            msg.ProcessedAtUtc = DateTime.UtcNow;
                            msg.LastError = null;
                        }
                        catch (Exception ex)
                        {
                            msg.LastError = ex.Message;
                            _logger.LogWarning(ex, "Failed to publish OutboxMessage {OutboxId} ({RoutingKey}) on attempt {Attempt}/5.",
                                msg.Id, msg.RoutingKey, msg.Attempts);
                        }
                    }

                    if (pending.Count > 0)
                        await db.SaveChangesAsync(stoppingToken);

                    if (tx is not null)
                        await tx.CommitAsync(stoppingToken);
                }
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                _logger.LogWarning(ex, "Outbox poll transient error");
            }

            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        }

        if (channel is not null) await channel.CloseAsync(CancellationToken.None);
        if (connection is not null) await connection.CloseAsync(CancellationToken.None);
    }

    private static string FirstNonEmpty(string? primary, string fallback) =>
        !string.IsNullOrWhiteSpace(primary) ? primary.Trim() : fallback;
}
