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
        if (!string.IsNullOrWhiteSpace(redisConn) && IsRedisEndpointReachable(redisConn))
        {
            services.AddStackExchangeRedisCache(opts =>
            {
                opts.Configuration = redisConn;
                opts.InstanceName = "ogalandlord:";
            });
        }
        else
        {
            services.AddDistributedMemoryCache();
        }

        services.AddSingleton<ITokenService, JwtAndPkceTokenService>();
        services.AddSingleton<IPasswordHasher, BcryptPasswordHasher>();
        services.AddScoped<IEmailService, SmtpTemplatedEmailService>();
        services.AddScoped<IAuditService, AuditAndOutboxService>();
        services.AddScoped<INotificationService, NotificationDispatchService>();
        services.AddScoped<IFileStorageService, GoogleCloudFileStorageService>();
        services.AddHttpClient<IPaymentGatewayService, PaystackFlutterwaveGatewayService>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(30);
            c.MaxResponseContentBufferSize = 2 * 1024 * 1024;
        });
        services.AddHttpClient<IOandaExchangeRateService, OandaExchangeRateService>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(25);
            c.MaxResponseContentBufferSize = 6 * 1024 * 1024;
        });

        services.AddScoped<IPropertyListingConnector, InternalMarketplaceConnector>();
        services.AddScoped<IPropertyListingConnector, AuthorisedPartnerFeedConnector>();
        services.AddHttpClient<ILiveConnectorWebScraperService, LiveConnectorWebScraperService>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(95);
            c.MaxResponseContentBufferSize = 8 * 1024 * 1024;
        });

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

    private static bool IsRedisEndpointReachable(string redisConfig)
    {
        try
        {
            string firstPart = redisConfig.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)[0];
            var hostPort = firstPart.Split(':', 2);
            string host = hostPort[0];
            int port = hostPort.Length == 2 && int.TryParse(hostPort[1], out int p) ? p : 6379;

            using var tcp = new System.Net.Sockets.TcpClient();
            var connectTask = tcp.ConnectAsync(host, port);
            return connectTask.Wait(TimeSpan.FromMilliseconds(200)) && tcp.Connected;
        }
        catch
        {
            return false;
        }
    }
}
