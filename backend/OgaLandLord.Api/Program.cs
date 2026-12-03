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

// Pre-warm the thread pool so sudden bursts (thousands of concurrent users) do not wait on
// the default one-thread-per-500ms injection rate.
int minWorkerThreads = builder.Configuration.GetValue("Performance:MinWorkerThreads", 200);
int minIoThreads = builder.Configuration.GetValue("Performance:MinIoThreads", 200);
ThreadPool.GetMinThreads(out int curWorker, out int curIo);
ThreadPool.SetMinThreads(Math.Max(curWorker, minWorkerThreads), Math.Max(curIo, minIoThreads));

builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.AddServerHeader = false;
    kestrel.Limits.MaxRequestBodySize = 55L * 1024 * 1024; // 55 MB hard ceiling (50 MB max file + multipart framing)
    kestrel.Limits.KeepAliveTimeout = TimeSpan.FromMinutes(2);
    kestrel.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(30);
});

builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(form =>
{
    form.MultipartBodyLengthLimit = 55L * 1024 * 1024;
    form.ValueLengthLimit = 4 * 1024 * 1024;
    form.MultipartHeadersLengthLimit = 32 * 1024;
});

builder.Services.Configure<ForwardedHeadersOptions>(opts =>
{
    opts.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    opts.ForwardLimit = builder.Configuration.GetValue("Networking:ForwardLimit", 1);

    var knownProxies = builder.Configuration.GetSection("Networking:KnownProxies").Get<string[]>();
    if (knownProxies is { Length: > 0 })
    {
        foreach (var proxy in knownProxies)
        {
            if (System.Net.IPAddress.TryParse(proxy, out var ip))
                opts.KnownProxies.Add(ip);
        }
    }

    var knownNetworks = builder.Configuration.GetSection("Networking:KnownNetworks").Get<string[]>();
    if (knownNetworks is { Length: > 0 })
    {
        foreach (var cidr in knownNetworks)
        {
            var parts = cidr.Split('/', 2);
            if (parts.Length == 2 &&
                System.Net.IPAddress.TryParse(parts[0], out var prefixIp) &&
                int.TryParse(parts[1], out int prefixLen))
            {
                opts.KnownIPNetworks.Add(new System.Net.IPNetwork(prefixIp, prefixLen));
            }
        }
    }
});

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserContext, HttpUserContext>();
builder.Services.AddSingleton<IRealtimeMessenger, SignalRRealtimeMessenger>();
// Relays worker-originated realtime events and cross-instance session revocations (Redis pub/sub).
builder.Services.AddHostedService<RealtimeRelaySubscriberService>();

bool initOnlyMode = args.Contains("--init-only", StringComparer.OrdinalIgnoreCase);
bool enableBackgroundHostedServices = !builder.Environment.IsEnvironment("Testing") && !initOnlyMode;
builder.Services.AddOgaLandLordInfrastructure(builder.Configuration, includeHangfireAndBus: !builder.Environment.IsEnvironment("Testing"));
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
            },
            OnTokenValidated = async ctx =>
            {
                var db = ctx.HttpContext.RequestServices.GetRequiredService<IAppDbContext>();
                var (isValid, denialReason) = await AuthSessionSecurityTracker.ValidateActivePrincipalAsync(
                    db, ctx.Principal, ctx.HttpContext.RequestAborted);
                if (!isValid)
                {
                    ctx.Fail(denialReason ?? "Session invalidated or account suspended.");
                }
            }
        };
    });

builder.Services.AddAuthorization();

// Rate limiting: per-user / per-IP fairness + per-instance in-flight ceiling + strict named policies.
builder.Services.AddOgaLandLordRateLimiting(builder.Configuration, builder.Environment);

// OpenTelemetry traces + metrics (OTLP / Prometheus) and dependency health checks.
builder.Services.AddOgaLandLordObservability(builder.Configuration, builder.Environment);

// Short-lived output cache for anonymous public reference data (plans, lookups, runtime mode).
// The default policy never caches requests carrying Authorization headers or responses that set cookies.
builder.Services.AddOutputCache(opts =>
{
    opts.AddPolicy(PublicCachePolicies.PublicReference, b => b
        .Expire(TimeSpan.FromSeconds(builder.Configuration.GetValue("Performance:PublicCacheSeconds", 60)))
        .SetVaryByQuery("*")
        .Tag(PublicCachePolicies.PublicReference));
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

var signalR = builder.Services.AddSignalR(hub =>
{
    hub.KeepAliveInterval = TimeSpan.FromSeconds(20);
    hub.ClientTimeoutInterval = TimeSpan.FromSeconds(60);
    hub.MaximumReceiveMessageSize = 64 * 1024;
});

// Redis backplane so realtime chat/notifications reach users connected to any API instance.
// Only attach Redis backplane when the configured Redis endpoint is actually reachable so
// single-server deployments without Redis never stall 5,000ms on every SignalR broadcast.
var signalRRedis = builder.Configuration.GetConnectionString("Redis");
if (!string.IsNullOrWhiteSpace(signalRRedis) &&
    builder.Configuration.GetValue("SignalR:UseRedisBackplane", true))
{
    bool redisReachable = false;
    try
    {
        var probeOpts = StackExchange.Redis.ConfigurationOptions.Parse(signalRRedis, ignoreUnknown: true);
        if (probeOpts.EndPoints.Count > 0 && probeOpts.EndPoints[0] is System.Net.DnsEndPoint dnsEp)
        {
            using var tcp = new System.Net.Sockets.TcpClient();
            using var probeCts = new CancellationTokenSource(TimeSpan.FromMilliseconds(400));
            await tcp.ConnectAsync(dnsEp.Host, dnsEp.Port, probeCts.Token);
            redisReachable = tcp.Connected;
        }
        else if (probeOpts.EndPoints.Count > 0 && probeOpts.EndPoints[0] is System.Net.IPEndPoint ipEp)
        {
            using var tcp = new System.Net.Sockets.TcpClient();
            using var probeCts = new CancellationTokenSource(TimeSpan.FromMilliseconds(400));
            await tcp.ConnectAsync(ipEp.Address, ipEp.Port, probeCts.Token);
            redisReachable = tcp.Connected;
        }
    }
    catch
    {
        redisReachable = false;
    }

    if (redisReachable)
    {
        signalR.AddStackExchangeRedis(signalRRedis, redis =>
        {
            redis.Configuration.ChannelPrefix = StackExchange.Redis.RedisChannel.Literal("ogalandlord-signalr");
            redis.Configuration.AbortOnConnectFail = false;
            redis.Configuration.ConnectTimeout = 1000;
            redis.Configuration.SyncTimeout = 1000;
            redis.Configuration.AsyncTimeout = 1000;
        });
    }
}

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
    if (app.Configuration.GetValue("Networking:EnforceHttpsRedirection", false))
    {
        app.UseHttpsRedirection();
    }
}

app.UseMiddleware<CorrelationAndExceptionMiddleware>();
app.UseResponseCompression();
app.UseCors("OgaLandLordClients");
// Authentication runs before the limiter so authenticated traffic is partitioned per user
// (not per shared carrier NAT IP). Anonymous traffic is still limited per IP.
app.UseAuthentication();
app.UseRateLimiter();
app.UseOutputCache();
// Any successful admin mutation (plans, AI-credit pricing, lookups) evicts cached public reference data
// on this instance immediately; other instances refresh within Performance:PublicCacheSeconds.
app.Use(async (ctx, next) =>
{
    await next();
    if (!HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method) &&
        ctx.Request.Path.StartsWithSegments("/api/v1/admin") && ctx.Response.StatusCode < 400)
    {
        var store = ctx.RequestServices.GetRequiredService<Microsoft.AspNetCore.OutputCaching.IOutputCacheStore>();
        await store.EvictByTagAsync(PublicCachePolicies.PublicReference, CancellationToken.None);
    }
});
app.UseAuthorization();

if (!app.Environment.IsProduction())
{
    app.MapOpenApi();
}

app.MapGet("/api/v1/health", () => Results.Ok(new
{
    Product = "Oga-Landlord API",
    Version = "2.0.0",
    Status = "Healthy",
    TimestampUtc = DateTime.UtcNow
}));

// Android App Links & iOS Universal Links verification manifests for secure mobile payment return
app.MapGet("/.well-known/assetlinks.json", (IConfiguration cfg) =>
{
    string pkg = cfg["Mobile:AndroidPackageName"] ?? "ng.ogalandlord.mobile";
    string sha256 = cfg["Mobile:AndroidCertSha256"] ?? "FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C";
    return Results.Json(new[]
    {
        new
        {
            relation = new[] { "delegate_permission/common.handle_all_urls" },
            target = new
            {
                @namespace = "android_app",
                package_name = pkg,
                sha256_cert_fingerprints = new[] { sha256 }
            }
        }
    });
});

app.MapGet("/.well-known/apple-app-site-association", (IConfiguration cfg) =>
{
    string appId = cfg["Mobile:IosAppId"] ?? "TEAMID.ng.ogalandlord.mobile";
    return Results.Json(new
    {
        applinks = new
        {
            apps = Array.Empty<string>(),
            details = new[]
            {
                new
                {
                    appID = appId,
                    paths = new[] { "/payment-callback*", "/api/v1/payments/mobile-return*" }
                }
            }
        }
    });
});

// Liveness/readiness (PostgreSQL, Redis, RabbitMQ) + Prometheus /metrics
app.MapOgaLandLordObservability();

app.MapControllers();
app.MapHub<CommunicationsHub>("/hubs/communications");

// Controlled Startup Database Initialisation & Seed (Skipped in isolated unit tests; toggled via AutoInitialiseOnStartup in production, or forced via --init-only Cloud Run release job)
if ((enableBackgroundHostedServices && app.Configuration.GetValue("Database:AutoInitialiseOnStartup", true)) || initOnlyMode)
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<OgaLandLordDbContext>();
    var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();
    var valEngine = scope.ServiceProvider.GetRequiredService<DeterministicValuationEngine>();
    await OgaLandLordDataSeeder.InitialiseAndSeedAsync(
        db,
        hasher,
        valEngine,
        seedDemoPersonas: !app.Environment.IsProduction(),
        bootstrapAdminEmail: app.Configuration["BootstrapAdmin:Email"],
        bootstrapAdminPassword: app.Configuration["BootstrapAdmin:Password"]);

    if (app.Configuration.GetValue("GoogleCloudStorage:ProvisionBucketFoldersOnStartup", false))
    {
        var fileStorage = scope.ServiceProvider.GetRequiredService<IFileStorageService>();
        await fileStorage.EnsureBucketFoldersProvisionedAsync();
    }

    try
    {
        var oandaFx = scope.ServiceProvider.GetRequiredService<IOandaExchangeRateService>();
        await oandaFx.SyncDailyUsdToNgnRateAsync(force: false);
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "Initial OANDA daily USD→NGN rate sync skipped during startup.");
    }
}

// Recurring jobs are registered independently of DB auto-initialisation (which must run on only one
// instance when scaled out). AddOrUpdate is idempotent, so every API instance can safely call it.
if ((enableBackgroundHostedServices && app.Configuration.GetValue("Hangfire:RegisterRecurringJobs", true)) || initOnlyMode)
{
    using var jobScope = app.Services.CreateScope();
    var recurringJobs = jobScope.ServiceProvider.GetRequiredService<IRecurringJobManager>();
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

    recurringJobs.AddOrUpdate<ScheduledPlatformJobs>(
        "daily-abandoned-upload-cleanup",
        j => j.CleanupAbandonedPendingUploadsAsync(CancellationToken.None),
        Cron.Daily(2, 30));
}

if (initOnlyMode)
{
    app.Logger.LogInformation("Database migrations, seed, and recurring Hangfire jobs completed (--init-only). Exiting.");
    return;
}

app.Run();

public partial class Program { }
