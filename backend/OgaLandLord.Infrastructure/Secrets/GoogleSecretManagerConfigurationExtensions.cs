using Microsoft.Extensions.Configuration;

namespace OgaLandLord.Infrastructure.Secrets;

public sealed class GoogleSecretManagerConfigurationSource : IConfigurationSource
{
    public required IConfiguration BootstrapConfiguration { get; init; }
    public string? EnvironmentName { get; init; }
    public HttpMessageHandler? CustomHttpHandler { get; init; }
    public IGoogleSecretTokenProvider? CustomTokenProvider { get; init; }

    public IConfigurationProvider Build(IConfigurationBuilder builder) =>
        new GoogleSecretManagerConfigurationProvider(this);
}

public sealed class GoogleSecretManagerConfigurationProvider : ConfigurationProvider
{
    private readonly GoogleSecretManagerConfigurationSource _source;

    public GoogleSecretManagerConfigurationProvider(GoogleSecretManagerConfigurationSource source)
    {
        _source = source;
    }

    public override void Load()
    {
        LoadAsync().GetAwaiter().GetResult();
    }

    private async Task LoadAsync()
    {
        if (string.Equals(_source.EnvironmentName, "Testing", StringComparison.OrdinalIgnoreCase))
            return;

        bool enabled = _source.BootstrapConfiguration.GetValue("GoogleSecretManager:Enabled", true);
        if (!enabled)
            return;

        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(12));
        using var http = _source.CustomHttpHandler is not null
            ? new HttpClient(_source.CustomHttpHandler, disposeHandler: false) { Timeout = TimeSpan.FromSeconds(10) }
            : new HttpClient { Timeout = TimeSpan.FromSeconds(10) };

        var client = new GoogleSecretManagerClient(http, _source.BootstrapConfiguration, _source.CustomTokenProvider);
        int ttlSeconds = Math.Clamp(_source.BootstrapConfiguration.GetValue("GoogleSecretManager:CacheTtlSeconds", 300), 15, 3600);

        // Optional one-time auto-sync from local gitignored appsettings.Development.json -> Google Secret Manager
        bool autoSync = _source.BootstrapConfiguration.GetValue("GoogleSecretManager:AutoSyncLocalSecretsOnStartup", true);
        if (autoSync && string.Equals(_source.EnvironmentName, "Development", StringComparison.OrdinalIgnoreCase))
        {
            var vault = new GoogleSecretManagerVaultService(client, _source.BootstrapConfiguration);
            var health = await vault.InspectHealthAsync(cts.Token);
            if (health.Connected && health.HasIamAccess)
            {
                bool anyMissingInGsmWithLocal = health.Secrets.Any(s => !s.ExistsInGoogleSecretManager && s.HasLocalFallbackValue);
                if (anyMissingInGsmWithLocal)
                {
                    await vault.SyncLocalSecretsToGoogleSecretManagerAsync(scrubLocalDevelopmentFiles: true, cts.Token);
                }
            }
        }

        // Respect an explicit DB connection string configured in appsettings / appsettings.{Env}.json first;
        // only fall back to Google Secret Manager when ConnectionStrings:Postgres is missing, empty, or a placeholder.
        string? configuredPostgres = _source.BootstrapConfiguration["ConnectionStrings:Postgres"];
        bool hasAppsettingsPostgres = !string.IsNullOrWhiteSpace(configuredPostgres)
            && !configuredPostgres.Trim().StartsWith("gcp-secret://", StringComparison.OrdinalIgnoreCase)
            && !configuredPostgres.Contains("CHANGE_ME", StringComparison.OrdinalIgnoreCase)
            && !configuredPostgres.Contains("YOUR_PG", StringComparison.OrdinalIgnoreCase);

        // Load all latest secret versions in parallel with bounded concurrency
        using var gate = new SemaphoreSlim(8, 8);
        var fetched = new System.Collections.Concurrent.ConcurrentDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        bool permissionDenied = false;

        var tasks = GoogleSecretCatalog.All.Select(async descriptor =>
        {
            if (hasAppsettingsPostgres &&
                string.Equals(descriptor.ConfigKey, "ConnectionStrings:Postgres", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            await gate.WaitAsync(cts.Token);
            try
            {
                var outcome = await client.AccessLatestSecretAsync(descriptor.SecretId, cts.Token);
                if (outcome.PermissionDenied)
                {
                    permissionDenied = true;
                    return;
                }

                if (outcome.Found && !string.IsNullOrWhiteSpace(outcome.Value))
                {
                    fetched[descriptor.ConfigKey] = outcome.Value;
                    GoogleSecretManagerVaultService.SeedSharedCache(descriptor.SecretId, outcome.Value, ttlSeconds);
                }
            }
            catch
            {
                // Individual secret unavailable; continue loading remaining secrets
            }
            finally
            {
                gate.Release();
            }
        });

        try
        {
            await Task.WhenAll(tasks);
        }
        catch
        {
            // Bounded startup timeout reached; apply all secrets loaded so far
        }

        if (permissionDenied)
        {
            Console.Error.WriteLine(
                $"[GoogleSecretManager] WARNING: {GoogleSecretManagerClient.BuildIamRemediationMessage(client.ProjectId, client.ServiceAccountEmail, null)}");
        }

        var dict = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        foreach (var kv in fetched)
        {
            dict[kv.Key] = kv.Value;
        }
        Data = dict;
    }
}

public static class GoogleSecretManagerConfigurationExtensions
{
    public static IConfigurationBuilder AddGoogleSecretManager(
        this IConfigurationBuilder configurationBuilder,
        string? environmentName = null,
        HttpMessageHandler? customHttpHandler = null,
        IGoogleSecretTokenProvider? customTokenProvider = null)
    {
        IConfiguration bootstrap = configurationBuilder is IConfiguration existing
            ? existing
            : configurationBuilder.Build();

        return configurationBuilder.Add(new GoogleSecretManagerConfigurationSource
        {
            BootstrapConfiguration = bootstrap,
            EnvironmentName = environmentName,
            CustomHttpHandler = customHttpHandler,
            CustomTokenProvider = customTokenProvider
        });
    }
}
