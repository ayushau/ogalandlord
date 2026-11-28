using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Hangfire;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.IdentityModel.Tokens;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.Tenancies;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Infrastructure;
using OgaLandLord.Infrastructure.Jobs;
using OgaLandLord.Infrastructure.Persistence;
using OgaLandLord.Infrastructure.Secrets;

var builder = WebApplication.CreateBuilder(args);
builder.Configuration.AddGoogleSecretManager(builder.Environment.EnvironmentName);

builder.Services.Configure<ForwardedHeadersOptions>(opts =>
{
    opts.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
});

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserContext, HttpUserContext>();
builder.Services.AddSingleton<IRealtimeMessenger, SignalRRealtimeMessenger>();

bool enableBackgroundHostedServices = !builder.Environment.IsEnvironment("Testing");
builder.Services.AddOgaLandLordInfrastructure(builder.Configuration, includeHangfireAndBus: enableBackgroundHostedServices);
builder.Services.AddScoped<ScheduledPlatformJobs>();

if (enableBackgroundHostedServices && builder.Configuration.GetValue("Hangfire:RunServerInApi", true))
{
    builder.Services.AddHangfireServer();
}

// JWT Authentication (OAuth2/OIDC-compatible + SignalR WebSocket token support)
const string DefaultDevJwtSecret = "OgaLandLord-Super-Secure-JWT-Signing-Key-2026-Nigeria-PropTech!";
var configuredJwtSecret = builder.Configuration["Jwt:SecretKey"];
if (builder.Environment.IsProduction() &&
    (string.IsNullOrWhiteSpace(configuredJwtSecret) ||
     configuredJwtSecret == DefaultDevJwtSecret ||
     configuredJwtSecret.Length < 32))
{
    throw new InvalidOperationException(
        "CRITICAL SECURITY CONFIGURATION ERROR: A strong non-default 'Jwt:SecretKey' (>= 32 characters) must be provided via environment variables or secret manager in Production.");
}

var jwtSecret = string.IsNullOrWhiteSpace(configuredJwtSecret) ? DefaultDevJwtSecret : configuredJwtSecret;
var jwtIssuer = !string.IsNullOrWhiteSpace(builder.Configuration["Jwt:Issuer"])
    ? builder.Configuration["Jwt:Issuer"]!
    : "https://api.ogalandlord.ng";
var jwtAudience = !string.IsNullOrWhiteSpace(builder.Configuration["Jwt:Audience"])
    ? builder.Configuration["Jwt:Audience"]!
    : "ogalandlord-clients";

var configuredShareKey = builder.Configuration["Security:ShareSigningKey"];
TenancyDomainService.ConfigureShareSigningKey(!string.IsNullOrWhiteSpace(configuredShareKey) ? configuredShareKey : jwtSecret);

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

    opts.AddPolicy("auth-strict", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: $"auth:{httpContext.Connection.RemoteIpAddress?.ToString() ?? "local"}",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = builder.Environment.IsEnvironment("Testing") ? 200 : 15,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    opts.AddPolicy("expensive-public", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: $"pub:{httpContext.Connection.RemoteIpAddress?.ToString() ?? "local"}",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = builder.Environment.IsEnvironment("Testing") ? 200 : 30,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 2
            }));
});

var configuredOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>();
var allowedOrigins = (configuredOrigins is { Length: > 0 } ? configuredOrigins : new[]
{
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:5175",
    "http://localhost:8081",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174"
});

builder.Services.AddCors(opts =>
{
    opts.AddPolicy("OgaLandLordClients", policy =>
    {
        policy.WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials();
    });
});

builder.Services.AddResponseCompression(opts =>
{
    opts.EnableForHttps = true;
    opts.Providers.Add<BrotliCompressionProvider>();
    opts.Providers.Add<GzipCompressionProvider>();
    opts.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(["application/json"]);
});

builder.Services.AddSignalR();

builder.Services.AddControllers()
    .ConfigureApiBehaviorOptions(opts =>
    {
        opts.InvalidModelStateResponseFactory = actionContext =>
        {
            var correlationId = actionContext.HttpContext.Items["CorrelationId"]?.ToString();
            var fieldErrors = actionContext.ModelState
                .Where(kvp => kvp.Value is { Errors.Count: > 0 })
                .SelectMany(kvp =>
                {
                    string field = string.IsNullOrWhiteSpace(kvp.Key) ? "Input" : kvp.Key.TrimStart('$', '.');
                    return kvp.Value!.Errors.Select(err =>
                    {
                        string msg = !string.IsNullOrWhiteSpace(err.ErrorMessage)
                            ? err.ErrorMessage.Trim()
                            : "Invalid value supplied.";
                        return msg.Contains(field, StringComparison.OrdinalIgnoreCase)
                            ? msg
                            : $"{field}: {msg}";
                    });
                })
                .Distinct()
                .ToList();

            string summary = fieldErrors.Count > 0
                ? $"Please correct the following input error(s): {string.Join(" ", fieldErrors)}"
                : "One or more submitted fields are missing or invalid. Please review your input and try again.";

            return new Microsoft.AspNetCore.Mvc.BadRequestObjectResult(
                new OgaLandLord.Contracts.Common.ApiEnvelope<object>(
                    false,
                    null,
                    summary,
                    "VALIDATION_ERROR",
                    correlationId));
        };
    })
    .AddJsonOptions(opts =>
    {
        opts.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
        opts.JsonSerializerOptions.ReferenceHandler = ReferenceHandler.IgnoreCycles;
    });

builder.Services.AddOpenApi();

var app = builder.Build();

if (args.Contains("--migrate-secrets-to-gsm", StringComparer.OrdinalIgnoreCase))
{
    using var migrationScope = app.Services.CreateScope();
    var vault = migrationScope.ServiceProvider.GetRequiredService<ISecretVaultService>();
    var migrationResult = await vault.SyncLocalSecretsToGoogleSecretManagerAsync(scrubLocalDevelopmentFiles: true);
    Console.WriteLine($"[GoogleSecretManager] Succeeded={migrationResult.Succeeded} | Project={migrationResult.ProjectId} | Uploaded={migrationResult.UploadedOrVerifiedCount} | ScrubbedLocalDevFiles={migrationResult.ScrubbedLocalDevelopmentFiles}");
    Console.WriteLine($"[GoogleSecretManager] {migrationResult.Message}");
    if (migrationResult.UploadedSecretIds.Count > 0)
        Console.WriteLine($"[GoogleSecretManager] Secret IDs: {string.Join(", ", migrationResult.UploadedSecretIds)}");
    if (!string.IsNullOrWhiteSpace(migrationResult.ErrorDetails))
        Console.Error.WriteLine($"[GoogleSecretManager] Error: {migrationResult.ErrorDetails}");
    Environment.ExitCode = migrationResult.Succeeded ? 0 : 2;
    return;
}

app.UseForwardedHeaders();
if (app.Environment.IsProduction())
{
    app.UseHsts();
}

app.UseMiddleware<CorrelationAndExceptionMiddleware>();
app.UseResponseCompression();
app.UseCors("OgaLandLordClients");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

if (!app.Environment.IsProduction())
{
    app.MapOpenApi();
}

app.MapGet("/api/v1/health", () => Results.Ok(new
{
    Product = "OgaLandLord API",
    Version = "2.0.0",
    Status = "Healthy",
    TimestampUtc = DateTime.UtcNow
}));

app.MapGet("/api/v1/health/ready", async (OgaLandLordDbContext db, CancellationToken ct) =>
{
    bool dbOk;
    try
    {
        dbOk = await db.Database.CanConnectAsync(ct);
    }
    catch
    {
        dbOk = false;
    }

    var payload = new
    {
        Product = "OgaLandLord API",
        Version = "2.0.0",
        Status = dbOk ? "Healthy" : "Degraded",
        DatabaseConnected = dbOk,
        TimestampUtc = DateTime.UtcNow
    };

    return dbOk ? Results.Ok(payload) : Results.Json(payload, statusCode: StatusCodes.Status503ServiceUnavailable);
});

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

    recurringJobs.AddOrUpdate<ScheduledPlatformJobs>(
        "minutely-unanswered-chat-email-check",
        j => j.DispatchUnansweredChatEmailsAsync(null, CancellationToken.None),
        Cron.Minutely());
}

app.Run();

public partial class Program { }
