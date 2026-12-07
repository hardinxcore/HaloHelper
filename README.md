# Halo Helper

A modern Chrome / Microsoft Edge extension designed to improve the workflow for engineers using **HaloPSA** and **HaloITSM**. It seamlessly adds helpful shortcuts and copy tools directly into the Halo interface.

*(This extension is open-source and can be easily configured to work with any HaloPSA or HaloITSM tenant domain).*

## ✨ Features

- **Quick Copy Buttons**: Adds specialized buttons next to the "Share" button on any Ticket page to instantly copy:
  - Formatted Ticket Link (`TICKETID // CustomerID // ORGANIZATION NAME // TICKET TITLE`)
  - Ticket Number only
  - CustomerID (smartly extracted via APIs and DOM reading)
- **Investigate in Claude**: A button with the Claude logo next to the copy buttons opens a new chat in Claude Desktop with the ticket link as prompt. With the HaloPSA connector enabled in Claude, Claude reads the ticket itself; no ticket content is put in the link. The prompt is prefilled, press Enter to send. The first time, Chrome asks whether it may open Claude.
- **Fits the button bar**: When the extra buttons leave too little room in the ticket button bar, Halo's **Refresh** button shrinks to its icon; the label stays available as tooltip and for screen readers.
- **Omnibox Search Integration**: Type `HA` followed by a space and a ticket number in your browser's address bar to instantly jump to that ticket in HaloPSA.
- **Ticket History**: Click on the extension icon to see a quick popup with your 10 most recently visited tickets.
- **Bulk Plan Date Update**: Select tickets on any ticket list page, open the native **Edit** dropdown, and choose **Set Plandate** (or **Set Plandatum** in Dutch). A modal shows each ticket's summary and current plan date. Set an absolute date or use the **+1 / +7 / +14** shift buttons to move the date relative to the current value. The modal automatically inherits the active HaloPSA theme (light or dark).
- **Awaiting Review group-select**: On the *Awaiting Review* screen, clicking any row (or its checkbox) automatically selects every other action that belongs to the same ticket. Right-click once, choose **Review** or **Do not bill**, and the action is applied to every event of that ticket at the same time. Unchecking a row in the group clears the whole group again. Can be toggled off in extension options.
- **Accessibility module** (optional, off by default): Improves HaloPSA for screen reader users. Adds the missing ARIA roles to Halo's tables (`rt-*`), dialogs, progress feed items, button bars and calendar events, and fixes dropdowns that announce "option [object Object] focused" by reading out the option's real name and context (e.g. `Jan Jansen, Voorbeeld BV/Utrecht`). Enable it under **Accessibility module** in extension options and reload Halo.
- **First name only in agent columns** (optional, off by default): In ticket lists, agent columns show just the first name instead of `Jan Jansen | Example`, so the column stays narrow. Hover over the cell to see the full name. Only the columns you list (default: `Agent, Behandelaar`) are changed, so end users in other columns keep their full name. Display only: nothing is sent to or changed in Halo.
- **Own text for "Unassigned"** (optional, off by default): In the same agent columns, show another text instead of `Unassigned`: an em dash (`—`) by default, or your own text such as `Niemand`. Hover over the cell to see the original text.
- **Secure & Fast**: Uses native Manifest V3 `MutationObserver` and Chrome's `ClipboardItem` API for instant, seamless integration. Authentication with the Halo API runs via your own active browser session cookies.

## 🚀 Installation (Developer Mode)

Since this extension is not published on the Chrome Web Store, you can install it manually in developer mode:

1. Download or git clone this repository to a folder on your computer.
2. Open Google Chrome (or Microsoft Edge) and go to `chrome://extensions/` (or `edge://extensions/`).
3. Toggle on **Developer mode** in the top right corner.
4. Click **Load unpacked**.
5. Select the folder containing the `manifest.json` file of this repository.

## ⚙️ Configuration

1. Click on the extension icon in your browser toolbar.
2. Select **Options**.
3. **Important:** Enter your company's specific Halo domain in the "Halo/ITSM Domain" input field (e.g., `company.halopsa.com`). 
4. Here you can also tweak:
   - Whether the custom copy buttons should be rendered on ticket pages.
   - The maximum amount of recent tickets saved in your history (default: 10).

## � Changelog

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
- **Bulk Plan Date in Edit menu**: The bulk plan date action now lives inside HaloPSA's native
- **Theme-aware modal**: The plan date modal automatically inherits the active HaloPSA theme (light or dark) so it blends with the rest of the UI.
- **Summary & current Plandatum in modal**: The modal table now shows each ticket's summary text and current plan date value, so you can make informed decisions.
- **Relative shift buttons (+1 / +7 / +14)**: Shift the plan date relative to the current value (or today when empty). The computed date is shown in the date picker before you apply.
- **Per-ticket updates with verification**: Each ticket is updated individually with response verification for reliable error reporting.

### v1.5 — April 2026
- **CustomerID added to copy format**: The formatted ticket link now includes `CFCustomerExternalReference` (external customer reference) as the CustomerID segment: `TICKETID // CustomerID // ORGANIZATION NAME // TICKET TITLE`.
- **Ticket history updated**: The popup ticket history now shows the same 4-part format including CustomerID.
- **Bulk Plan Date**: Initial release of the bulk plan date update feature for ticket list pages.

## �🔒 Privacy & Permissions

This extension runs completely locally in your browser. It does not contain telemetry, tracking, or outside analytics.
- `storage`: Used to save your settings and local ticket history.
- `cookies`: Used by the Service Worker to securely interface with the HaloPSA API natively.
- `tabs`/`scripting`: Used to understand when a ticket page has loaded dynamically in the Single Page Application (SPA), in order to inject the helpful copy buttons.
