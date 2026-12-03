using OgaLandLord.Domain.Common;

namespace OgaLandLord.Contracts.Modules;

// --- Identity & Organisation ---
public record SendRegistrationOtpRequest(
    string Email,
    string PhoneNumber,
    string FirstName,
    string LastName,
    SystemRole InitialRole = SystemRole.OrganisationOwner,
    string? OrganisationName = null);

public record VerifyRegistrationOtpRequest(
    string Email,
    string OtpCode);

public record RegisterRequest(
    string Email,
    string PhoneNumber,
    string Password,
    string FirstName,
    string LastName,
    SystemRole InitialRole = SystemRole.ProspectiveTenant,
    string? OrganisationName = null,
    string? State = "Lagos",
    string? City = "Lagos",
    bool MarketingConsent = false,
    string? ConfirmPassword = null,
    string? RegistrationToken = null);

public record LoginRequest(
    string EmailOrPhone,
    string Password,
    string? MfaCode = null,
    string? PkceCodeChallenge = null,
    string? DeviceIdentifier = null,
    string? DeviceName = null,
    string Platform = "web");

public record RefreshTokenRequest(
    string? RefreshToken = null, // optional for web clients using the HttpOnly cookie transport
    string? PkceCodeVerifier = null);

public record VerifyContactRequest(
    string Channel, // email | phone
    string Code);

public record SendOtpRequest(
    string Email,
    string Purpose = "Email Verification");

public record ForgotPasswordRequest(
    string Email);

public record ResetPasswordRequest(
    string Email,
    string ResetToken,
    string NewPassword);

public record ChangePasswordRequest(
    string CurrentPassword,
    string NewPassword);

public record RegisterDeviceRequest(
    string DeviceIdentifier,
    string DeviceName,
    string Platform,
    string? AppVersion,
    string? PushToken);

public record AuthTokensDto(
    string AccessToken,
    string RefreshToken,
    DateTime AccessTokenExpiresAtUtc,
    UserSummaryDto User);

public record UserSummaryDto(
    Guid Id,
    string Email,
    string PhoneNumber,
    string FirstName,
    string LastName,
    bool EmailVerified,
    bool PhoneVerified,
    bool MfaEnabled,
    IReadOnlyList<SystemRole> GlobalRoles,
    IReadOnlyList<OrganisationMembershipDto> Organisations,
    bool HasActiveTenancy,
    bool HasActiveHouseHuntingEntitlement);

public record OrganisationMembershipDto(
    Guid OrganisationId,
    string OrganisationName,
    SystemRole Role,
    bool CanAccessAllProperties);

public record CreateOrganisationRequest(
    string Name,
    string OrganisationType,
    string ContactEmail,
    string ContactPhone,
    string State,
    string City,
    string? Address = null,
    string? RegistrationNumber = null);

public record InviteStaffRequest(
    string Email,
    string FullName,
    SystemRole Role,
    bool CanAccessAllProperties = true,
    List<Guid>? AssignedPropertyIds = null);

// --- Properties & Units ---
public record CreatePropertyRequest(
    string Name,
    PropertyType PropertyType,
    PropertyCondition Condition,
    string Description,
    string StreetAddress,
    string? EstateOrLandmark,
    string Neighbourhood,
    string CityOrLga,
    string State,
    double? Latitude,
    double? Longitude,
    int YearBuilt = 2023,
    bool HasBoreholeWater = true,
    bool Has24HrSecurity = true,
    bool HasStandbyGenerator = false,
    int ParkingSpaces = 2,
    List<string>? Amenities = null,
    List<string>? ImageUrls = null,
    string? PropertyTypeLabel = null,
    string? ConditionLabel = null);

public record UpdatePropertyRequest(
    string Name,
    PropertyType PropertyType,
    PropertyCondition Condition,
    PropertyStatus Status,
    string Description,
    string StreetAddress,
    string? EstateOrLandmark,
    string Neighbourhood,
    string CityOrLga,
    string State,
    int YearBuilt,
    int ParkingSpaces,
    bool HasBoreholeWater,
    bool Has24HrSecurity,
    bool HasStandbyGenerator,
    string? PropertyTypeLabel = null,
    string? ConditionLabel = null);

public record CreateBuildingRequest(
    string Name,
    int Floors = 2,
    string? Notes = null);

public record UnitOtherChargeInputDto(
    string ChargeName,
    decimal Amount,
    bool IsRefundable = false,
    string? Notes = null);

public record UnitBillInputDto(
    string BillName,
    string Category,
    decimal Amount,
    RentFrequency Cycle = RentFrequency.Monthly,
    bool IsMandatory = true,
    string? Notes = null);

public record CreateUnitRequest(
    Guid PropertyId,
    Guid? BuildingId,
    string UnitNumber,
    PropertyType UnitType,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    int Bedrooms,
    int Bathrooms,
    int Toilets,
    decimal? FloorAreaSqm,
    decimal StandardRentAmount,
    decimal AnnualServiceCharge,
    decimal CautionDepositAmount,
    RentFrequency RentFrequency = RentFrequency.Annual,
    bool PublishToMarketplace = false,
    string? CoverImageUrl = null,
    List<string>? Amenities = null,
    decimal LegalFeeAmount = 0m,
    decimal AgencyFeeAmount = 0m,
    bool IsEnabled = true,
    bool IsMarkedVacant = true,
    DateTime? VacantDateUtc = null,
    List<UnitOtherChargeInputDto>? OtherCharges = null,
    List<UnitBillInputDto>? Bills = null,
    string? UnitTypeLabel = null,
    string? ConditionLabel = null,
    string? FurnishingLabel = null);

public record UpdateUnitRequest(
    string UnitNumber,
    PropertyType UnitType,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    int Bedrooms,
    int Bathrooms,
    int Toilets,
    decimal? FloorAreaSqm,
    decimal StandardRentAmount,
    RentFrequency RentFrequency,
    decimal AnnualServiceCharge,
    decimal CautionDepositAmount,
    decimal LegalFeeAmount,
    decimal AgencyFeeAmount,
    bool IsEnabled,
    List<UnitOtherChargeInputDto>? OtherCharges = null,
    string? UnitTypeLabel = null,
    string? ConditionLabel = null,
    string? FurnishingLabel = null);

public record CloneUnitRequest(
    string? NewUnitNumber = null,
    int Count = 1,
    bool PublishToMarketplace = false);

public record UpsertLookupItemRequest(
    string Category,
    string Label,
    string? Code = null,
    string? Description = null,
    string? SystemEnumValue = null,
    int SortOrder = 10,
    bool IsActive = true);

public record UpsertNigeriaStateRequest(
    string Name,
    string Code,
    string CapitalCity,
    string GeopoliticalZone = "South-West",
    int SortOrder = 10,
    bool IsActive = true);

public record UpsertNigeriaLgaRequest(
    Guid StateId,
    string Name,
    int SortOrder = 10,
    bool IsActive = true);

public record CreateNigeriaNeighbourhoodsRequest(
    Guid StateId,
    string NamesCsv,
    string? CityOrAxis = null,
    string? SearchAliases = null,
    int SortOrder = 10,
    bool IsActive = true);

public record UpdateNigeriaNeighbourhoodRequest(
    Guid StateId,
    string Name,
    string? CityOrAxis = null,
    string? SearchAliases = null,
    int SortOrder = 10,
    bool IsActive = true);

public record ToggleLookupActiveRequest(
    bool? IsActive = null);

public record TenantStartLandlordChatRequest(
    Guid TenancyId,
    string? Subject = null,
    string? InitialMessage = null);

public record TenantJoinPropertyChatRoomRequest(
    Guid TenancyId,
    string Scope = "Portfolio"); // Portfolio (all properties under same landlord) | Property (same building)

public record TenantStartPeerChatRequest(
    Guid TenancyId,
    Guid TargetTenantUserId,
    string? InitialMessage = null);

public record LandlordStartTenantChatRequest(
    Guid TenancyId,
    string? Subject = null,
    string? InitialMessage = null);

public record LandlordJoinCommunityChatRoomRequest(
    Guid? PropertyId = null); // null = All-Properties Portfolio Chat Room; PropertyId = Specific Building Chat Room

public record UpdateRuntimeSettingsRequest(
    string EnvironmentMode, // Development | TEST | Live | LIVE
    string ActivePaymentProvider = "Paystack",
    string? PaystackLivePublicKey = null,
    string? PaystackLiveSecretKey = null,
    string? FlutterwaveLivePublicKey = null,
    string? FlutterwaveLiveSecretKey = null,
    string? FlutterwaveLiveWebhookHash = null,
    string? PaymentCallbackUrl = null,
    string? GooglePlayStoreUrl = null,
    string? AppleAppStoreUrl = null,
    string? PaystackTestPublicKey = null,
    string? PaystackTestSecretKey = null,
    string? FlutterwaveTestPublicKey = null,
    string? FlutterwaveTestSecretKey = null,
    string? FlutterwaveTestWebhookHash = null,
    bool? AllowTestPaymentEntitlements = null);

public record UpdateMobileAppLinksRequest(
    string GooglePlayStoreUrl,
    string AppleAppStoreUrl);

public record DeactivateTenancyInvitationRequest(
    string? Reason = null);

public record RegenerateTenancyInvitationRequest(
    string? Reason = null);

public record ResendTenancyInvitationRequest(
    string? Reason = null);

public record UpdateTenantRequest(
    string FullName,
    string Email,
    string PhoneNumber,
    string? EmployerOrOccupation = null,
    string? EmergencyContactName = null,
    string? EmergencyContactPhone = null);

public record SwitchEnvironmentModeRequest(
    string EnvironmentMode); // Development | Live

public record ToggleUnitEnabledRequest(
    bool IsEnabled);

public record SetUnitVacantRequest(
    bool IsVacant,
    DateTime? VacantDateUtc,
    bool EndActiveTenancyNow = false);

// --- Tenancies & Agreements ---
public record CreateTenantInvitationRequest(
    Guid PropertyId,
    Guid UnitId,
    string FullName,
    string Email,
    string PhoneNumber,
    DateTime StartDateUtc,
    DateTime EndDateUtc,
    decimal RentAmount,
    RentFrequency RentFrequency,
    decimal SecurityDepositAmount,
    decimal ServiceChargeAmount,
    string? SpecialConditions = null);

public record AcceptTenantInvitationRequest(
    string InvitationToken);

public record PreviewTenantInvitationRequest(
    string InvitationToken);

public record ToggleTenancyDocumentShareRequest(
    bool IsSharedWithTenant);

public record UpdateUnitPhotoRequest(
    string? Caption = null,
    bool? MakePrimary = null,
    int? MoveDirection = null); // -1 = earlier, +1 = later

public record RenewTenancyRequest(
    DateTime NewStartDateUtc,
    DateTime NewEndDateUtc,
    decimal NewRentAmount,
    decimal NewServiceChargeAmount,
    string? Notes = null);

public record RentOutApartmentRequest(
    Guid PropertyId,
    Guid UnitId,
    string TenantFullName,
    string TenantEmail,
    string TenantPhone,
    DateTime StartDateUtc,
    DateTime EndDateUtc,
    decimal RentAmount,
    RentFrequency RentFrequency = RentFrequency.Annual,
    decimal SecurityDepositAmount = 0m,
    decimal ServiceChargeAmount = 0m,
    string? SpecialConditions = null,
    bool CreateInitialRentObligation = false,
    bool ConfirmRentAndChargesPaidOffPlatform = false,
    Guid? UploadedAgreementFileId = null,
    string? AgreementTitle = null);

public record EndTenancyRequest(
    string? Reason = null,
    DateTime? EndedAtUtc = null);

public record GenerateAgreementRequest(
    Guid TenancyId,
    Guid? TemplateId,
    string GoverningState = "Lagos",
    string? CustomClauses = null);

public record AcknowledgeAgreementRequest(
    string SignerFullName);

// --- Finance & Payments ---
public record CreateRentObligationRequest(
    Guid TenancyId,
    ObligationType ObligationType,
    string Title,
    DateTime PeriodStartUtc,
    DateTime PeriodEndUtc,
    DateTime DueDateUtc,
    decimal TotalAmount);

public record RecordManualPaymentRequest(
    Guid TenancyId,
    Guid? RentObligationId,
    decimal Amount,
    string PaymentMethod,
    string PaymentReference,
    DateTime PaidAtUtc,
    string? Notes = null);

public record InitiateGatewayCheckoutRequest(
    PaymentPurpose Purpose,
    decimal Amount,
    string Provider = "Paystack", // Paystack | Flutterwave
    Guid? OrganisationId = null,
    Guid? TenancyId = null,
    Guid? RentObligationId = null,
    Guid? SubscriptionPlanId = null,
    Guid? HouseHuntingFeeConfigId = null,
    decimal? CreditsQuantity = null,
    string ClientPlatform = "Web", // Web | Android | iOS
    string? IdempotencyKey = null);

public record ReversePaymentRequest(
    string Reason);

public record RecordExpenseRequest(
    Guid PropertyId,
    Guid? UnitId,
    Guid? MaintenanceRequestId,
    string Category,
    string VendorName,
    string Description,
    decimal Amount,
    DateTime IncurredDateUtc);

// --- Maintenance ---
public record CreateMaintenanceRequestDto(
    Guid TenancyId,
    MaintenanceCategory Category,
    MaintenancePriority Priority,
    string Title,
    string Description,
    List<string>? PhotoUrls = null);

public record AssignMaintenanceRequestDto(
    string AssigneeName,
    string TradeSpecialty,
    string? ContactPhone,
    Guid? AssignedStaffUserId = null);

public record ResolveMaintenanceRequestDto(
    string ResolutionNotes,
    decimal? RepairCost = null,
    string? VendorName = null);

public record UpdateMaintenanceCostRequestDto(
    decimal RepairCost,
    string? Note = null);

public record TenantMaintenanceFeedbackDto(
    bool Confirmed,
    string? DisputeOrReopenReason = null);

// --- Communications & Announcements ---
public record CreateConversationRequest(
    ConversationType ConversationType,
    string Subject,
    List<Guid> MemberUserIds,
    Guid? OrganisationId = null,
    Guid? PropertyId = null,
    Guid? ListingId = null,
    string? InitialMessage = null);

public record ChatAttachmentUploadInput(
    Guid? StorageFileId,
    string ObjectKey,
    string FileName,
    string ContentType);

public record SendMessageRequest(
    string? Body,
    List<string>? AttachmentUrls = null,
    List<ChatAttachmentUploadInput>? Attachments = null);

public record TypingStatusRequest(
    bool IsTyping,
    string? SenderName = null);

public record CreateAnnouncementRequest(
    string Title,
    string Body,
    AnnouncementTargetType TargetType,
    List<Guid>? TargetIds = null,
    DateTime? ExpiresAtUtc = null,
    bool IsUrgent = false);

// --- Marketplace, House Hunting & Valuation ---
public record PublishListingRequest(
    Guid? PropertyId,
    Guid? UnitId,
    string Title,
    string Description,
    PropertyType PropertyType,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    string StreetAddress,
    string? EstateName,
    string Neighbourhood,
    string CityOrLga,
    string State,
    double? Latitude,
    double? Longitude,
    int Bedrooms,
    int Bathrooms,
    int Toilets,
    decimal? FloorAreaSqm,
    decimal AskingRent,
    decimal ServiceCharge,
    decimal CautionDeposit,
    RentFrequency RentFrequency,
    List<string>? Facilities = null,
    List<string>? ImageUrls = null);

public record ListingSearchQuery(
    string? Query = null,
    string? PropertyRef = null,
    string? LettingCategory = null,
    string? State = null,
    string? CityOrLga = null,
    string? Neighbourhood = null,
    string? EstateName = null,
    PropertyType? PropertyType = null,
    string? PropertySubtype = null,
    int? Bedrooms = null,
    int? MinBedrooms = null,
    int? MaxBedrooms = null,
    int? MinBathrooms = null,
    int? MinToilets = null,
    int? MinParkingSpaces = null,
    decimal? MinFloorAreaSqm = null,
    decimal? MinRent = null,
    decimal? MaxRent = null,
    decimal? MaxTotalPackage = null,
    decimal? MaxServiceCharge = null,
    RentFrequency? RentFrequency = null,
    FurnishingType? Furnishing = null,
    PropertyCondition? Condition = null,
    string? FloorLevel = null,
    bool? IsServiced = null,
    bool? IsFurnished = null,
    bool? IsNewlyBuilt = null,
    bool? HasBoysQuarters = null,
    bool? AllRoomsEnSuite = null,
    bool? IsGatedEstate = null,
    bool? Has24HrSecurity = null,
    bool? HasStandbyGenerator = null,
    bool? HasSolarInverter = null,
    bool? HasPrepaidMeter = null,
    bool? HasBoreholeWater = null,
    bool? HasWaterTreatment = null,
    bool? HasFittedKitchen = null,
    bool? HasSwimmingPool = null,
    bool? HasGym = null,
    bool? HasElevator = null,
    bool? HasCctv = null,
    bool? HasBalcony = null,
    bool? HasFibreInternet = null,
    bool? IsTarredRoadAccess = null,
    bool? IsPetFriendly = null,
    bool? HasVideoTour = null,
    int? AddedWithinDays = null,
    string? AttributionType = null,
    PriceClassification? Classification = null,
    bool? VerifiedOnly = null,
    string? SortBy = null,
    int Page = 1,
    int PageSize = 12);

public record CreateListingEnquiryRequest(
    string Name,
    string Email,
    string Phone,
    string Message,
    DateTime? PreferredInspectionDateUtc = null);

public record ReportListingRequest(
    string ReasonCategory,
    string Details);

public record CreateHouseHuntingRequestDto(
    string Title,
    string? NaturalLanguagePrompt,
    PropertyType? PropertyType,
    int? MinBedrooms,
    int? MaxBedrooms,
    int? MinBathrooms,
    decimal? MinBudget,
    decimal? MaxBudget,
    RentFrequency PreferredFrequency,
    FurnishingType? FurnishingPreference,
    List<PreferredLocationInput>? Locations,
    List<string>? Amenities = null,
    bool Require24HrSecurity = false,
    bool RequireParking = false,
    bool RequireConstantWater = false,
    bool RequireBackupPower = false,
    string? LettingCategory = null,
    string? PropertySubtype = null,
    string? Keywords = null,
    int? MinToilets = null,
    int? MinParkingSpaces = null,
    decimal? MinFloorAreaSqm = null,
    decimal? MaxTotalPackage = null,
    decimal? MaxServiceCharge = null,
    PropertyCondition? MinimumCondition = null,
    string? FloorLevelPreference = null,
    int? AddedWithinDays = null,
    string? MarketedByPreference = null,
    bool RequireServiced = false,
    bool RequireFurnished = false,
    bool RequireNewlyBuilt = false,
    bool RequireBoysQuarters = false,
    bool RequireAllRoomsEnSuite = false,
    bool RequireGatedEstate = false,
    bool RequirePrepaidMeter = false,
    bool RequireWaterTreatment = false,
    bool RequireSolarInverter = false,
    bool RequireFittedKitchen = false,
    bool RequireSwimmingPool = false,
    bool RequireGym = false,
    bool RequireElevator = false,
    bool RequireCctv = false,
    bool RequireVideoTour = false,
    bool RequirePetFriendly = false,
    bool RequireVerifiedDirectLandlord = false);

public record PreferredLocationInput(
    string State,
    string CityOrLga,
    string Neighbourhood);

public record EvaluateCustomRentRequest(
    string State,
    string CityOrLga,
    string Neighbourhood,
    PropertyType PropertyType,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    int Bedrooms,
    int Bathrooms,
    decimal AskingRent,
    RentFrequency RentFrequency = RentFrequency.Annual,
    double? Latitude = null,
    double? Longitude = null);

public record ComparePropertiesRequest(
    List<Guid> ListingIds);

// --- AI Assistant ---
public record AIChatRequest(
    string AssistantDomain, // HouseHunting | Landlord | Tenant | Finance | Maintenance | Agreement
    string Message,
    Guid? OrganisationId = null,
    Guid? ContextEntityId = null,
    string? State = null,
    List<AiTestChatTurnDto>? History = null,
    string? ResponseStyle = null, // "simple" | "analysis"
    bool IncludeCharts = false);

public record UpdatePlatformAiSettingsRequest(
    string ActiveAiProvider, // "OpenAI" | "Ollama"
    string ActiveAiModel,    // e.g. "gpt-4o-mini" | "gpt-5-nano" | "gpt-4o" | "qwen3:8b"
    decimal? UsdToNgnExchangeRate = null,
    decimal? TenantPricePerCreditNgn = null,
    decimal? TenantMinCreditPurchase = null,
    string? LandlordAiProvider = null,
    string? LandlordAiModel = null,
    decimal? TenantAiProfitMarginPercent = null);

public record UpdateTenantAiCreditPricingRequest(
    decimal PricePerCreditNgn,
    decimal MinCreditPurchase = 10m,
    decimal? ProfitMarginPercent = null);

// --- Admin Config ---
public record UpdateValuationRulesRequest(
    decimal LowDeviationThresholdPercent,
    decimal ModerateUpperThresholdPercent,
    decimal HighUpperThresholdPercent,
    int MinimumComparableSampleCount,
    int HighConfidenceMinSampleCount);

public record UpdateUniformFeeRequest(
    string PackageName,
    decimal UniformFeeAmount,
    int ValidityDays,
    int IncludedActiveRequests,
    int MaxMatchesPerDiscovery,
    int MaxAiComparisons,
    decimal? PromotionalFeeAmount = null,
    bool IsPromotionalActive = false);

public record UpsertSubscriptionPlanRequest(
    string Name,
    string Code,
    string Description,
    decimal AnnualPrice,
    int MaxProperties,
    int MaxUnits,
    int MaxStaffAccounts,
    int MonthlyAiRequestsAllowance,
    int ActiveMarketplaceListingsAllowance,
    int StorageQuotaMb,
    bool IncludesAdvancedReports,
    bool IsActive = true,
    decimal MonthlyPrice = 0m,
    string Audience = "Landlord",
    bool IsFreemium = false,
    List<string>? EnabledFeatures = null,
    int SortOrder = 10,
    int ValidityDays = 30,
    int IncludedActiveRequests = 2);

public record ToggleEntityStatusRequest(
    bool IsEnabled);

public record AssignOrgSubscriptionRequest(
    Guid SubscriptionPlanId,
    string BillingCycle = "Annual",
    string Status = "Active",
    int DurationYears = 1,
    int DurationMonths = 12);

// --- Data Connectors & Public House Rentals Extraction ---
public record UpsertDataConnectorRequest(
    string Name,
    string Code,
    string ConnectorType, // ApprovedPortalApi, PartnerApi, LicensedFeed, AgencyJsonFeed, AgencyXmlFeed, AgencyCsvFeed
    string EndpointOrFeedPath,
    string PermissionStatus = "ApprovedAuthorised",
    string LicenseReference = "PUBLIC-SYNDICATION-2026",
    string AttributionRequirement = "Public Rental Portal Attribution",
    int RetentionDaysLimit = 90,
    int RateLimitRequestsPerMinute = 60,
    bool IsRealtimeVerified = false,
    string ExtractionMode = "ApprovedPortalFeed",
    int SyncIntervalMinutes = 360,
    int MaxRecordsPerSync = 25,
    string TargetStatesCsv = "All 36 States + FCT",
    bool ExtractionEnabled = true,
    bool IsEnabled = true);

public record ToggleDataExtractionRequest(
    bool ExtractionEnabled);

public record RunConnectorExtractionRequest(
    string? TargetState = null,
    int Count = 10,
    string? SearchQuery = null,
    string AiEngine = "gpt-4o-mini", // "gpt-4o-mini" | "gpt-5-nano" | "gpt-4o" | "ollama"
    string? OllamaModel = "qwen3:8b",
    bool PersistToBackgroundPool = false);

public record AiTestChatTurnDto(
    string Role, // "user" | "assistant"
    string Content);

public record AiTestGroundChatRequest(
    string Query,
    string? State = null,
    string LlmModel = "openai:gpt-4o-mini",
    int MaxResultsPerConnector = 8,
    bool PersistMatchesToPool = false,
    List<AiTestChatTurnDto>? History = null);
