using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Domain.Modules.Maintenance;
using OgaLandLord.Infrastructure.Services;
using Xunit;

namespace OgaLandLord.Tests;

public class TenantPrivacyAndNotificationTests
{
    [Theory]
    [InlineData("Replaced kitchen tap (Total repair cost: ₦45,000)", "Replaced kitchen tap")]
    [InlineData("Fixed socket — vendor paid ₦12,500 cash", "Fixed socket — vendor paid [amount hidden] cash")]
    [InlineData("Adjusted total repair cost from ₦10,000 to ₦15,000.", "Repair record updated by your landlord.")]
    [InlineData("Plumber assigned", "Plumber assigned")]
    public void Tenant_maintenance_notes_never_reveal_repair_costs(string note, string expected)
    {
        Assert.Equal(expected, MaintenanceCostPrivacy.RedactNoteForTenant(note));
    }

    [Fact]
    public void Cost_adjustment_updates_are_hidden_from_tenant_timeline()
    {
        Assert.True(MaintenanceCostPrivacy.IsCostOnlyUpdate("Adjusted total repair cost from ₦0 to ₦5,000."));
        Assert.False(MaintenanceCostPrivacy.IsCostOnlyUpdate("Repair started"));
    }

    [Fact]
    public void Tenant_ticket_view_has_no_cost_field()
    {
        var ticket = new MaintenanceRequest
        {
            TicketNumber = "MNT-2026-0001",
            Title = "Leaking roof",
            ResolutionNotes = "Roof patched (Total repair cost: ₦80,000)",
            TotalRecordedCost = 80000m,
        };

        var view = MaintenanceCostPrivacy.ToTenantView(ticket);
        var props = view.GetType().GetProperties().Select(p => p.Name).ToList();

        Assert.DoesNotContain("TotalRecordedCost", props);
        Assert.DoesNotContain("Costs", props);
        Assert.Equal("Roof patched", view.GetType().GetProperty("ResolutionNotes")!.GetValue(view));
    }

    [Theory]
    [InlineData("08031234567", "2348031234567")]
    [InlineData("+234 803 123 4567", "2348031234567")]
    [InlineData("8031234567", "2348031234567")]
    [InlineData("", null)]
    public void Termii_normalises_nigerian_numbers(string input, string? expected)
    {
        Assert.Equal(expected, TermiiSmsSender.NormaliseNigerianNumber(input));
    }

    [Theory]
    [InlineData("ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", true)]
    [InlineData("ExpoPushToken[abcdefghijklmnop]", true)]
    [InlineData("ExponentPushToken[ogl-android]", false)] // legacy placeholder
    [InlineData("random-token", false)]
    public void Expo_push_token_validation_rejects_placeholders(string token, bool valid)
    {
        Assert.Equal(valid, ExpoPushNotificationSender.IsValidExpoToken(token));
    }
}
