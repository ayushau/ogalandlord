using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Hangfire;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.IdentityModel.Tokens;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Infrastructure;
using OgaLandLord.Infrastructure.Jobs;
using OgaLandLord.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserContext, HttpUserContext>();
builder.Services.AddSingleton<IRealtimeMessenger, SignalRRealtimeMessenger>();

bool enableBackgroundHostedServices = !builder.Environment.IsEnvironment("Testing");
builder.Services.AddOgaLandLordInfrastructure(builder.Configuration, includeHangfireAndBus: enableBackgroundHostedServices);
builder.Services.AddScoped<ScheduledPlatformJobs>();

if (enableBackgroundHostedServices)
{
    builder.Services.AddHangfireServer();
}

// JWT Authentication (OAuth2/OIDC-compatible + SignalR WebSocket token support)
var jwtSecret = builder.Configuration["Jwt:SecretKey"] ?? "OgaLandLord-Super-Secure-JWT-Signing-Key-2026-Nigeria-PropTech!";
var jwtIssuer = builder.Configuration["Jwt:Issuer"] ?? "https://api.ogalandlord.ng";
var jwtAudience = builder.Configuration["Jwt:Audience"] ?? "ogalandlord-clients";

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opts =>
    {
        opts.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwtIssuer,
            ValidateAudience = true,
            ValidAudience = jwtAudience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30)
        };
        opts.Events = new JwtBearerEvents
        {
            OnMessageReceived = ctx =>
            {
                var accessToken = ctx.Request.Query["access_token"];
                if (!string.IsNullOrEmpty(accessToken) && ctx.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                {
                    ctx.Token = accessToken;
                }
                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddAuthorization();

builder.Services.AddRateLimiter(opts =>
{
    opts.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    opts.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 300,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 10
            }));
});

builder.Services.AddCors(opts =>
{
    opts.AddPolicy("OgaLandLordClients", policy =>
    {
        policy.WithOrigins(
                "http://localhost:5173",
                "http://localhost:5174",
                "http://localhost:5175",
                "http://localhost:8081",
                "http://127.0.0.1:5173",
                "http://127.0.0.1:5174")
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials();
    });
});

builder.Services.AddSignalR();

builder.Services.AddControllers()
    .AddJsonOptions(opts =>
    {
        opts.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
        opts.JsonSerializerOptions.ReferenceHandler = ReferenceHandler.IgnoreCycles;
    });

builder.Services.AddOpenApi();

var app = builder.Build();

app.UseMiddleware<CorrelationAndExceptionMiddleware>();
app.UseCors("OgaLandLordClients");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapOpenApi();
app.MapGet("/api/v1/health", () => Results.Ok(new
{
    Product = "OgaLandLord API",
    Version = "2.0.0",
    Status = "Healthy",
    TimestampUtc = DateTime.UtcNow
}));

app.MapControllers();
app.MapHub<CommunicationsHub>("/hubs/communications");

// Controlled Startup Database Initialisation & Seed (Skipped in isolated unit tests; toggled via AutoMigrateAndSeedOnStartup in production)
if (enableBackgroundHostedServices && app.Configuration.GetValue("Database:AutoInitialiseOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<OgaLandLordDbContext>();
    var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();
    var valEngine = scope.ServiceProvider.GetRequiredService<DeterministicValuationEngine>();
    await OgaLandLordDataSeeder.InitialiseAndSeedAsync(db, hasher, valEngine);

    var fileStorage = scope.ServiceProvider.GetRequiredService<IFileStorageService>();
    await fileStorage.EnsureBucketFoldersProvisionedAsync();

    try
    {
        var oandaFx = scope.ServiceProvider.GetRequiredService<IOandaExchangeRateService>();
        await oandaFx.SyncDailyUsdToNgnRateAsync(force: false);
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "Initial OANDA daily USD→NGN rate sync skipped during startup.");
    }

    var recurringJobs = scope.ServiceProvider.GetRequiredService<IRecurringJobManager>();
    recurringJobs.AddOrUpdate<ScheduledPlatformJobs>(
        "daily-oanda-usd-ngn-rate-sync",
        j => j.SyncDailyOandaExchangeRateAsync(),
        Cron.Daily(0, 15));

    recurringJobs.AddOrUpdate<ScheduledPlatformJobs>(
        "daily-house-hunting-discovery",
        j => j.RunDailyHouseHuntingDiscoveryAsync(),
        Cron.Daily(6, 0));

    recurringJobs.AddOrUpdate<ScheduledPlatformJobs>(
        "hourly-rent-and-expiry-checks",
        j => j.RunRentAndExpiryChecksAsync(),
        Cron.Hourly());
}

app.Run();

public partial class Program { }
