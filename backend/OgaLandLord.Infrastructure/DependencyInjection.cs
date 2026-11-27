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
using OgaLandLord.Infrastructure.Services;

namespace OgaLandLord.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddOgaLandLordInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration,
        bool includeHangfireAndBus = true)
    {
        var connString = configuration.GetConnectionString("Postgres")
                         ?? "Host=localhost;Port=5432;Database=ogalandlord;Username=postgres;Password=password;Include Error Detail=true";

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
        services.AddHttpClient<IPaymentGatewayService, PaystackFlutterwaveGatewayService>();
        services.AddHttpClient<IOandaExchangeRateService, OandaExchangeRateService>();

        services.AddScoped<IPropertyListingConnector, InternalMarketplaceConnector>();
        services.AddScoped<IPropertyListingConnector, AuthorisedPartnerFeedConnector>();
        services.AddHttpClient<ILiveConnectorWebScraperService, LiveConnectorWebScraperService>();

        services.AddScoped<DeterministicValuationEngine>();
        services.AddScoped<TenancyDomainService>();
        services.AddScoped<RentalFinanceService>();
        services.AddScoped<HouseHuntingDiscoveryService>();
        services.AddHttpClient<GroundedAIOrchestrator>();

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
}
