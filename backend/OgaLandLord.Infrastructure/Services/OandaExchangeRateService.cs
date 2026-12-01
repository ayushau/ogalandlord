using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Modules.Lookups;

namespace OgaLandLord.Infrastructure.Services;

/// <summary>
/// Fetches and persists the daily USD → NGN exchange rate directly from the OANDA Currency Converter web page:
/// https://www.oanda.com/currency-converter/en/?from=USD&amp;to=NGN&amp;amount=1
/// (Does NOT use any commercial/authenticated OANDA API keys or v2 API endpoints.)
/// </summary>
public class OandaExchangeRateService : IOandaExchangeRateService
{
    public const string DefaultConverterPageUrl =
        "https://www.oanda.com/currency-converter/en/?from=USD&to=NGN&amount=1";

    private const string DefaultConverterWidgetFeedBase =
        "https://public-api.corporatefxservices.com/cc-api";

    private static readonly Regex DirectHtmlRateRegex = new(
        @"1(?:\.0+)?\s*USD\s*=\s*(?<rate>[\d,]+(?:\.\d+)?)\s*NGN",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex ConverterBundleSrcRegex = new(
        @"<script[^>]+src=[""'](?<src>[^""']*mainCurrencyConverter[^""']*\.js)[""']",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex CcApiUrlInBundleRegex = new(
        @"CC_API_URL\s*:\s*[""'](?<url>https?://[^""']+)[""']",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly HttpClient _http;
    private readonly IAppDbContext _db;
    private readonly IConfiguration _config;
    private readonly ILogger<OandaExchangeRateService> _logger;

    public OandaExchangeRateService(
        HttpClient http,
        IAppDbContext db,
        IConfiguration config,
        ILogger<OandaExchangeRateService> logger)
    {
        _http = http;
        _db = db;
        _config = config;
        _logger = logger;
    }

    public async Task<OandaDailyRateResult?> SyncDailyUsdToNgnRateAsync(bool force = false, CancellationToken ct = default)
    {
        var utcNow = DateTime.UtcNow;
        var settings = await _db.PlatformRuntimeSettings
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        string converterUrl = ResolveConverterPageUrl();

        if (!force &&
            settings is not null &&
            settings.UsdToNgnExchangeRate > 0m &&
            string.Equals(settings.ExchangeRateSource, "OANDA", StringComparison.OrdinalIgnoreCase) &&
            settings.ExchangeRateLastSyncedAtUtc.HasValue &&
            settings.ExchangeRateLastSyncedAtUtc.Value.Date == utcNow.Date)
        {
            return new OandaDailyRateResult(
                settings.UsdToNgnExchangeRate,
                settings.OandaDailyBid ?? settings.UsdToNgnExchangeRate,
                settings.OandaDailyAsk ?? settings.UsdToNgnExchangeRate,
                settings.OandaRateDate ?? utcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                converterUrl,
                settings.ExchangeRateLastSyncedAtUtc.Value);
        }

        var fetched = await FetchLatestUsdToNgnRateAsync(ct);
        if (fetched is null || fetched.MidpointRate <= 0m)
        {
            return null;
        }

        if (settings is null)
        {
            settings = new PlatformRuntimeSettings
            {
                EnvironmentMode = "Development",
                ActivePaymentProvider = "Paystack",
                PaymentCallbackUrl = "http://127.0.0.1:5173/payment-callback",
                ActiveAiProvider = "OpenAI",
                ActiveAiModel = "gpt-4o-mini"
            };
            _db.PlatformRuntimeSettings.Add(settings);
        }

        settings.UsdToNgnExchangeRate = fetched.MidpointRate;
        settings.ExchangeRateSource = "OANDA";
        settings.OandaDailyBid = fetched.BidRate;
        settings.OandaDailyAsk = fetched.AskRate;
        settings.OandaRateDate = fetched.EffectiveDate;
        settings.ExchangeRateLastSyncedAtUtc = fetched.FetchedAtUtc;

        await _db.SaveChangesAsync(ct);

        _logger.LogInformation(
            "Synced daily USD→NGN rate from {ConverterUrl}: ₦{Rate}/$1 (Bid: ₦{Bid}, Ask: ₦{Ask}, Date: {EffectiveDate})",
            converterUrl, fetched.MidpointRate, fetched.BidRate, fetched.AskRate, fetched.EffectiveDate);

        return fetched;
    }

    public async Task<OandaDailyRateResult?> FetchLatestUsdToNgnRateAsync(CancellationToken ct = default)
    {
        string converterUrl = ResolveConverterPageUrl();
        var (fromCurrency, toCurrency, baseAmount) = ParseConverterQueryParams(converterUrl);

        try
        {
            // 1. Load the OANDA Currency Converter web page directly:
            //    https://www.oanda.com/currency-converter/en/?from=USD&to=NGN&amount=1
            using var pageCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            pageCts.CancelAfter(TimeSpan.FromSeconds(15));

            using var pageReq = new HttpRequestMessage(HttpMethod.Get, converterUrl);
            pageReq.Headers.Accept.ParseAdd("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
            pageReq.Headers.UserAgent.ParseAdd(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");

            using var pageResp = await _http.SendAsync(pageReq, pageCts.Token);
            if (!pageResp.IsSuccessStatusCode)
            {
                _logger.LogWarning("OANDA converter web page ({Url}) returned HTTP {StatusCode}",
                    converterUrl, (int)pageResp.StatusCode);
                return null;
            }

            string pageHtml = await ReadUtf8StringSafeAsync(pageResp.Content, pageCts.Token);

            // 2. If the converter HTML contains a server-rendered rate string (e.g. "1 USD = 1,363.49 NGN"), extract it directly
            var directMatch = DirectHtmlRateRegex.Match(pageHtml);
            if (directMatch.Success &&
                decimal.TryParse(
                    directMatch.Groups["rate"].Value.Replace(",", ""),
                    NumberStyles.Any,
                    CultureInfo.InvariantCulture,
                    out decimal directRate) &&
                directRate > 0m)
            {
                decimal unitRate = decimal.Round(directRate / (baseAmount > 0m ? baseAmount : 1m), 2);
                string todayStr = DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                return new OandaDailyRateResult(
                    unitRate,
                    unitRate,
                    unitRate,
                    todayStr,
                    converterUrl,
                    DateTime.UtcNow);
            }

            // 3. The OANDA converter page mounts a client-side React widget (mainCurrencyConverter.*.js).
            //    Discover the widget's public backing feed URL from that script (no API key) and read the exact converter rate.
            string widgetFeedBase = await ResolveWidgetFeedBaseFromPageAsync(converterUrl, pageHtml, ct);
            return await FetchConverterWidgetDailyQuoteAsync(converterUrl, widgetFeedBase, fromCurrency, toCurrency, ct);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to read daily USD→NGN exchange rate from {ConverterUrl}.", converterUrl);
            return null;
        }
    }

    private async Task<string> ResolveWidgetFeedBaseFromPageAsync(string converterUrl, string pageHtml, CancellationToken ct)
    {
        var bundleMatch = ConverterBundleSrcRegex.Match(pageHtml);
        if (!bundleMatch.Success)
            return DefaultConverterWidgetFeedBase;

        try
        {
            var pageUri = new Uri(converterUrl);
            var bundleUri = new Uri(pageUri, bundleMatch.Groups["src"].Value);
            OgaLandLord.Infrastructure.Connectors.LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl(bundleUri.ToString());
            if (!bundleUri.Host.EndsWith("oanda.com", StringComparison.OrdinalIgnoreCase))
                return DefaultConverterWidgetFeedBase;

            using var jsCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            jsCts.CancelAfter(TimeSpan.FromSeconds(10));

            using var jsReq = new HttpRequestMessage(HttpMethod.Get, bundleUri);
            jsReq.Headers.Referrer = pageUri;
            jsReq.Headers.UserAgent.ParseAdd(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");

            using var jsResp = await _http.SendAsync(jsReq, jsCts.Token);
            if (!jsResp.IsSuccessStatusCode)
                return DefaultConverterWidgetFeedBase;

            string jsText = await ReadUtf8StringSafeAsync(jsResp.Content, jsCts.Token);
            var feedMatch = CcApiUrlInBundleRegex.Match(jsText);
            if (feedMatch.Success && !string.IsNullOrWhiteSpace(feedMatch.Groups["url"].Value))
            {
                string candidateFeed = feedMatch.Groups["url"].Value.TrimEnd('/');
                if (Uri.TryCreate(candidateFeed, UriKind.Absolute, out var feedUri) &&
                    feedUri.Scheme == Uri.UriSchemeHttps &&
                    feedUri.Host.EndsWith("oanda.com", StringComparison.OrdinalIgnoreCase))
                {
                    OgaLandLord.Infrastructure.Connectors.LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl(candidateFeed);
                    return candidateFeed;
                }
            }
        }
        catch
        {
            // Fall back to the converter widget's standard public feed URL
        }

        return DefaultConverterWidgetFeedBase;
    }

    private async Task<OandaDailyRateResult?> FetchConverterWidgetDailyQuoteAsync(
        string converterUrl,
        string widgetFeedBase,
        string fromCurrency,
        string toCurrency,
        CancellationToken ct)
    {
        var utcToday = DateTime.UtcNow.Date;
        var pageUri = new Uri(converterUrl);

        // Step back up to 2 days if UTC midnight rollover has not closed today's prior daily candle yet.
        for (int dayOffset = 0; dayOffset <= 2; dayOffset++)
        {
            try
            {
                var targetEnd = utcToday.AddDays(-dayOffset);
                string startDate = targetEnd.AddDays(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                string endDate = targetEnd.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                string feedUrl =
                    $"{widgetFeedBase.TrimEnd('/')}/currencies?base={Uri.EscapeDataString(fromCurrency)}&quote={Uri.EscapeDataString(toCurrency)}&data_type=general_currency_pair&start_date={startDate}&end_date={endDate}";

                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(15));

                using var req = new HttpRequestMessage(HttpMethod.Get, feedUrl);
                req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                req.Headers.Referrer = pageUri;
                req.Headers.TryAddWithoutValidation("Origin", $"{pageUri.Scheme}://{pageUri.Host}");
                req.Headers.UserAgent.ParseAdd(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");

                using var resp = await _http.SendAsync(req, cts.Token);
                if (!resp.IsSuccessStatusCode)
                    continue;

                string body = await ReadUtf8StringSafeAsync(resp.Content, cts.Token);
                using var doc = JsonDocument.Parse(body);
                if (!doc.RootElement.TryGetProperty("response", out var responseArr) ||
                    responseArr.ValueKind != JsonValueKind.Array ||
                    responseArr.GetArrayLength() == 0)
                {
                    continue;
                }

                // OANDA's Currency Converter web widget (mainCurrencyConverter.js) displays `amount * parseFloat(n.average_bid)`
                // for `from=USD&to=NGN&amount=1`, so using `average_bid` matches the converter webpage digit-for-digit.
                var latest = responseArr[responseArr.GetArrayLength() - 1];
                decimal? avgBid = ParseDecimalProperty(latest, "average_bid") ?? ParseDecimalProperty(latest, "low_bid");
                decimal? avgAsk = ParseDecimalProperty(latest, "average_ask") ?? ParseDecimalProperty(latest, "high_ask");

                if ((!avgBid.HasValue || avgBid.Value <= 0m) && (!avgAsk.HasValue || avgAsk.Value <= 0m))
                    continue;

                decimal bid = avgBid is > 0m ? avgBid.Value : avgAsk!.Value;
                decimal ask = avgAsk is > 0m ? avgAsk.Value : avgBid!.Value;
                decimal converterDisplayedRate = decimal.Round(bid, 2);

                string effectiveDate = startDate;
                if (latest.TryGetProperty("close_time", out var closeEl) &&
                    closeEl.ValueKind == JsonValueKind.String &&
                    closeEl.GetString() is { Length: >= 10 } closeStr)
                {
                    effectiveDate = closeStr[..10];
                }

                return new OandaDailyRateResult(
                    converterDisplayedRate,
                    decimal.Round(bid, 4),
                    decimal.Round(ask, 4),
                    effectiveDate,
                    converterUrl,
                    DateTime.UtcNow);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "OANDA converter widget quote lookup failed for dayOffset={DayOffset}.", dayOffset);
            }
        }

        return null;
    }

    private string ResolveConverterPageUrl()
    {
        string? configured = _config["Oanda:ConverterUrl"];
        return string.IsNullOrWhiteSpace(configured) ? DefaultConverterPageUrl : configured.Trim();
    }

    private static (string FromCurrency, string ToCurrency, decimal Amount) ParseConverterQueryParams(string url)
    {
        string from = "USD";
        string to = "NGN";
        decimal amount = 1m;

        if (Uri.TryCreate(url, UriKind.Absolute, out var uri) && !string.IsNullOrWhiteSpace(uri.Query))
        {
            foreach (var pair in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                var kv = pair.Split('=', 2);
                if (kv.Length != 2) continue;
                string key = Uri.UnescapeDataString(kv[0]).Trim();
                string val = Uri.UnescapeDataString(kv[1]).Trim();
                if (string.Equals(key, "from", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(val))
                    from = val.ToUpperInvariant();
                else if (string.Equals(key, "to", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(val))
                    to = val.ToUpperInvariant();
                else if (string.Equals(key, "amount", StringComparison.OrdinalIgnoreCase) &&
                         decimal.TryParse(val, NumberStyles.Any, CultureInfo.InvariantCulture, out decimal decAmt) &&
                         decAmt > 0m)
                {
                    amount = decAmt;
                }
            }
        }

        return (from, to, amount);
    }

    private static async Task<string> ReadUtf8StringSafeAsync(HttpContent content, CancellationToken ct)
    {
        byte[] bytes = await content.ReadAsByteArrayAsync(ct);
        return System.Text.Encoding.UTF8.GetString(bytes);
    }

    private static decimal? ParseDecimalProperty(JsonElement obj, string propertyName)
    {
        if (obj.ValueKind != JsonValueKind.Object || !obj.TryGetProperty(propertyName, out var prop))
            return null;

        if (prop.ValueKind == JsonValueKind.Number && prop.TryGetDecimal(out var numVal))
            return numVal;

        if (prop.ValueKind == JsonValueKind.String &&
            decimal.TryParse(prop.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var strVal))
        {
            return strVal;
        }

        return null;
    }
}
