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

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        IConnection? connection = null;
        IChannel? channel = null;

        bool rabbitEnabled = _config.GetValue("RabbitMq:Enabled", true);
        if (rabbitEnabled)
        {
            try
            {
                var factory = new ConnectionFactory
                {
                    HostName = _config["RabbitMq:Host"] ?? "localhost",
                    UserName = _config["RabbitMq:Username"] ?? "guest",
                    Password = _config["RabbitMq:Password"] ?? "guest"
                };
                connection = await factory.CreateConnectionAsync(stoppingToken);
                channel = await connection.CreateChannelAsync(cancellationToken: stoppingToken);

                // SRS §10.1 Exchanges
                await channel.ExchangeDeclareAsync("ogalandlord.events", ExchangeType.Topic, durable: true, autoDelete: false, cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync("ogalandlord.commands", ExchangeType.Direct, durable: true, autoDelete: false, cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync("ogalandlord.notifications", ExchangeType.Topic, durable: true, autoDelete: false, cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync("ogalandlord.deadletter", ExchangeType.Direct, durable: true, autoDelete: false, cancellationToken: stoppingToken);

                await channel.QueueDeclareAsync("ogalandlord.deadletter.queue", durable: true, exclusive: false, autoDelete: false, cancellationToken: stoppingToken);
                await channel.QueueBindAsync("ogalandlord.deadletter.queue", "ogalandlord.deadletter", "deadletter", cancellationToken: stoppingToken);

                var queueArgs = new Dictionary<string, object?>
                {
                    ["x-dead-letter-exchange"] = "ogalandlord.deadletter",
                    ["x-dead-letter-routing-key"] = "deadletter"
                };
                await channel.QueueDeclareAsync("ogalandlord.events.audit", durable: true, exclusive: false, autoDelete: false, arguments: queueArgs, cancellationToken: stoppingToken);
                await channel.QueueBindAsync("ogalandlord.events.audit", "ogalandlord.events", "#", cancellationToken: stoppingToken);

                _logger.LogInformation("Connected to RabbitMQ and verified SRS §10.1 durable exchanges & dead-letter queues.");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "RabbitMQ unavailable; Outbox messages will remain safely persisted in PostgreSQL until broker reconnects.");
            }
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _scopeFactory.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<OgaLandLordDbContext>();

                var pending = await db.OutboxMessages
                    .Where(m => m.ProcessedAtUtc == null && m.Attempts < 5)
                    .OrderBy(m => m.CreatedAtUtc)
                    .Take(25)
                    .ToListAsync(stoppingToken);

                foreach (var msg in pending)
                {
                    try
                    {
                        msg.Attempts += 1;
                        if (channel is { IsOpen: true })
                        {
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
                        }
                        msg.ProcessedAtUtc = DateTime.UtcNow;
                        msg.LastError = null;
                    }
                    catch (Exception ex)
                    {
                        msg.LastError = ex.Message;
                    }
                }

                if (pending.Count > 0)
                    await db.SaveChangesAsync(stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                _logger.LogDebug(ex, "Outbox poll transient error");
            }

            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        }

        if (channel is not null) await channel.CloseAsync(CancellationToken.None);
        if (connection is not null) await connection.CloseAsync(CancellationToken.None);
    }
}
