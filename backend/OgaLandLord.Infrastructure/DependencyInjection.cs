using Hangfire;
using Hangfire.PostgreSql;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.AI;
using OgaLandLord.Application.Modules.Finance;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Application.Modules.Tenancies;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Infrastructure.Connectors;
using OgaLandLord.Infrastructure.Messaging;
using OgaLandLord.Infrastructure.Persistence;
using OgaLandLord.Infrastructure.Secrets;
using OgaLandLord.Infrastructure.Services;

namespace OgaLandLord.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddOgaLandLordInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration,
        bool includeHangfireAndBus = true)
    {
        var connString = configuration.GetConnectionString("Postgres");
        if (string.IsNullOrWhiteSpace(connString))
        {
            connString = "Host=localhost;Port=5432;Database=ogalandlord;Username=postgres";
        }

        connString = ApplyConnectionPoolDefaults(connString, configuration);

        services.Configure<GoogleSecretManagerOptions>(configuration.GetSection(GoogleSecretManagerOptions.SectionName));
        services.AddSingleton<IGoogleSecretTokenProvider, DefaultGoogleCredentialTokenProvider>();
        services.AddHttpClient<GoogleSecretManagerClient>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(15);
            c.MaxResponseContentBufferSize = 1024 * 1024;
        });
        services.AddScoped<ISecretVaultService, GoogleSecretManagerVaultService>();

        services.AddScoped<RlsSessionCommandInterceptor>();

        services.AddDbContext<OgaLandLordDbContext>((sp, opts) =>
        {
            opts.UseNpgsql(connString, npgsql =>
            {
                npgsql.MigrationsHistoryTable("__EFMigrationsHistory", "audit");
            });
            opts.AddInterceptors(sp.GetRequiredService<RlsSessionCommandInterceptor>());
        });

        services.AddScoped<IAppDbContext>(sp => sp.GetRequiredService<OgaLandLordDbContext>());

        var redisConn = configuration.GetConnectionString("Redis");
        if (!string.IsNullOrWhiteSpace(redisConn))
        {
            services.AddStackExchangeRedisCache(opts =>
            {
                var redisOptions = StackExchange.Redis.ConfigurationOptions.Parse(redisConn, ignoreUnknown: true);
                redisOptions.AbortOnConnectFail = false;
                redisOptions.ConnectRetry = 2;
                redisOptions.ConnectTimeout = Math.Min(redisOptions.ConnectTimeout, 500);
                redisOptions.SyncTimeout = Math.Min(redisOptions.SyncTimeout, 500);
                redisOptions.AsyncTimeout = Math.Min(redisOptions.AsyncTimeout, 500);
                opts.ConfigurationOptions = redisOptions;
                opts.InstanceName = "ogalandlord:";
            });

            // Shared multiplexer for pub/sub relays (worker → API realtime events, session revocations).
            services.AddSingleton<StackExchange.Redis.IConnectionMultiplexer>(_ =>
            {
                var muxOptions = StackExchange.Redis.ConfigurationOptions.Parse(redisConn, ignoreUnknown: true);
                muxOptions.AbortOnConnectFail = false;
                muxOptions.ConnectRetry = 3;
                muxOptions.ClientName = "ogalandlord-relay";
                return StackExchange.Redis.ConnectionMultiplexer.Connect(muxOptions);
            });
        }
        else
        {
            services.AddDistributedMemoryCache();
        }

        services.AddSingleton<ITokenService, JwtAndPkceTokenService>();
        services.AddSingleton<IPasswordHasher, BcryptPasswordHasher>();
        services.AddHttpClient("ResendEmail", c =>
        {
            c.Timeout = TimeSpan.FromSeconds(15);
            c.MaxResponseContentBufferSize = 512 * 1024;
        });
        services.AddScoped<IEmailService, SmtpTemplatedEmailService>();
        services.AddScoped<IAuditService, AuditAndOutboxService>();
        services.AddScoped<INotificationService, NotificationDispatchService>();
        services.AddHttpClient<IPushNotificationSender, ExpoPushNotificationSender>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(10);
            c.MaxResponseContentBufferSize = 1024 * 1024;
        });
        services.AddHttpClient<ISmsSender, TermiiSmsSender>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(10);
            c.MaxResponseContentBufferSize = 256 * 1024;
        });
        services.AddScoped<IFileStorageService, GoogleCloudFileStorageService>();
        services.AddScoped<PaymentEnvironmentResolver>();
        services.AddHttpClient<PaystackPaymentProvider>(c => c.Timeout = TimeSpan.FromSeconds(30));
        services.AddHttpClient<FlutterwavePaymentProvider>(c => c.Timeout = TimeSpan.FromSeconds(30));
        services.AddScoped<IPaymentProvider>(sp => sp.GetRequiredService<PaystackPaymentProvider>());
        services.AddScoped<IPaymentProvider>(sp => sp.GetRequiredService<FlutterwavePaymentProvider>());
        services.AddHttpClient<IPaymentGatewayService, PaystackFlutterwaveGatewayService>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(30);
            c.MaxResponseContentBufferSize = 2 * 1024 * 1024;
        });
        services.AddHttpClient<IOandaExchangeRateService, OandaExchangeRateService>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(25);
            c.MaxResponseContentBufferSize = 6 * 1024 * 1024;
        }).ConfigurePrimaryHttpMessageHandler(() => LiveConnectorWebScraperService.CreateSafeOutboundSocketsHandler());

        services.AddScoped<IPropertyListingConnector, InternalMarketplaceConnector>();
        services.AddScoped<IPropertyListingConnector, AuthorisedPartnerFeedConnector>();
        services.AddHttpClient<ILiveConnectorWebScraperService, LiveConnectorWebScraperService>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(95);
            c.MaxResponseContentBufferSize = 8 * 1024 * 1024;
        }).ConfigurePrimaryHttpMessageHandler(() => LiveConnectorWebScraperService.CreateSafeOutboundSocketsHandler());

        services.AddScoped<DeterministicValuationEngine>();
        services.AddScoped<TenancyDomainService>();
        services.AddScoped<RentalFinanceService>();
        services.AddScoped<HouseHuntingDiscoveryService>();
        services.AddHttpClient<GroundedAIOrchestrator>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(60);
            c.MaxResponseContentBufferSize = 4 * 1024 * 1024;
        });

        if (includeHangfireAndBus)
        {
            services.AddHangfire(cfg => cfg
                .SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
                .UseSimpleAssemblyNameTypeSerializer()
                .UseRecommendedSerializerSettings()
                .UsePostgreSqlStorage(c => c.UseNpgsqlConnection(connString), new PostgreSqlStorageOptions
                {
                    SchemaName = "hangfire",
                    PrepareSchemaIfNecessary = true
                }));

            services.AddHostedService<OutboxPublisherBackgroundService>();
        }

        return services;
    }

    /// <summary>
    /// Applies production-safe Npgsql pool defaults unless the connection string sets them explicitly.
    /// Size the pool so (API instances + worker instances) x MaxPoolSize stays below Postgres
    /// max_connections (or the PgBouncer pool) with headroom for admin/migration sessions.
    /// </summary>
    internal static string ApplyConnectionPoolDefaults(string connString, IConfiguration configuration)
    {
        var csb = new Npgsql.NpgsqlConnectionStringBuilder(connString);
        string lowered = connString.ToLowerInvariant();
        bool Has(params string[] keys) => keys.Any(k => lowered.Contains(k));

        if (!Has("maximum pool size", "max pool size", "maxpoolsize"))
            csb.MaxPoolSize = configuration.GetValue("Database:MaxPoolSize", 100);
        if (!Has("minimum pool size", "min pool size", "minpoolsize"))
            csb.MinPoolSize = configuration.GetValue("Database:MinPoolSize", 10);
        if (!Has("timeout=", "timeout ="))
            csb.Timeout = configuration.GetValue("Database:ConnectTimeoutSeconds", 15);
        if (!Has("command timeout", "commandtimeout"))
            csb.CommandTimeout = configuration.GetValue("Database:CommandTimeoutSeconds", 30);
        if (!Has("keepalive", "keep alive"))
            csb.KeepAlive = 30;
        if (!Has("connection idle lifetime", "connectionidlelifetime"))
            csb.ConnectionIdleLifetime = 120;

        return csb.ConnectionString;
    }
}
