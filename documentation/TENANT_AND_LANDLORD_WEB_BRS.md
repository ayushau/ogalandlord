# Business Requirements Specification (BRS)
## OgaLandLord® Web Application — Tenant & Landlord Portals

- **Document ID:** `OGL-BRS-WEB-2026-V2`
- **System:** OgaLandLord® Web Application (`ogalandlord-web`)
- **Scope:** Current Production-Ready Features for **Tenants** (Existing & Prospective) and **Landlords / Property Managers**
- **Last Updated:** 28 November 2026
- **Status:** Current Implemented Baseline

---

## 1. Executive Summary & Business Purpose

**OgaLandLord®** is a Nigerian property management, tenant experience, and rental intelligence web platform covering all **36 States and the FCT (774 LGAs)**. The web application serves two primary customer groups through dedicated, mobile-responsive portals:

1. **Landlord & Property Manager Portal (`/landlord`)**: Enables individual landlords, estate managers, and multi-staff property organisations to manage properties and apartments, onboard and renew tenancies with signed agreements, track off-platform rent obligations, resolve maintenance tickets, broadcast notices, message tenants in real time, and consult a portfolio-grounded AI Assistant.
2. **Tenant & House-Seeker Portal (`/tenant`)**: Provides an **always-free workspace for existing tenants** (to activate landlord invitations, view lease terms and agreements, track rent schedules and receipts, log photo-backed repairs, and chat with landlords and neighbours) alongside **AI House Hunting & Fair-Rent Intelligence** for prospective and existing tenants searching for homes across Nigeria.

> [!IMPORTANT]
> **Core Commercial & Settlement Boundary:** OgaLandLord® processes online payments **strictly** for **(a) Landlord Annual SaaS Subscriptions** and **(b) Tenant Pay-As-You-Go AI Credits**. All residential/commercial rents, service charges, caution deposits, legal/agency fees, and recurring utility bills are settled **directly between tenant and landlord off-platform** with zero platform rent commission.

---

## 2. End-to-End Business Workflow Overview

```mermaid
flowchart LR
    subgraph Public["Public Web & Onboarding"]
        LP["Landing & Features Pages (Web + iOS/Android App Links)"]
        REG["3-Step Email OTP Registration & Sign-In"]
    end

    subgraph LandlordPortal["Landlord & Property Manager Portal (/landlord)"]
        LL_DASH["Portfolio Overview & KPIs"]
        LL_PROP["Properties, Apartments, Bills & 5-Photo Studio"]
        LL_TEN["Rent Out Unit, Agreements, Renewals & Document Vault"]
        LL_OPS["Maintenance Workflow & Estate Announcements"]
        LL_CHAT["Direct & Community Chat (PDF/Images + Typing)"]
        LL_AI["Landlord AI Assistant (Portfolio + Peer & Market Benchmarks)"]
        LL_SUB["Annual Subscription Plans, Team Roles & Activity Trail"]
    end

    subgraph TenantPortal["Tenant & House-Seeker Portal (/tenant)"]
        TN_INV["Activate Landlord Invitation Code"]
        TN_LEASE["My Tenancy, Agreements & Rent/Receipt Ledger"]
        TN_MNT["Photo-Backed Maintenance & Resolution Confirmation"]
        TN_CHAT["Direct Landlord Chat & Property Community Room"]
        TN_AI["AI House-Hunting Assistant (State Filter + Prompt Rephraser)"]
        TN_HH["Verified Rental Directory, Fair-Rent Check & AI Credits"]
    end

    LP --> REG
    REG --> LandlordPortal
    REG --> TenantPortal
    LL_PROP --> LL_TEN
    LL_TEN -->|"Sends Invitation Code"| TN_INV
    TN_INV --> TN_LEASE
    TN_MNT <-->|"Ticket & Status Sync"| LL_OPS
    TN_CHAT <-->|"Real-Time SignalR + 30m Unanswered Email"| LL_CHAT
```

---

## 3. Stakeholder Personas

| Persona | Portal Route | Commercial Model | Primary Business Goals |
| :--- | :--- | :--- | :--- |
| **Property Owner / Landlord** | `/landlord` | Freemium Starter or Paid Annual SaaS Plan | Track occupancy, manage units & bills, issue tenancies with signed agreements, monitor arrears/repairs, benchmark rents, and message tenants. |
| **Organisation Staff** *(Admin, Property Manager, Finance Officer, Maintenance Officer, Agent)* | `/landlord` | Included within Landlord Plan seat quota | Operate assigned portfolio functions under role-based permissions and organisation-scoped data isolation. |
| **Existing Tenant** | `/tenant` | **100% Free** for tenancy operations | Activate landlord invitation code, access lease & signed agreements, review rent schedule & receipts, report defects with photos, and chat with landlord/neighbours. |
| **Prospective Tenant / House Seeker** | `/tenant` | Free directory & Fair-Rent Check; Pay-As-You-Go **AI Credits** for AI Assistant | Search verified rentals across Nigeria, lock state filters in AI search, evaluate whether quoted rents are fair, and inspect verified portal matches. |

---

## 4. Shared Platform Business Requirements (Web, Auth, Chat & Notifications)

| Req ID | Feature Area | Current Web Requirement Specification |
| :--- | :--- | :--- |
| **BR-SHD-001** | **Public Web & Mobile App Links** | The public landing page, navigation/footer, and transactional HTML emails display official **Android** and **Apple (iOS)** download badges with platform icons/mascots alongside module overviews and live/sandbox mode awareness. |
| **BR-SHD-002** | **3-Step Email OTP Registration** | New users register as *Landlord / Property Manager*, *Existing Tenant*, or *Prospective Tenant* via a 3-step flow: **(1)** Personal/organisation details, **(2)** 6-digit email OTP verification, and **(3)** Password creation with automatic welcome email and folder provisioning. |
| **BR-SHD-003** | **Authentication, MFA & Security** | Supports email/phone sign-in, automatic JWT refresh rotation, optional Multi-Factor Authentication (MFA), temporary lockout after repeated failed attempts, and 6-digit email password recovery. Demo quick-login personas are automatically disabled when the platform is in **Live Mode**. |
| **BR-SHD-004** | **Mobile-Responsive Portal Layouts** | Both `/landlord` and `/tenant` portals adapt seamlessly across desktop, tablet, and mobile viewports with collapsible navigation drawers and a clean master–detail mobile chat flow (conversation list → full-height message stream with back navigation). |
| **BR-SHD-005** | **Chat File Sharing Policy** | Direct and community chat threads allow attaching **only PDF documents (`.pdf`) and standard images (`.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`)** up to **15 MB** per file. All other file formats (e.g., `.docx`, `.exe`, `.zip`) are rejected on both client and server. Attachments are served via short-lived signed URLs and previewable in-app. |
| **BR-SHD-006** | **Real-Time Typing Indicators** | Both direct conversations and community chat rooms broadcast and display live **`<Name> is typing…`** indicators over SignalR (with REST fallback and automatic 4.5-second staleness expiry). |
| **BR-SHD-007** | **30-Minute Unanswered Chat Email Rule** | Sending a chat message **never** triggers an immediate email. An email notification is dispatched **only** when a conversation message remains unanswered by the recipient for **30 minutes or longer**, with deduplication so repeated emails are not sent for the same unanswered streak. |
| **BR-SHD-008** | **Unread-Only Notification Bell & Chat Log Cleanup** | Both Landlord and Tenant top headers feature a live **Notification Bell** badge and dropdown that display **unread notifications only** (`isRead == false`). Opening a chat thread marks its messages read and automatically removes its unread chat entry from the notification log; marking notifications read immediately removes them from the bell dropdown. |
| **BR-SHD-009** | **Plain-Language AI Presentation** | Neither the Landlord Portal nor the Tenant Portal exposes internal LLM provider names, model identifiers, token counts, or technical terms such as *"Deterministic"* in AI responses or disclaimers. All AI outputs stream word-by-word in formatted Markdown using everyday language. |

---

## 5. Landlord & Property Manager Web Portal Requirements (`/landlord`)

### 5.1 Portfolio Overview (`Overview`)
- **BR-LLD-001 — Multi-Organisation Switcher & Portfolio KPIs:**
  - Landlords or managers belonging to multiple organisations can switch active portfolios from the sidebar, scoping all data and AI queries strictly to the selected organisation.
  - Displays real-time KPIs: total properties, total apartments, occupied vs. vacant enabled apartments, occupancy rate (%), contracted annual rent roll (₦), recorded rent collections, outstanding arrears, tenancies expiring within 60 days, and open maintenance requests.
  - Provides quick-action triggers to **Rent Out Apartment** (when vacant enabled units exist and package entitlement permits) and jump to open operational items.

### 5.2 Property & Apartment Management (`Properties & Apartments`)
- **BR-LLD-002 — Nigerian Property Directory & Geo-Taxonomy:**
  - Supports creating, editing, and deleting residential and commercial properties across all **36 Nigerian States + FCT** and **774 mapped LGAs**, covering 12 property types (*Block of Flats, Studio/Self-Contain, Duplex/Terrace, Detached House, Semi-Detached House, Bungalow, Serviced Apartment, Mansion, Office, Shop, Warehouse, Commercial Premises*), conditions (*Newly Built, Luxury Serviced, Renovated, Good, Fair, Needs Work*), and property amenities (*Borehole Water, 24hr Security, Standby Generator, Parking*).
- **BR-LLD-003 — Granular Apartment Configuration, Cloning & 5-Picture Studio:**
  - Within each property, landlords add, edit, clone (duplicate configuration for multi-flat blocks), enable/disable, or mark apartments vacant with an explicit **Vacant Date**.
  - Captures bedrooms, bathrooms, toilets, floor area (sqm), furnishing level, standard rent, rent cycle, itemised ancillary fees (**Annual Service Charge, Caution/Damages Deposit, Legal Fee**, custom charges), and recurring apartment utility bills (*Water, Security, Waste/LAWMA, Power, Cleaning, Internet, Sewage, General* across Monthly/Quarterly/Biannual/Annual cycles).
  - Includes a dedicated **5-Picture Upload Studio** with drag-and-drop staging, captions, cloud storage upload, interactive **Image Slide Lightbox**, and optional publishing to the OgaLandLord Verified Marketplace.

### 5.3 Tenancies, Lease Agreements & Document Vault (`Tenancies & Tenants`)
- **BR-LLD-004 — Controlled "Rent Out Apartment" Onboarding:**
  - Landlords can assign a vacant, enabled apartment to a tenant by specifying tenant full name, email, phone, start/end dates, contracted rent, service charge, and caution deposit.
  - **Mandatory Business Preconditions:** The landlord must **(1)** upload the **Tenancy Agreement** file and **(2)** explicitly check the confirmation that rent, service charge, and applicable charges have already been paid off-platform before the tenancy is created.
  - Prevents double-allocation of occupied units, generates the initial rent obligation record, and dispatches a branded **Tenancy Invitation Email** containing the tenant's activation code.
- **BR-LLD-005 — Ongoing vs. Expired Tenancies, Renewals & Shared Document Vault:**
  - Separates **Ongoing Tenancies**, **Expired / Past Tenancies**, **Registered Tenants**, and **Pending Invitations**.
  - Supports **Tenancy Renewal** workflows with updated lease dates and rent/service charge terms.
  - Provides a dedicated **Tenancy Overview & Document Vault** per tenancy to upload, download/preview, share (toggle tenant visibility), or delete supporting documents (*Signed Tenancy Agreement, Move-In Inspection, House Rules, Payment Receipts, Addenda*).

### 5.4 Maintenance, Messaging & Estate Notices
- **BR-LLD-006 — Maintenance Request Triage & Resolution (`Maintenance`):**
  - Lists all tenant-submitted repair tickets with ticket numbers, priority (*Low, Medium, High, Critical*), safety-critical escalation badges, defect photo galleries, contractor/cost notes, and status transitions (*Submitted → InProgress → TenantConfirmation / Resolved*).
- **BR-LLD-007 — Mobile-Responsive Tenant & Community Messaging (`Messages`):**
  - Features a clean split-pane / mobile master–detail chat interface with `All` and `Unread` filters, one-click **Message Tenant** initiation from any active tenancy, and a **Community Chat Room** (portfolio-wide or property-specific) with PDF/image file sharing and live typing indicators.
- **BR-LLD-008 — Targeted Notices & Announcements (`Announcements`):**
  - Enables broadcasting estate or building notices (e.g., generator servicing, water tank maintenance, security advisories) to active tenants across the portfolio or a specific property.

### 5.5 Landlord AI Assistant, Governance & SaaS Billing
- **BR-LLD-009 — Grounded Landlord AI Assistant (`AI Assistant`):**
  - Multi-thread conversational workspace persisted per organisation with a **Response Style toggle** (**Brief / Simple** 1–3 sentence answers vs. **Detailed** analysis with *"Key Takeaways & Next Steps"*) and an **Include Charts** toggle that renders inline **Donut and Bar charts** (occupancy split, rent roll vs. vacant potential, maintenance breakdown, cashflow/arrears).
  - Answers live portfolio questions (vacancies, occupied units, lease expiries, tenant directory, arrears, maintenance) strictly from the landlord's authorised organisation data.
  - Supports **Anonymized Peer Landlord Benchmarking** (comparing occupancy, typical median/average rent, service charge, and caution deposit against similar units on OgaLandLord while keeping other landlords' names, contacts, and addresses strictly private) and, when enabled on the active AI model, **Wider Public Market Comparisons** with source links.
- **BR-LLD-010 — Human-Readable Activity Trail (`Activity Trail`):**
  - Paginated audit trail translating all portfolio events (property edits, unit creation, tenancy onboarding, document uploads, maintenance updates, staff changes) into clear, everyday English sentences without raw database keys or code identifiers.
- **BR-LLD-011 — Annual Subscription Plans & Role-Based Team Management (`Subscription & Team`):**
  - Displays current plan usage against package quotas (properties, units, staff accounts, marketplace listings, monthly AI allowance) and enables online checkout/upgrade across annual landlord tiers (*Starter, Growth, Enterprise*).
  - Allows inviting and managing organisation staff members under granular roles (*Organisation Owner, Organisation Administrator, Property Manager, Finance Officer, Maintenance Officer, Property Agent*).

---

## 6. Tenant & Prospective Tenant Web Portal Requirements (`/tenant`)

### 6.1 Dashboard & Invitation Onboarding
- **BR-TNT-001 — Adaptive Tenant Dashboard (`Dashboard`):**
  - Adapts dynamically based on whether the user has an active tenancy:
    - **Existing Tenants** see their active lease summary, apartment details, contracted rent/service charge, open balance, recent announcements, open repair tickets, and multi-tenancy switcher (if renting multiple units).
    - **Prospective Tenants / House Seekers** are guided directly to **AI House Hunting**, **Verified Rentals & Fair-Rent Check**, or **Activate Invitation Code**, while lease-only tabs remain cleanly gated until a tenancy is linked.
- **BR-TNT-002 — Tenancy Invitation Code Activation (`Activate Invitation Code`):**
  - Tenants enter the invitation code received from their landlord (`POST /tenant-invitations/accept`), confirm portal consent, link their user account to the structured tenancy, and immediately unlock all tenancy tabs.

### 6.2 Lease, Agreements & Financial Transparency (Always Free for Existing Tenants)
- **BR-TNT-003 — My Tenancy & Apartment Profile (`My Tenancy & Property`):**
  - Displays full property and unit specifications, landlord/management organisation details, lease start and end dates, contracted rent, service charge, caution deposit, and recurring apartment utility bill schedules.
- **BR-TNT-004 — Tenancy Agreements & Shared Documents (`Tenancy Agreements`):**
  - Enables viewing, downloading, and acknowledging the official **Tenancy Agreement** and any supporting documents shared by the landlord (e.g., move-in inspection checklists, estate rules).
  - **Explicit Scope Rule:** The legacy *"Explain Agreement"* AI feature has been **completely removed** from the Tenant module; tenant AI usage is dedicated exclusively to House Hunting and Rental Price Intelligence.
- **BR-TNT-005 — Rent Schedule, Off-Platform Payment Ledger & Receipts (`Payments & Receipts`):**
  - Displays rent obligation schedules, recorded off-platform payments, outstanding balances, and downloadable official receipts for transparency—without charging or collecting rent/utilities through the portal.

### 6.3 Maintenance, Announcements & Resident Communications
- **BR-TNT-006 — Photo-Backed Maintenance Requests (`Maintenance Requests`):**
  - Tenants submit defect reports categorized by trade (*Plumbing, Electrical, Roofing, HVAC, Structural, Security, General*) with up to multiple uploaded defect photos, track live status updates from management, and confirm resolution once repairs are completed.
- **BR-TNT-007 — Property Announcements (`Announcements`):**
  - Chronological feed of notices published by the tenant's landlord or estate manager.
- **BR-TNT-008 — Direct Landlord Messaging & Property Community Chat Room (`Message Landlord`, `Property Chat Room`, `Notifications`):**
  - **Direct Messages:** 1-on-1 threads with the landlord/property manager supporting **PDF and image attachments only**, real-time **`typing…`** indicators, and automatic unread notification clearing upon reading.
  - **Property Chat Room & Neighbour Messaging:** Resident group chat switchable between **Portfolio-wide** (all tenants under the same landlord) and **Building-only** scope, plus a **Fellow Tenants** directory allowing optional direct peer-to-peer neighbour chats.
  - **Notification Preferences:** Configurable toggles for In-App, Email, and Push alert preferences alongside the unread-only header notification icon.

### 6.4 AI House-Hunting Assistant, Fair-Rent Check & AI Credits
- **BR-TNT-009 — Precision AI House-Hunting Assistant (`AI Assistant`):**
  - Multi-thread conversational rental discovery assistant with word-by-word Markdown streaming, matched property cards (photo gallery lightbox, **Match Score %**, asking rent, bedrooms/bathrooms, facilities, and verified source link), and clickable follow-up prompts.
  - **Explicit Nigerian State Dropdown:** Includes a synchronized **State selector** (`All States (Auto-Detect)` + all 36 States & `FCT`) in both the assistant header and search composer bar to strictly lock results to the chosen state and eliminate cross-state hallucinations.
  - **Automated Prompt Rephrasing & Strict Token Enforcement:** Every conversational query is automatically rephrased and parsed into structured search tokens (*State, City/LGA, Sub-Area/Corridor, Specific Estate, Exact/Min/Max Bedrooms, House Type/Subtype, Min/Max Budget in ₦, Rent Frequency, and Required Amenities*), enforced across OgaLandLord Verified Marketplace listings, indexed partner listings, and parallel live Nigerian property portal searches so off-state, wrong-bedroom, wrong-house-type, or over-budget listings are excluded.
- **BR-TNT-010 — Verified Rental Directory & Instant Fair-Rent Checker (`House Hunting & Rent Check`):**
  - **Rental Directory:** Filterable search across verified listings by keyword, State, minimum bedrooms, and maximum annual rent, complete with interactive photo lightboxes.
  - **Instant Fair-Rent Checker:** Standalone evaluator where any tenant can enter a State, City/LGA, Neighbourhood, Bedroom count, and quoted annual rent to receive an immediate fairness classification (*Low, Fair/Moderate, High, Very High, or Insufficient Data*), local median rent, fair range, and plain-English explanation.
- **BR-TNT-011 — Pay-As-You-Go AI Credits (`AI Credits`):**
  - Prospective and existing tenants purchase non-expiring **AI Credits** (with configurable minimum credit purchase and Paystack/Flutterwave checkout) to use the AI House-Hunting Assistant without any recurring tenant subscription.
  - Displays current credit balance, purchase history, and plain usage debit history (`creditsUsed`, `balanceAfter`, date, and request summary).
  - **Strict Confidentiality Rule:** Internal provider token counts, model names, exchange rates, provider raw spend, and platform profit-margin percentages/calculations are **never** exposed in the Tenant UI or tenant-facing API responses.

---

## 7. Explicit Business Exclusions & Guardrails Summary

| Guardrail Area | Enforced Web Application Rule |
| :--- | :--- |
| **Off-Platform Tenancy Money** | Rent, service charges, caution deposits, legal/agency fees, and utility bills are **never** collected or intermediated on OgaLandLord®. |
| **Tenant Agreement AI** | *"Explain Agreement"* AI is **disabled and removed** on the Tenant portal; Tenant AI is strictly scoped to House Hunting & Rent Fairness. |
| **Tenant Pricing Opacity** | Tenants see only credit unit price, credits purchased, credits used, and remaining credit balance—never token formulas, provider costs, or profit margins. |
| **Cross-State AI Search Lock** | Selecting a State in the Tenant AI dropdown (or naming a Nigerian corridor such as *Orchid, Lekki*) strictly excludes listings from every other state. |
| **Chat Attachments** | Strictly restricted to **PDFs and Images (`≤ 15 MB`)**; unsupported document/archive/executable types are blocked. |
| **Chat Email Escalation** | Zero immediate emails on chat send; reminder email triggers **only after 30 minutes without a reply**. |
| **Notification Bell Hygiene** | Only **unread** notifications appear under notification icons; read chats are purged from the notification log automatically. |
| **Peer Landlord Privacy** | Peer comparisons expose only aggregated/anonymized metrics—never another landlord's name, organisation, contact info, or street address. |
