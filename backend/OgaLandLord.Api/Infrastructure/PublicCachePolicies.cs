namespace OgaLandLord.Api.Infrastructure;

/// <summary>Output-cache policy names for anonymous, user-independent reference data.</summary>
public static class PublicCachePolicies
{
    /// <summary>Subscription plans, AI-credit pricing, fee config and location lookups (60 s default).</summary>
    public const string PublicReference = "public-reference";
}
