namespace OgaLandLord.Api.Infrastructure;

/// <summary>
/// Browser refresh-token transport. The web SPA opts in by sending <c>X-Auth-Transport: cookie</c>; the
/// refresh token is then issued only as an HttpOnly, Secure, SameSite=Strict cookie scoped to
/// <c>/api/v1/auth</c> and is never exposed to JavaScript (XSS cannot exfiltrate it). The custom header
/// also forces a CORS pre-flight, so cross-site pages cannot trigger cookie-based refreshes (CSRF).
/// Mobile and admin clients keep the body-based transport (mobile stores tokens in the OS keystore).
/// </summary>
public static class AuthCookieTransport
{
    public const string HeaderName = "X-Auth-Transport";
    public const string CookieName = "ogl_rt";
    public const string CookiePath = "/api/v1/auth";

    public static bool WantsCookie(HttpRequest? request) =>
        request?.Headers is { } headers &&
        headers.TryGetValue(HeaderName, out var v) &&
        string.Equals(v.ToString(), "cookie", StringComparison.OrdinalIgnoreCase);

    public static string? Read(HttpRequest? request) =>
        WantsCookie(request) && request!.Cookies.TryGetValue(CookieName, out var token) && !string.IsNullOrWhiteSpace(token)
            ? token
            : null;

    public static void Write(HttpContext? http, string refreshToken, int lifetimeDays = 30)
    {
        if (http is null) return;
        http.Response.Cookies.Append(CookieName, refreshToken, BuildOptions(http, DateTimeOffset.UtcNow.AddDays(lifetimeDays)));
    }

    public static void Clear(HttpContext? http)
    {
        if (http?.Response is null) return;
        http.Response.Cookies.Delete(CookieName, BuildOptions(http, DateTimeOffset.UnixEpoch));
    }

    private static CookieOptions BuildOptions(HttpContext http, DateTimeOffset expires)
    {
        var config = http.RequestServices?.GetService<IConfiguration>();
        var sameSite = Enum.TryParse<SameSiteMode>(config?["Auth:RefreshCookieSameSite"], true, out var mode)
            ? mode
            : SameSiteMode.Strict;

        return new CookieOptions
        {
            HttpOnly = true,
            Secure = true, // browsers treat http://localhost as a secure context, so dev still works
            SameSite = sameSite,
            Path = CookiePath,
            Expires = expires,
            IsEssential = true,
            Domain = string.IsNullOrWhiteSpace(config?["Auth:RefreshCookieDomain"]) ? null : config!["Auth:RefreshCookieDomain"],
        };
    }
}
