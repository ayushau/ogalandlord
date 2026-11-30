using Hangfire;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Infrastructure;
using OgaLandLord.Infrastructure.Jobs;
using OgaLandLord.Infrastructure.Secrets;

var builder = Host.CreateApplicationBuilder(args);
builder.Configuration.AddGoogleSecretManager(builder.Environment.EnvironmentName);

builder.Services.AddSingleton<ICurrentUserContext>(new WorkerSystemUserContext());
builder.Services.AddSingleton<IRealtimeMessenger, NoOpWorkerRealtimeMessenger>();
builder.Services.AddOgaLandLordInfrastructure(builder.Configuration, includeHangfireAndBus: true);
builder.Services.AddScoped<ScheduledPlatformJobs>();
builder.Services.AddHangfireServer();

var host = builder.Build();
host.Run();

internal sealed class WorkerSystemUserContext : ICurrentUserContext
{
    public Guid? UserId => Guid.Empty;
    public string? Email => "worker@system.ogalandlord.ng";
    public Guid? ActiveOrganisationId => null;
    public string CorrelationId => Guid.NewGuid().ToString("N");
    public string? IpAddress => "127.0.0.1";
    public IReadOnlyList<SystemRole> Roles => new[] { SystemRole.PlatformAdministrator };
    public bool IsAuthenticated => true;
    public bool IsPlatformAdmin => true;
}

internal sealed class NoOpWorkerRealtimeMessenger : IRealtimeMessenger
{
    public Task BroadcastConversationMessageAsync(Guid conversationId, object messagePayload, CancellationToken ct = default) => Task.CompletedTask;
    public Task BroadcastTypingStatusAsync(Guid conversationId, Guid senderUserId, string senderName, bool isTyping, CancellationToken ct = default) => Task.CompletedTask;
    public Task SendUserNotificationAsync(Guid userId, object notificationPayload, CancellationToken ct = default) => Task.CompletedTask;
}
