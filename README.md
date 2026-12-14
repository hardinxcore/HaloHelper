# Halo Helper

A modern Chrome / Microsoft Edge extension designed to improve the workflow for engineers using **HaloPSA** and **HaloITSM**. It seamlessly adds helpful shortcuts and copy tools directly into the Halo interface.

*(This extension is open-source and can be easily configured to work with any HaloPSA or HaloITSM tenant domain).*

## ✨ Features

- **Quick Copy Buttons**: Adds specialized buttons next to the "Share" button on any Ticket page to instantly copy:
  - Formatted Ticket Link (`TICKETID // CustomerID // ORGANIZATION NAME // TICKET TITLE`)
  - Ticket Number only
  - CustomerID (smartly extracted via APIs and DOM reading)
- **Investigate in Claude**: A button with the Claude logo, left of the copy buttons, opens a new chat in Claude Desktop with the ticket link as prompt. With the HaloPSA connector enabled in Claude, Claude reads the ticket itself; no ticket content is put in the link. The prompt is prefilled, press Enter to send. The first time, Chrome asks whether it may open Claude.
- **Fits the button bar**: When the extra buttons leave too little room in the ticket button bar, Halo's **Refresh** button shrinks to its icon; the label stays available as tooltip and for screen readers.
- **Omnibox Search Integration**: Type `HA` followed by a space and a ticket number in your browser's address bar to instantly jump to that ticket in HaloPSA.
- **Ticket History**: Click on the extension icon to see a quick popup with your 10 most recently visited tickets.
- **Bulk Plan Date Update**: Select tickets on any ticket list page, open the native **Edit** dropdown, and choose **Set Plandate** (or **Set Plandatum** in Dutch). A modal shows each ticket's summary and current plan date. Set an absolute date or use the **+1 / +7 / +14** shift buttons to move the date relative to the current value. The modal automatically inherits the active HaloPSA theme (light or dark).
- **Awaiting Review group-select**: On the *Awaiting Review* screen, clicking any row (or its checkbox) automatically selects every other action that belongs to the same ticket. Right-click once, choose **Review** or **Do not bill**, and the action is applied to every event of that ticket at the same time. Unchecking a row in the group clears the whole group again. Can be toggled off in extension options.
- **Accessibility module** (optional, off by default): Improves HaloPSA for screen reader users. Adds the missing ARIA roles to Halo's tables (`rt-*`), dialogs, progress feed items, button bars and calendar events, and fixes dropdowns that announce "option [object Object] focused" by reading out the option's real name and context (e.g. `Jan Jansen, Voorbeeld BV/Utrecht`). Enable it under **Accessibility module** in extension options and reload Halo.
- **First name only in agent columns** (optional, off by default): In ticket lists, agent columns show just the first name instead of `Jan Jansen | Example`, so the column stays narrow. Hover over the cell to see the full name. Only the columns you list (default: `Agent, Behandelaar`) are changed, so end users in other columns keep their full name. Display only: nothing is sent to or changed in Halo.
- **Own text for "Unassigned"** (optional, off by default): In the same agent columns, show another text instead of `Unassigned`: an em dash (`—`) by default, or your own text such as `Niemand`. Hover over the cell to see the original text.
- **Secure & Fast**: Uses native Manifest V3 `MutationObserver` and Chrome's `ClipboardItem` API for instant, seamless integration. Authentication with the Halo API runs via your own active browser session cookies.

## 🚀 Installation

Install **Halo Helper** from the [Chrome Web Store](https://chromewebstore.google.com/detail/hjblcjbmccibamffbgkdcnidjgohpkml) (also works in Microsoft Edge).

### Developer mode

To run the code from this repository instead:

1. Download or git clone this repository to a folder on your computer.
2. Open Google Chrome (or Microsoft Edge) and go to `chrome://extensions/` (or `edge://extensions/`).
3. Toggle on **Developer mode** in the top right corner.
4. Click **Load unpacked**.
5. Select the folder containing the `manifest.json` file of this repository.

## 📦 Publishing to the Chrome Web Store

Publishing is automated for the `release` branch only. Work happens on `main`; to release, bump `version` in `manifest.json`, then merge `main` into `release`. The workflow [`.github/workflows/publish-chrome-web-store.yml`](.github/workflows/publish-chrome-web-store.yml) then:

1. builds the package with [`scripts/package-extension.sh`](scripts/package-extension.sh) (an allowlist of runtime files, written to `dist/`);
2. skips the upload if tag `v<version>` already exists (that version is already published);
3. uploads the package and submits it for review via the [Chrome Web Store API v2](https://developer.chrome.com/docs/webstore/using-api); Google publishes it after approval;
4. tags the commit `v<version>`.

Until the variables below are set, the workflow only builds the package (downloadable as a workflow artifact). You can build the same package locally with `scripts/package-extension.sh`.

### One-time setup

No keys or secrets are stored in GitHub: the workflow signs in to Google with [Workload Identity Federation](https://github.com/google-github-actions/auth#workload-identity-federation-through-a-service-account), using GitHub's short-lived OIDC token.

1. **Store item.** The extension is already in the store (item ID `hjblcjbmccibamffbgkdcnidjgohpkml`); the API can only update existing items. Note the publisher ID from the [Developer Dashboard](https://chrome.google.com/webstore/devconsole/) under *Publisher → Settings*. The store only accepts a higher `version` than the one it has, so `main` must contain everything that is in the store before the first automated release.
2. **Google Cloud.** In a Google Cloud project, enable the *Chrome Web Store API*, the *IAM Service Account Credentials API* (the workflow uses it to get a short-lived access token for the service account), the *Security Token Service API* and the *Identity and Access Management (IAM) API* (both needed for Workload Identity Federation):

   ```bash
   gcloud services enable chromewebstore.googleapis.com iamcredentials.googleapis.com sts.googleapis.com iam.googleapis.com
   ```

   Then create a service account without keys. Add the service account's e-mail address in the Developer Dashboard under *Account* (one service account per publisher).
3. **Workload Identity Federation.** Create a workload identity pool with a GitHub OIDC provider (`https://token.actions.githubusercontent.com`) that only accepts this repository's `release` branch, and let that repository impersonate the service account:

   ```bash
   gcloud iam workload-identity-pools create github --location=global
   gcloud iam workload-identity-pools providers create-oidc halohelper \
     --location=global --workload-identity-pool=github \
     --issuer-uri=https://token.actions.githubusercontent.com \
     --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref \
     --attribute-condition="assertion.repository=='hardinxcore/HaloHelper' && assertion.ref=='refs/heads/release'"
   gcloud iam service-accounts add-iam-policy-binding <SERVICE_ACCOUNT_EMAIL> \
     --role=roles/iam.workloadIdentityUser \
     --member="principalSet://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github/attribute.repository/hardinxcore/HaloHelper"
   ```
4. **GitHub.** Create the environment `chrome-web-store` (*Settings → Environments*), limit its deployment branches to `release` and optionally add required reviewers to approve each upload. Add these environment **variables** (they are identifiers, not secrets):

   | Variable | Value |
   |---|---|
   | `CWS_PUBLISHER_ID` | Publisher ID, from the Developer Dashboard under *Publisher → Settings* |
   | `CWS_EXTENSION_ID` | `hjblcjbmccibamffbgkdcnidjgohpkml` |
   | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github/providers/halohelper` |
   | `GCP_SERVICE_ACCOUNT` | The service account's e-mail address |
5. **Branch.** Create the `release` branch from `main`.

Dependabot ([`.github/dependabot.yml`](.github/dependabot.yml)) keeps the pinned GitHub Actions up to date, with a 3-day cooldown for new releases.

## ⚙️ Configuration

1. Click on the extension icon in your browser toolbar.
2. Select **Options**.
3. **Important:** Enter your company's specific Halo domain in the "Halo/ITSM Domain" input field (e.g., `company.halopsa.com`).
4. Click **Save**. **Reset** discards unsaved changes.

All settings and their defaults:

| Setting | Default | What it does |
|---|---|---|
| Halo/ITSM Domain | *(empty)* | Your Halo address, used for API calls and the `HA` omnibox search. |
| Add "formatted copy" button to ticket page | On | Shows the Quick Copy buttons on ticket pages. |
| Number of tickets to keep in history | `10` | How many recent tickets the popup remembers. |
| Replace date slashes (/) with dashes (-) | On | Shows dates such as `14/04/2026` as `14-04-2026`. |
| Show only first name in agent columns | Off | Shortens agent names in ticket lists to the first name. |
| Agent column headers (comma separated) | `Agent, Behandelaar` | The columns the two agent-column options apply to. |
| Replace "Unassigned" in agent columns | Off | Shows other text instead of `Unassigned` in those columns. |
| Text to show instead of "Unassigned" | `—` | The replacement text. |
| Enable Plandate module | On | Adds **Set Plandate** to the **Edit** menu on ticket lists. |
| Plandate custom field ID | `239` | The ID of your plan date custom field in Halo. |
| Plandate column name in ticket list | `Plandatum` | The column header of that field in ticket lists. |
| Group-select rows by ticket ID on click | On | Awaiting Review group-select. |
| Screen reader fixes | Off | Accessibility module; reload Halo after changing. |

## 📝 Changelog

### v1.11.2 — 2026-12-14
- **Claude button first**: The Claude button now sits to the left of the copy buttons.

### v1.11.1 — 2026-12-07
- No changes for users: preparation for publishing through the Chrome Web Store.

### v1.11.0 — 2026-12-07
- **First name only in agent columns**: New option to show only the agent's first name in ticket list columns such as *Agent* or *Behandelaar*. The full name stays available as tooltip. Off by default; the column headers can be set in extension options.
- **Own text for "Unassigned"**: New option to show an em dash (`—`) or your own text instead of `Unassigned` in those agent columns. Off by default.

### v1.10.2 — 2026-12-07
- **Documentation**: The accessibility example now uses a made-up name.

### v1.10.1 — 2026-12-07
- **Compact Refresh button**: When the ticket button bar runs out of room, Halo's Refresh button shows only its icon, so all buttons stay on one line.

### v1.10.0 — 2026-12-07
- **Investigate in Claude**: New button on ticket pages that opens a new Claude Desktop chat with the link to the ticket, so Claude can look into it right away.

### v1.9.1 — 2026-11-12
- **New icon**: The extension icon now uses HaloPSA's new blue logo instead of the old red one.

### v1.9.0 — 2026-11-11
- **Accessibility module**: New optional module for screen reader users. Halo's tables, dialogs, progress feed and button bars get proper ARIA roles, and dropdowns (such as the end-user picker on a new ticket) announce the option's name instead of "[object Object]", also after selecting an option. Off by default; enable it in extension options.

### v1.8.1 — 2026-11-11
- **Quick Copy buttons work again after the November 2026 HaloPSA update**: Halo now renders its icons as Font Awesome 6 SVGs, so the buttons were no longer added next to the Share button.
- **No more Share menu on hover**: The copy buttons are placed outside Halo's new Share wrapper, so hovering or clicking them no longer opens the Share menu.
- **Works with multiple Halo tabs**: The buttons now appear in every in-app Halo tab, and each button copies the ticket number of its own tab.
- **New ticket-number icon**: The ticket-number button uses a ticket icon, because the hashtag icon is no longer part of Halo's icon set.

### v1.8 — May 2026
- **Awaiting Review group-select**: New module on the *Awaiting Review* invoice screen. Clicking a row (or its checkbox) automatically selects every other row that shares the same ticket ID, so a single right-click → **Review** / **Do not bill** applies to every event of that ticket at once. Toggle the feature on/off in extension options.

### v1.7 — April 2026
- **Date format fix**: All dates displayed by HaloPSA with slashes (e.g. `14/04/2026`) are automatically replaced with dashes (`14-04-2026`) for improved readability. This can be toggled off in extension options.
- **Configurable Plandate module**: The Plandate custom field ID, column name, and module toggle are now configurable in extension options. Defaults remain unchanged (field 239, column "Plandatum", enabled).
- **Quick Copy button tooltips**: The copy buttons on ticket pages now show descriptive tooltips on hover.

### v1.6 — April 2026
- **Bulk Plan Date in Edit menu**: The bulk plan date action now lives inside HaloPSA's native **Edit** dropdown on ticket list pages.
- **Theme-aware modal**: The plan date modal automatically inherits the active HaloPSA theme (light or dark) so it blends with the rest of the UI.
- **Summary & current Plandatum in modal**: The modal table now shows each ticket's summary text and current plan date value, so you can make informed decisions.
- **Relative shift buttons (+1 / +7 / +14)**: Shift the plan date relative to the current value (or today when empty). The computed date is shown in the date picker before you apply.
- **Per-ticket updates with verification**: Each ticket is updated individually with response verification for reliable error reporting.

### v1.5 — April 2026
- **CustomerID added to copy format**: The formatted ticket link now includes `CFCustomerExternalReference` (external customer reference) as the CustomerID segment: `TICKETID // CustomerID // ORGANIZATION NAME // TICKET TITLE`.
- **Ticket history updated**: The popup ticket history now shows the same 4-part format including CustomerID.
- **Bulk Plan Date**: Initial release of the bulk plan date update feature for ticket list pages.

## 🔒 Privacy & Permissions

This extension runs completely locally in your browser. It does not contain telemetry, tracking, or outside analytics. The only exception is the optional **Investigate in Claude** button: when you click it, Claude Desktop opens with the ticket link as prefilled prompt (see the [privacy policy](PRIVACY_POLICY.md)).
- `storage`: Used to save your settings and local ticket history.
- `cookies`: Used by the Service Worker to securely interface with the HaloPSA API natively.
- `tabs`/`scripting`: Used to understand when a ticket page has loaded dynamically in the Single Page Application (SPA), in order to inject the helpful copy buttons.
