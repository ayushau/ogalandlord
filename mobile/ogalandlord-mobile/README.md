# OgaLandLord® Native Mobile Application (Android & iOS)

Commercial-grade cross-platform mobile application for **Landlords, Property Managers, Organisation Staff, Existing Tenants, and House Seekers**, built with **Expo SDK 52 / React Native 0.76.5 / TypeScript** and aligned 1-to-1 with **`OGL-BRS-WEB-2026-V2`**.

---

## 1. Architecture & Directory Structure

- `App.tsx` — Entry root, secure session bootstrap (`expo-secure-store`), and strict role-locked workspace router (Landlord/Staff accounts are locked to the Landlord workspace; Tenant/House-Seeker accounts are locked to the Tenant workspace with zero cross-role switching).
- `src/design-system/DesignSystem.tsx` — Reusable PropTech UI kit (`>= 48dp` touch targets, non-colour-only `StatusBadge`, `ActionTileCard`, `VoiceMicBanner`, `ReadAloudButton`, `VoiceAssistantModal`, `LanguageAndAccessibilityModal`, `ImageLightboxModal`, `AiInlineChartCard` Donut/Bar charts, `OfflineOrErrorBanner`).
- `src/i18n/translations.ts` — Explicit user-selectable language provider (`English` default + `Nigerian Pidgin`, `Yorùbá`, `Igbo`, `Hausa`) and scalable text reading size (`1.0×` Standard vs `1.15×` Large Text).
- `src/voice/voiceService.ts` — Optional `expo-speech` Text-to-Speech read-aloud (`en-NG`) and speech recognition / spoken-intent router with 100% manual fallback.
- `src/lib/api.ts` — PKCE SHA-256 auth helper, automatic refresh-token rotation, `X-Organisation-Id` portfolio scoping, Nigerian-network timeout/cache resilience, and `<= 15 MB` PDF/image attachment validation.
- `src/screens/AuthScreen.tsx` — Sign In (email/phone, MFA, lockout, Live-Mode suppression of demo personas), 3-Step OTP Registration, and 6-digit Password Recovery.
- `src/screens/LandlordMobileShell.tsx` & `src/features/landlord/*` — `Home · Properties · Tenants · Payments · More` workspace, 36 States + 774 LGAs, 12 BRS property types, apartment cloning, recurring bills, custom charges, 5-Picture Studio, 12-point `Rent Out Apartment` wizard, 5-category Document Vault, Maintenance triage, Announcements, and Human-Readable Activity Trail.
- `src/screens/TenantMobileShell.tsx` & `src/features/tenant/*` — Adaptive Tenant vs House-Seeker navigation (hiding lease-only tabs when no active tenancy exists), Invitation Preview + Consent Activation, Multi-Tenancy Switcher, Rent Schedules & Official Receipts (zero rent checkout), Agreements (zero Explain Agreement AI), and Illustrated Defect Reporting.
- `src/features/shared/*` — Master–Detail SignalR Chat & Community Rooms (`4.5s` typing expiry, Fellow Tenants directory, unread-only bell sync), Annual Landlord Subscriptions & 6 Staff Roles, Non-Expiring Tenant AI Credits, Landlord Portfolio AI, and State-Locked Tenant AI House Hunting + Fair-Rent Checker.

---

## 2. Local Development & Emulator Testing

### Prerequisites
- Node.js `>= 20.x`
- Running `OgaLandLord.Api` backend (`http://localhost:5088` on iOS Simulator / Web Simulator, automatically mapped to `http://10.0.2.2:5088` on Android Emulator).

### Commands
```bash
cd mobile/ogalandlord-mobile
npm install

# Type-check strict TypeScript
npm run typecheck

# Launch interactive device simulator in browser (port 8081)
npx expo start --web --port 8081

# Launch on Android Emulator or USB-connected Android smartphone (Expo Go / Dev Client)
npm run android

# Launch on iOS Simulator (macOS + Xcode) or physical iPhone via Expo Go
npm run ios
```

### Testing on Physical Low-Cost Android Devices over Wi-Fi
1. Connect your computer and Android phone to the same Wi-Fi network.
2. Start `OgaLandLord.Api` bound to your LAN IP or set `EXPO_PUBLIC_API_BASE_URL=http://<YOUR_LAN_IP>:5088/api/v1` (or tap `⚙️ API Endpoint` on the Sign-In screen in `__DEV__` mode).
3. Scan the QR code from `npx expo start` in **Expo Go** or install the internal APK build below.

---

## 3. Production Build & Release Preparation (Android & iOS)

### Verify Production Native Bundles Locally
```bash
npm run export:mobile
```
Compiles minified Hermes/Metro JavaScript & asset bundles for both **Android** and **iOS** into `dist/`.

### Build Android APK (Internal Device Testing) & Play Store AAB
Configured in `eas.json` (`ng.ogalandlord.mobile`, `versionCode: 200`):
```bash
# Install EAS CLI if needed
npm install -g eas-cli
eas login

# Internal installable APK for physical Android device testing
eas build --platform android --profile preview

# Google Play Store signed Android App Bundle (.aab)
eas build --platform android --profile production
```

### Prepare iOS Simulator & App Store IPA Builds
Configured in `app.json` & `eas.json` (`bundleIdentifier: ng.ogalandlord.mobile`, `ITSAppUsesNonExemptEncryption: false`):
```bash
# iOS Simulator build
eas build --platform ios --profile development

# Apple TestFlight / App Store Connect production IPA
eas build --platform ios --profile production
eas submit --platform ios --latest
```

### Production Environment Variable
Set `EXPO_PUBLIC_API_BASE_URL=https://api.ogalandlord.ng/api/v1` in your EAS production environment. Never place any server-side AI, payment-provider secret, or Google Cloud Storage credentials in mobile environment variables.
