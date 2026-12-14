// Halo is a SPA – the window persists across in-app navigations while the URL
// changes via history.pushState.  We set up ONE persistent MutationObserver that
// re-evaluates the current page type on every (debounced) DOM mutation so that
// buttons appear/disappear correctly without needing re-injection from background.
(function initHaloExtension() {
    // Only set up once per page lifetime
    if (window._haloExtensionActive) return;
    window._haloExtensionActive = true;

    // --- Continuously track selected ticket IDs so we have them BEFORE any click ---
    // HaloPSA deselects checkboxes when focus moves away from the table, so we
    // snapshot on every change event.
    window._haloSelectedTickets = [];

    document.addEventListener('change', (event) => {
        const target = event.target;
        if (!target || !target.matches || !target.matches('input[type="checkbox"]')) return;
        // Debounce slightly to let React finish updating
        clearTimeout(window._haloSelectionTimer);
        window._haloSelectionTimer = setTimeout(() => {
            window._haloSelectedTickets = collectSelectedTickets();
        }, 50);
    }, true);

    // ============================================================
    //  Awaiting Review: group-select rows by ticket ID
    // ============================================================
    // Design notes:
    // - Listeners sit at BUBBLE phase. React/HaloPSA already commits the
    //   user's own click before our extension logic runs, which avoids
    //   double-toggling the source row.
    // - We filter on `event.isTrusted` so the synthetic clicks our sync
    //   dispatches can't re-enter our own handlers.
    // - A 50 ms setTimeout defers the sync to the next macrotask, giving
    //   HaloPSA's React state and URL (selid/selparentid) time to settle
    //   before we start extending the selection.
    // - The sync first tries `cb.click()` (cheap, works for normal React
    //   onChange checkboxes). If it stalls for even one pass we switch to
    //   dispatching a Ctrl+click on the row body — that's the gesture
    //   HaloPSA's row click handler treats as "add to selection".
    let _haloAwaitingReviewSyncing = false;

    function nextFrame() {
        return new Promise(resolve => requestAnimationFrame(resolve));
    }

    // Find every row of `ticketId` whose checkbox doesn't match `desired`.
    function findOutOfSyncRows(ticketId, idColIndex, desired) {
        const out = [];
        const rows = document.querySelectorAll('.rt-tr-group');
        for (const r of rows) {
            if (getRowTicketId(r, idColIndex) !== ticketId) continue;
            const cb = r.querySelector('input[type="checkbox"]');
            if (!cb) continue;
            if (cb.checked !== desired) out.push({ row: r, cb });
        }
        return out;
    }

    // Dispatch a synthetic Ctrl+click on the row body. HaloPSA reads this
    // as "extend the current selection by this row" — the same gesture as
    // a user holding Ctrl. We aim at a cell with no link/button inside so
    // we don't trigger a navigation as a side effect.
    function dispatchCtrlRowClick(row) {
        const cells = row.querySelectorAll('.rt-td');
        let target = null;
        for (const c of cells) {
            if (!c.querySelector('a, button, select, input, label')) {
                target = c;
                break;
            }
        }
        if (!target) target = row;
        const opts = { bubbles: true, cancelable: true, ctrlKey: true, button: 0 };
        target.dispatchEvent(new MouseEvent('mousedown', opts));
        target.dispatchEvent(new MouseEvent('mouseup', opts));
        target.dispatchEvent(new MouseEvent('click', opts));
    }

    async function syncRowGroupByTicketId(ticketId, idColIndex, desired) {
        if (_haloAwaitingReviewSyncing) return;
        if (!ticketId || idColIndex < 0) return;

        _haloAwaitingReviewSyncing = true;
        try {
            const MAX_PASSES = 60;
            let prevCount = -1;
            let stuckPasses = 0;
            let strategy = 'cb';  // 'cb' = checkbox click, 'row' = Ctrl+click on row body

            for (let pass = 0; pass < MAX_PASSES; pass++) {
                const out = findOutOfSyncRows(ticketId, idColIndex, desired);
                if (out.length === 0) break;

                // Stuck detection: if the unsynced count didn't shrink this
                // pass, the strategy isn't working. Switch to row click
                // immediately, and after 3 total stuck passes give up.
                if (prevCount !== -1 && out.length >= prevCount) {
                    stuckPasses++;
                    if (strategy === 'cb') {
                        strategy = 'row';
                        stuckPasses = 0;
                    } else if (stuckPasses >= 3) {
                        showAwaitingReviewNotice(
                            `Kon ${out.length} rij(en) van ticket ${ticketId} niet selecteren. Klik nogmaals om verder te gaan.`
                        );
                        break;
                    }
                } else {
                    stuckPasses = 0;
                }
                prevCount = out.length;

                const { row, cb } = out[0];
                if (strategy === 'cb') {
                    cb.click();
                } else {
                    dispatchCtrlRowClick(row);
                }

                // Yield a full frame so HaloPSA's React can run its handler,
                // commit state, and (optionally) re-render before we look
                // at the live DOM again.
                await nextFrame();
            }
        } finally {
            _haloAwaitingReviewSyncing = false;
        }
    }

    // Schedule a deferred sync. Captures ticket/column identifiers NOW
    // (before any re-render moves things around) and runs the async sync
    // after a small delay so HaloPSA finishes processing the user's click.
    function scheduleSync(row, desired) {
        const idColIndex = findIdColumnIndex();
        const ticketId = getRowTicketId(row, idColIndex);
        if (!ticketId) return;
        setTimeout(() => syncRowGroupByTicketId(ticketId, idColIndex, desired), 50);
    }

    // User clicked a checkbox directly. The change event is what tells us.
    // isTrusted=true filters out the synthetic change events our own
    // cb.click() calls would otherwise re-fire.
    document.addEventListener('change', (event) => {
        if (!event.isTrusted) return;
        if (window._haloAwaitingReviewEnabled === false) return;
        if (!isAwaitingReviewPage()) return;
        if (_haloAwaitingReviewSyncing) return;

        const target = event.target;
        if (!target || !target.matches || !target.matches('input[type="checkbox"]')) return;

        const row = target.closest('.rt-tr-group');
        if (!row) return;

        scheduleSync(row, target.checked);
    }, true);

    // User clicked anywhere on a row body. Bubble phase so HaloPSA's own
    // row click handler runs first; we then extend the selection.
    document.addEventListener('click', (event) => {
        if (!event.isTrusted) return;
        if (window._haloAwaitingReviewEnabled === false) return;
        if (!isAwaitingReviewPage()) return;
        if (_haloAwaitingReviewSyncing) return;

        const target = event.target;
        if (!target || !target.closest) return;

        // Checkbox direct clicks: the change listener above handles them.
        if (target.matches && target.matches('input[type="checkbox"]')) return;

        // Don't hijack clicks on interactive controls.
        if (target.closest('a, button, select, textarea, input, label')) return;
        if (target.closest('.dropdown, .menu, [role="menu"], [role="option"]')) return;

        const row = target.closest('.rt-tr-group');
        if (!row) return;

        scheduleSync(row, true);
    }, false);  // bubble

    // Small unobtrusive notice for sync failures. Fades after a few seconds.
    function showAwaitingReviewNotice(message) {
        let notice = document.querySelector('#ShammamAwaitingReviewNotice');
        if (!notice) {
            notice = document.createElement('div');
            notice.id = 'ShammamAwaitingReviewNotice';
            notice.style.cssText = 'position:fixed;right:16px;bottom:64px;z-index:2147483647;background:#1f2937;color:#fff;padding:10px 14px;border-radius:6px;font-size:13px;max-width:360px;box-shadow:0 2px 10px rgba(0,0,0,0.3);';
            document.body.appendChild(notice);
        }
        notice.textContent = message;
        clearTimeout(notice._hideTimeout);
        notice._hideTimeout = setTimeout(() => { notice.remove(); }, 5000);
    }

    let lastCheckedHref = '';

    const schedulePageCheck = createDebouncedCallback(async () => {
        const currentHref = window.location.href;
        const hrefChanged = currentHref !== lastCheckedHref;
        lastCheckedHref = currentHref;

        const localStorage = await chrome.storage.local.get();

        // Cache configured Plandate column name for collectSelectedTickets()
        window._haloPlanDateFieldName = localStorage.haloPlanDateFieldName || 'Plandatum';

        // Cache awaiting-review-module toggle (default: enabled)
        window._haloAwaitingReviewEnabled = localStorage.haloAwaitingReviewEnabled !== false;

        // --- Single ticket page: copy buttons ---
        if (localStorage.haloAddFormattedCopyButton !== false) {
            // Halo renders Font Awesome 6 as inline SVG (<svg class="svg-inline--fa fa-share-nodes">)
            // since the Nov 2026 update; older versions used <i class="fa fa-share-alt">.
            // Halo keeps inactive in-app tabs in the DOM (hidden), so there can be several
            // Share buttons: only add our buttons next to the visible one(s), and check
            // per button bar whether they are already there.
            const ticketIdInUrl = new URLSearchParams(window.location.search).get('id');
            if (ticketIdInUrl) {
                document.querySelectorAll('button .fa-share-nodes, button .fa-share-alt').forEach(shareITag => {
                    const shareButton = shareITag.closest('button');
                    if (!shareButton || shareButton.getClientRects().length === 0) return; // hidden tab
                    const buttonBar = shareButton.closest('.buttons-container') || shareButton.parentElement;
                    if (!buttonBar.querySelector('[data-shammam="link"]')) {
                        AddShammamCopyButton(shareITag, localStorage);
                    }
                    // Our buttons take room: shrink Halo's Refresh button when the bar
                    // gets too full (content-toolbar.js).
                    if (typeof fitTicketToolbar === 'function') fitTicketToolbar(buttonBar);
                });
            }
        }

        // --- Ticket list page: inject into Edit dropdown (if Plandate module enabled) ---
        if (isTicketListPage() && localStorage.haloPlanDateEnabled !== false) {
            injectEditMenuPlanDate();
            // Add keyboard shortcut for bulk plan date update (Alt+P)
            if (!window._haloPlanDateShortcutAdded) {
                window._haloPlanDateShortcutAdded = true;
                console.log('[HaloHelper] Adding keyboard shortcut for Plandate');
                document.addEventListener('keydown', (e) => {
                    if (e.altKey && e.code === 'KeyP') {
                        console.log('[HaloHelper] Shortcut Alt+P triggered');
                        e.preventDefault();
                        onBulkPlanDateClicked();
                    }
                });
            }
        }

        // --- Replace date slashes with dashes across the entire page ---
        if (localStorage.haloPlanDateDashes !== false) {
            replaceDateSlashes();
        }

        // --- Ticket list page: first name only / own text for "Unassigned" in agent columns (opt-in) ---
        const agentFirstNameOnly = localStorage.haloAgentFirstNameOnly === true;
        const agentUnassignedText = localStorage.haloAgentUnassignedReplace === true
            ? (localStorage.haloAgentUnassignedText || '').trim() : '';
        if ((agentFirstNameOnly || agentUnassignedText) && isTicketListPage()) {
            shortenAgentNames(localStorage.haloAgentColumnNames || 'Agent, Behandelaar', {
                firstNameOnly: agentFirstNameOnly,
                unassignedText: agentUnassignedText
            });
        }
    }, 150);

    const observer = new MutationObserver(() => {
        schedulePageCheck();
    });

    observer.observe(document.body, { childList: true, subtree: true });

    // Run immediately on first injection
    schedulePageCheck();
})();

// ============================================================
//  Utility
// ============================================================

/** Parse DD/MM/YYYY or YYYY-MM-DD into a Date */
function parseDMY(str) {
    if (!str) return null;
    const dmy = str.trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    const iso = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return null;
}

function createDebouncedCallback(callback, waitMs) {
    let timeoutId = null;
    return function debouncedCallback() {
        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = setTimeout(() => { timeoutId = null; callback(); }, waitMs);
    };
}

// ============================================================
//  Page type detection
// ============================================================

function isTicketListPage() {
    if (/\/tickets(\/|\?|$)/i.test(window.location.pathname)) return true;
    if (/\/tickets(\/|\?|$)/i.test(window.location.hash)) return true;
    // DOM fallback: .rt-tr-group rows with ticket IDs
    const rows = document.querySelectorAll('.rt-tr-group[id]');
    if (rows.length >= 1) return true;
    return false;
}

// Awaiting Review page: e.g. /invoices?mainview=invoicereview
function isAwaitingReviewPage() {
    const url = (window.location.href || '').toLowerCase();
    if (url.includes('mainview=invoicereview')) return true;
    if (url.includes('/invoicereview')) return true;
    return false;
}

// Find the index of the "ID" column in the visible React-table header.
// Matches the exact label "ID" (case-insensitive) so we don't accidentally
// pick up "Action ID", "Customer ID", etc.
function findIdColumnIndex() {
    const headers = document.querySelectorAll('.rt-thead .rt-th');
    for (let i = 0; i < headers.length; i++) {
        if (headers[i].textContent.trim().toLowerCase() === 'id') return i;
    }
    return -1;
}

// Extract the numeric ticket ID from a row's "ID" cell.
// The cell also contains the row's checkbox, but the checkbox has no text,
// so textContent normally gives us just the digits. We pull the first
// sequence of 4+ digits to stay tolerant of unexpected extras (whitespace,
// icons, hidden spans, etc.) — strictly requiring "all digits, nothing
// else" used to silently drop rows from the group.
function getRowTicketId(row, idColIndex) {
    if (!row || idColIndex < 0) return null;
    const cells = row.querySelectorAll('.rt-td');
    if (idColIndex >= cells.length) return null;
    const text = cells[idColIndex].textContent;
    const match = text && text.match(/\d{4,}/);
    return match ? match[0] : null;
}

// ============================================================
//  Date formatting  (replace slashes with dashes in all date fields)
// ============================================================

const DATE_SLASH_RE = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g;

function replaceDateSlashes() {
    // Walk ALL text nodes on the page and replace date-pattern slashes with dashes.
    // Uses a TreeWalker for efficiency and to avoid touching non-text DOM.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            // Quick pre-filter: skip nodes that can't contain a date with slashes
            if (!node.nodeValue || !node.nodeValue.includes('/')) return NodeFilter.FILTER_REJECT;
            if (!DATE_SLASH_RE.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
            DATE_SLASH_RE.lastIndex = 0; // reset after .test()
            // Skip script/style/textarea content
            const tag = node.parentElement && node.parentElement.tagName;
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'INPUT')
                return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        }
    });

    let node;
    while (node = walker.nextNode()) {
        // Replace only the slash separators inside date patterns, not all slashes
        node.nodeValue = node.nodeValue.replace(DATE_SLASH_RE, '$1-$2-$3');
    }
}

// ============================================================
//  Agent columns: show only the first name, own text for "Unassigned"
// ============================================================
// Agent names look like "Jan Jansen | Example", which makes the agent column wide
// and truncated. Display only: the cell text is shortened in this browser, the full
// name stays available as tooltip. Optionally "Unassigned" is shown as another text
// (default an em dash "—"), with "Unassigned" as tooltip. Nothing is sent to or changed in Halo.
// Only the configured columns are touched: end users in other columns (e.g. "User")
// use the same "Name | Company" pattern and must stay as they are.

// Avatar/initials elements to leave alone. Halo renders an agent cell as
// .list-avatar-holder > .list-avatar (picture) + .list-avatar-text (name), so match
// the picture part only, not every class that contains "avatar".
const AGENT_SKIP_SELECTOR = '.list-avatar, .profile-circle, .avatar, [class*="initials"]';

// columnNames: comma separated header labels, e.g. "Agent, Behandelaar"
// options: { firstNameOnly: boolean, unassignedText: string ('' = leave "Unassigned") }
function shortenAgentNames(columnNames, options = { firstNameOnly: true, unassignedText: '' }) {
    const wanted = (columnNames || '')
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean);
    if (wanted.length === 0) return;

    // A page can hold more than one table: match header indices per table.
    document.querySelectorAll('.rt-thead').forEach(thead => {
        const indices = [];
        thead.querySelectorAll('.rt-th').forEach((h, idx) => {
            if (wanted.includes(h.textContent.trim().toLowerCase())) indices.push(idx);
        });
        if (indices.length === 0) return;

        const table = thead.closest('.rt-table') || thead.parentElement || document;
        table.querySelectorAll('.rt-tr-group').forEach(row => {
            const cells = row.querySelectorAll('.rt-td');
            for (const idx of indices) {
                if (cells[idx]) shortenAgentCell(cells[idx], options);
            }
        });
    });
}

// The text node that holds the name: the longest non-empty text in the cell,
// skipping avatar/initials elements (e.g. a "JJ" bubble next to the name).
function findAgentNameNode(cell) {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
            const skip = node.parentElement && node.parentElement.closest(AGENT_SKIP_SELECTOR);
            if (skip && cell.contains(skip)) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        }
    });
    let best = null;
    let node;
    while (node = walker.nextNode()) {
        if (!best || node.nodeValue.trim().length > best.nodeValue.trim().length) best = node;
    }
    return best;
}

function clearAgentCellMarker(cell) {
    delete cell.dataset.halohelperAgent;
    delete cell.dataset.halohelperAgentShown;
    cell.removeAttribute('title');
}

function shortenAgentCell(cell, options) {
    const nameNode = findAgentNameNode(cell);
    const current = nameNode ? nameNode.nodeValue.trim() : '';

    if (cell.dataset.halohelperAgent === '1') {
        // Already changed and not changed since: nothing to do (idempotent).
        if (current === cell.dataset.halohelperAgentShown) return;
        // Halo reused the row (scrolling/paging) and put new text in: start over.
        clearAgentCellMarker(cell);
    }

    if (!nameNode || !current) return;

    const original = current.replace(/\s+/g, ' ');
    let shown;
    if (original.toLowerCase() === 'unassigned') {
        shown = options.unassignedText;
    } else if (options.firstNameOnly) {
        // "Jan Jansen | Example" -> "Jan Jansen" -> "Jan"
        shown = original.split(/\s*\|/)[0].trim().split(' ')[0];
    }
    if (!shown || shown === current) return;

    nameNode.nodeValue = shown;
    cell.setAttribute('title', original);
    cell.dataset.halohelperAgent = '1';
    cell.dataset.halohelperAgentShown = shown;
}

// ============================================================
//  Selection tracking  (reads .rt-tr-group rows with checked checkboxes)
// ============================================================

function collectSelectedTickets() {
    const tickets = [];

    // Read configured column name (set by schedulePageCheck via storage)
    const planDateColName = (window._haloPlanDateFieldName || 'Plandatum').toLowerCase();

    // Dynamically find column indices by scanning header text
    const headers = document.querySelectorAll('.rt-thead .rt-th');
    let summaryIdx = -1, plandatumIdx = -1;
    headers.forEach((h, idx) => {
        const text = h.textContent.trim().toLowerCase();
        if (text === 'summary') summaryIdx = idx;
        if (text === planDateColName) plandatumIdx = idx;
    });

    const rows = document.querySelectorAll('.rt-tr-group[id]');
    for (const row of rows) {
        const cb = row.querySelector('input[type="checkbox"]');
        if (!cb || !cb.checked) continue;
        const ticketId = row.id.replace(/^0+/, '');
        if (!ticketId || !/^\d+$/.test(ticketId)) continue;

        const cells = row.querySelectorAll('.rt-td');
        const summary = summaryIdx >= 0 && cells[summaryIdx]
            ? cells[summaryIdx].textContent.trim() : '';
        const plandatum = plandatumIdx >= 0 && cells[plandatumIdx]
            ? cells[plandatumIdx].textContent.trim() : '';

        tickets.push({ id: ticketId, summary, plandatum });
    }
    return tickets;
}

// ============================================================
//  Edit dropdown menu injection
// ============================================================

function injectEditMenuPlanDate() {
    // Find the Edit dropdown menu (only visible when tickets are selected)
    const dropdown = document.querySelector('.ui.button.dropdown.hoveropen.bigButton');
    if (!dropdown) return;
    const menu = dropdown.querySelector('.menu');
    if (!menu) return;

    // Already injected?
    if (menu.querySelector('#ShammamPlanDateMenuItem')) return;

    const isEnglish = (document.documentElement.lang || '').toLowerCase().startsWith('en');
    const label = isEnglish ? 'Set Plandate' : 'Set Plandatum';

    const item = document.createElement('div');
    item.id = 'ShammamPlanDateMenuItem';
    item.setAttribute('role', 'option');
    item.setAttribute('class', 'item');
    item.innerHTML = '<i class="fa fa-calendar"></i>' + label;

    item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Close the dropdown menu
        menu.classList.remove('visible');
        dropdown.classList.remove('active', 'visible');
        onBulkPlanDateClicked();
    });

    menu.appendChild(item);
}

// ============================================================
//  Modal UI  (inherits site theme via computed styles)
// ============================================================

function getSiteThemeColors() {
    const row = document.querySelector('.rt-tr-group');
    const header = document.querySelector('.rt-thead');
    const menuItem = document.querySelector('.ui.button.dropdown .menu .item');
    const glowBtn = document.querySelector('.glow-btn');

    const rowS = row ? getComputedStyle(row) : null;
    const headerS = header ? getComputedStyle(header) : null;
    const menuS = menuItem ? getComputedStyle(menuItem) : null;
    const glowS = glowBtn ? getComputedStyle(glowBtn) : null;
    const bodyS = getComputedStyle(document.body);

    return {
        bg: rowS ? rowS.backgroundColor : '#fff',
        text: menuS ? menuS.color : bodyS.color,
        muted: 'rgba(0,0,0,0.5)',
        headerBg: headerS ? headerS.backgroundColor : '#fafafa',
        border: 'rgba(34,36,38,0.15)',
        accent: glowS ? glowS.backgroundColor : '#00b5e2',
        font: menuS ? menuS.fontFamily : 'inherit',
    };
}

function showBulkPlanDateModal(tickets) {
    const existing = document.querySelector('#ShammamBulkModal');
    if (existing) existing.remove();

    const c = getSiteThemeColors();
    const isEnglish = (document.documentElement.lang || '').toLowerCase().startsWith('en');
    const defaultDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

    const overlay = document.createElement('div');
    overlay.id = 'ShammamBulkModal';
    overlay.style.cssText = `position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;font-family:${c.font};`;

    const ticketRows = tickets.map(t =>
        `<tr style="border-bottom:1px solid ${c.border};">
            <td style="padding:6px 10px;color:${c.accent};font-weight:600;">${escapeHtml(t.id)}</td>
            <td style="padding:6px 10px;color:${c.text};max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(t.summary || '—')}</td>
            <td style="padding:6px 10px;color:${c.muted};">${escapeHtml(t.plandatum || '—')}</td>
        </tr>`
    ).join('');

    overlay.innerHTML = `
        <div style="background:${c.bg};border:1px solid ${c.border};border-radius:8px;padding:24px;width:620px;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 4px 24px rgba(0,0,0,0.15);">
            <h3 style="margin:0 0 16px;color:${c.text};font-size:16px;">
                <i class="fa fa-calendar" style="margin-right:8px;color:${c.accent};"></i>
                ${isEnglish ? 'Bulk update Plandate' : 'Bulk update Plandatum'}
            </h3>

            <div style="margin-bottom:14px;">
                <label style="color:${c.muted};font-size:13px;display:block;margin-bottom:6px;">${isEnglish ? 'New plan date' : 'Nieuwe plandatum'}</label>
                <input type="date" id="ShammamBulkDateInput" value="${defaultDate}"
                    style="background:${c.bg};border:1px solid ${c.border};color:${c.text};padding:8px 12px;border-radius:4px;font-size:14px;width:100%;box-sizing:border-box;">
            </div>

            <div style="margin-bottom:14px;">
                <label style="color:${c.muted};font-size:13px;display:block;margin-bottom:6px;">${isEnglish ? 'Or shift relative to current date' : 'Of verschuif relatief aan huidige datum'}</label>
                <div style="display:flex;gap:8px;">
                    <button class="shammam-shift-btn" data-days="1" style="background:${c.bg};border:1px solid ${c.border};color:${c.accent};padding:6px 14px;border-radius:4px;cursor:pointer;font-size:13px;">+1</button>
                    <button class="shammam-shift-btn" data-days="7" style="background:${c.bg};border:1px solid ${c.border};color:${c.accent};padding:6px 14px;border-radius:4px;cursor:pointer;font-size:13px;">+7</button>
                    <button class="shammam-shift-btn" data-days="14" style="background:${c.bg};border:1px solid ${c.border};color:${c.accent};padding:6px 14px;border-radius:4px;cursor:pointer;font-size:13px;">+14</button>
                </div>
            </div>

            <div style="flex:1;overflow-y:auto;margin-bottom:14px;border:1px solid ${c.border};border-radius:4px;">
                <table style="width:100%;border-collapse:collapse;font-size:13px;">
                    <thead>
                        <tr style="background:${c.headerBg};">
                            <th style="padding:8px 10px;text-align:left;color:${c.text};font-weight:600;">Ticket</th>
                            <th style="padding:8px 10px;text-align:left;color:${c.text};font-weight:600;">Summary</th>
                            <th style="padding:8px 10px;text-align:left;color:${c.text};font-weight:600;">Plandatum</th>
                        </tr>
                    </thead>
                    <tbody>${ticketRows}</tbody>
                </table>
            </div>

            <div id="ShammamBulkStatus" style="display:none;margin-bottom:10px;padding:8px 10px;border-radius:4px;font-size:13px;"></div>

            <div style="display:flex;justify-content:flex-end;gap:10px;">
                <button id="ShammamBulkCancel" style="background:transparent;border:1px solid ${c.border};color:${c.muted};padding:8px 20px;border-radius:4px;cursor:pointer;font-size:13px;">Cancel</button>
                <button id="ShammamBulkApply" style="background:${c.accent};border:none;color:#fff;padding:8px 20px;border-radius:4px;cursor:pointer;font-size:13px;font-weight:600;">Apply</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    let updateMode = { absoluteDate: defaultDate, relativeDays: null };

    const dateInput = overlay.querySelector('#ShammamBulkDateInput');
    dateInput.addEventListener('change', () => {
        updateMode = { absoluteDate: dateInput.value, relativeDays: null };
        overlay.querySelectorAll('.shammam-shift-btn').forEach(b => {
            b.style.background = c.bg; b.style.fontWeight = 'normal';
        });
    });

    overlay.querySelectorAll('.shammam-shift-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const days = parseInt(btn.getAttribute('data-days'), 10);

            // Compute shifted date: use the current date input value, or
            // the earliest plandatum from the selected tickets, or today
            let base = dateInput.value ? new Date(dateInput.value) : null;
            if (!base || isNaN(base.getTime())) {
                // Try earliest plandatum from tickets
                for (const t of tickets) {
                    if (!t.plandatum) continue;
                    const parsed = parseDMY(t.plandatum);
                    if (parsed && (!base || parsed < base)) base = parsed;
                }
            }
            if (!base || isNaN(base.getTime())) base = new Date();

            base.setDate(base.getDate() + days);
            const iso = base.toISOString().slice(0, 10);
            dateInput.value = iso;
            updateMode = { absoluteDate: iso, relativeDays: null };

            overlay.querySelectorAll('.shammam-shift-btn').forEach(b => {
                b.style.background = c.bg; b.style.fontWeight = 'normal';
            });
            btn.style.background = c.headerBg;
            btn.style.fontWeight = '600';
        });
    });

    overlay.querySelector('#ShammamBulkCancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    overlay.querySelector('#ShammamBulkApply').addEventListener('click', () => {
        executeBulkUpdate(tickets, updateMode, overlay);
    });
}

async function executeBulkUpdate(tickets, updateMode, overlay) {
    const applyBtn = overlay.querySelector('#ShammamBulkApply');
    const cancelBtn = overlay.querySelector('#ShammamBulkCancel');
    const statusDiv = overlay.querySelector('#ShammamBulkStatus');

    if (!updateMode.absoluteDate && updateMode.relativeDays == null) {
        statusDiv.style.display = 'block';
        statusDiv.style.background = '#fff0f0';
        statusDiv.style.color = '#db2828';
        statusDiv.textContent = 'Please select a date or a relative shift.';
        return;
    }

    applyBtn.disabled = true;
    applyBtn.textContent = 'Updating...';
    cancelBtn.disabled = true;
    statusDiv.style.display = 'block';
    statusDiv.style.background = '#f0f8ff';
    statusDiv.style.color = '#00b5e2';
    statusDiv.textContent = `Updating ${tickets.length} ticket(s)...`;

    try {
        // Send tickets with their current plandatum values from the DOM
        // so the background script can compute relative shifts without GET
        const ticketData = tickets.map(t => ({ id: t.id, plandatum: t.plandatum || '' }));
        const response = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                action: 'bulkUpdatePlanDate',
                ticketIds: tickets.map(t => t.id),
                ticketData: ticketData,
                absoluteDate: updateMode.absoluteDate,
                relativeDays: updateMode.relativeDays
            }, (result) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else if (!result) {
                    reject(new Error('No response from extension'));
                } else if (result.error) {
                    reject(new Error(result.error));
                } else {
                    resolve(result);
                }
            });
        });

        if (response.failureCount === 0) {
            statusDiv.style.background = '#f0fff0';
            statusDiv.style.color = '#21ba45';
            statusDiv.textContent = `Successfully updated ${response.successCount} ticket(s).`;
        } else {
            const failedDetails = response.results.filter(r => !r.success).map(r => `${r.ticketId}: ${r.error || 'Unknown error'}`).join('\n');
            statusDiv.style.background = '#fff0f0';
            statusDiv.style.color = '#db2828';
            statusDiv.style.whiteSpace = 'pre-wrap';
            statusDiv.textContent = `Updated ${response.successCount}/${tickets.length}.\n${failedDetails}`;
        }

        applyBtn.textContent = 'Done';
        applyBtn.disabled = false;
        cancelBtn.disabled = false;
        cancelBtn.textContent = 'Close';

        if (response.failureCount === 0) {
            setTimeout(() => {
                overlay.remove();
                const refreshBtn = document.querySelector('button.solidbutton.fabtn[title="Refresh"]');
                if (refreshBtn) {
                    refreshBtn.click();
                } else {
                    window.location.reload();
                }
            }, 1500);
        }
    } catch (error) {
        statusDiv.style.background = '#fff0f0';
        statusDiv.style.color = '#db2828';
        statusDiv.textContent = `Error: ${error.message}`;
        applyBtn.textContent = 'Retry';
        applyBtn.disabled = false;
        cancelBtn.disabled = false;
    }
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ============================================================
//  Click handler
// ============================================================

function onBulkPlanDateClicked() {
    // Use live selection first, fall back to stored snapshot
    let tickets = collectSelectedTickets();
    if (tickets.length === 0) {
        tickets = window._haloSelectedTickets || [];
    }

    if (tickets.length === 0) {
        showBulkPlanDateNotice('Select at least one ticket first.');
        return;
    }

    showBulkPlanDateModal(tickets);
}

function showBulkPlanDateNotice(message) {
    let notice = document.querySelector('#ShammamBulkPlanDateNotice');
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'ShammamBulkPlanDateNotice';
        notice.style.cssText = 'position:fixed;right:16px;bottom:64px;z-index:2147483647;background:#1f2937;color:#fff;padding:10px 14px;border-radius:6px;font-size:13px;max-width:320px;box-shadow:0 2px 10px rgba(0,0,0,0.3);';
        document.body.appendChild(notice);
    }
    notice.textContent = message;
    clearTimeout(notice._hideTimeout);
    notice._hideTimeout = setTimeout(() => { notice.remove(); }, 4500);
}

function createShammamButton(kind, iconClass, title) {
    let icon = document.createElement('i');
    icon.setAttribute('class', 'fa ' + iconClass);
    let button = document.createElement('button');
    button.dataset.shammam = kind;
    button.setAttribute('class', 'solidbutton fabtn notext');
    button.setAttribute('title', title);
    button.appendChild(icon);
    return button;
}

// The Claude button uses the Claude logo instead of a Font Awesome icon. The logo is a
// monochrome mask filled with currentColor, so it follows Halo's (dark) theme like the
// other icons do.
function createClaudeButton() {
    let icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    const logo = 'url("' + chrome.runtime.getURL('images/claude.png') + '")';
    Object.assign(icon.style, {
        display: 'inline-block',
        width: '1em',
        height: '1em',
        verticalAlign: '-0.125em',
        backgroundColor: 'currentColor',
        maskImage: logo,
        maskSize: 'contain',
        maskRepeat: 'no-repeat',
        maskPosition: 'center'
    });
    let button = document.createElement('button');
    button.dataset.shammam = 'claude';
    button.setAttribute('class', 'solidbutton fabtn notext');
    button.setAttribute('title', 'Investigate ticket in a new Claude chat');
    button.setAttribute('aria-label', 'Investigate ticket in a new Claude chat');
    button.appendChild(icon);
    return button;
}

// Swap the icon of one of our buttons. Halo's Font Awesome replaces the <i> with an
// <svg>, so look the icon up inside the button each time instead of keeping a reference.
function setShammamIcon(button, iconClass, title) {
    let icon = button && button.querySelector('svg, i');
    if (!icon) return;
    icon.setAttribute('class', 'fa ' + iconClass);
    if (title !== undefined) icon.setAttribute('title', title);
}

async function AddShammamCopyButton(shareITag, localStorage) {

    // Buttons are identified by data-shammam (not by id): with several Halo tabs open
    // there can be several sets of buttons on the page at once.
    let linkButton = createShammamButton('link', 'fa-link', 'Copy formatted ticket link');
    let numberButton = createShammamButton('number', 'fa-ticket', 'Copy ticket number');
    let accountButton = createShammamButton('account', 'fa-building', 'Copy customer account ID');
    let claudeButton = createClaudeButton();

    // Add new elements to DOM
    // Since the Nov 2026 update Halo wraps the Share button in a <div> with its own
    // hover/click handlers that open the share menu. Insert our buttons after that
    // wrapper (the direct child of .buttons-container), not inside it; on older
    // layouts the Share button itself is the direct child.
    let shareButton = shareITag.closest('button');
    let anchor = shareButton.closest('.buttons-container > *') || shareButton;
    // Order: Claude, link, account, number. Each after() puts the button directly
    // after the anchor, so insert them right to left.
    anchor.after(numberButton);
    anchor.after(accountButton);
    anchor.after(linkButton);
    anchor.after(claudeButton);

    // Get ticket ID from page URL
    let url = new URL(window.location.href);
    let urlSearchParams = new URLSearchParams(url.search);
    let ticketId = urlSearchParams.get('id');
    ticketId = ticketId.replace(/^0+/, ''); // Remove leading 0 otherwise javascript treats this as an octal number

    // Bind to this tab's ticket now: with several Halo tabs open, window.location
    // may point at another ticket by the time the button is clicked.
    const claudeTicketLink = 'https://' + (localStorage.haloDomain || window.location.host) + '/ticket?id=' + ticketId;
    claudeButton.addEventListener('click', function() {
        OpenTicketInClaude(claudeTicketLink);
    });

    // Make api call using message passing to background script
    let ticket = null;
    try {
        ticket = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                action: 'getTicket',
                ticketId: ticketId
            }, (response) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else if (response.error) {
                    reject(new Error(response.error));
                } else {
                    resolve(response.ticket);
                }
            });
        });

        // Extract "Externe referentie klant" (KLANTID) from ticket custom fields
        // Prefer exact field name: CFCustomerExternalReference
        let klantId = null;
        if (ticket.customfields && Array.isArray(ticket.customfields)) {
            for (const field of ticket.customfields) {
                if (!field) continue;
                const fieldName = (field.name || field.fieldname || field.label || field.id || '').toString().toLowerCase();

                // Primary match requested by user
                const isExactExternalRefField = fieldName === 'cfcustomerexternalreference';

                // Fallback match for tenants using translated/custom labels
                const isFallbackMatch =
                    fieldName.includes('externe referentie') ||
                    fieldName.includes('klantid') ||
                    fieldName.includes('external reference');

                if (isExactExternalRefField || isFallbackMatch) {
                    const val = (field.value || '').toString().trim();
                    if (val && val !== '0') {
                        klantId = val;
                        break;
                    }
                }
            }
        }

        // Store ticket data securely without string injection
        linkButton.ticketData = {
            domain: localStorage.haloDomain,
            id: ticketId,
            klantId: klantId,
            client: ticket.client_name,
            summary: ticket.summary
        };
        
        numberButton.ticketData = {
            id: ticketId
        };

        // Use secure event listeners instead of onclick attributes
        linkButton.addEventListener('click', function() {
            const data = this.ticketData;
            ShammamCopy(data.domain, data.id, data.klantId, data.client, data.summary, this);
        });
        
        numberButton.addEventListener('click', function() {
            ShammamCopyNumber(this.ticketData.id, this);
        });
    } catch (error) {
        console.error('Error fetching ticket data:', error);
        // Still add the buttons even if API call fails - use secure event listeners
        linkButton.addEventListener('click', function() {
            ShammamCopy(localStorage.haloDomain, ticketId, null, 'Error loading client', 'Error loading summary', this);
        });
        
        numberButton.addEventListener('click', function() {
            ShammamCopyNumber(ticketId, this);
        });
    }

    // Try to find the "Customer ID for Accounting Integration" / $ACCOUNTSID efficiently
    // Prefer values already present in the ticket payload. Only if not found do a client API call.
    let accountId = null;
    if (ticket) {
        try {
            // quick heuristic search inside ticket object for common keys/fields
            function searchForAccountId(obj) {
                if (!obj || typeof obj !== 'object') return null;
                for (let k in obj) {
                    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
                    try {
                        let val = obj[k];
                        if (val == null) continue;
                        let key = k.toString().toLowerCase();
                        if (key.includes('accountsid') || key.includes('accounts_id') || key.includes('customerid') || key.includes('customer_id') || key.includes('customer id') || key.includes('account id')) {
                            if (typeof val === 'string' || typeof val === 'number') return val.toString();
                        }
                        // custom fields often come as arrays/objects
                        if (typeof val === 'string' && (key.includes('customer') || key.includes('account'))) {
                            // value-only heuristics
                            if (/^[0-9\-]+$/.test(val)) return val;
                        }
                        if (typeof val === 'object') {
                            let r = searchForAccountId(val);
                            if (r) return r;
                        }
                    } catch (e) { }
                }
                return null;
            }

            accountId = searchForAccountId(ticket);
            console.log('Account ID search result:', accountId);
            console.log('Ticket client_id:', ticket?.client_id);
        } catch (e) { 
            console.error('Error searching for account ID:', e);
            accountId = null; 
        }
    }

    // If accountId was found in the ticket payload, wire a direct copy action.
    if (accountId != null) {
        accountButton.accountId = accountId;
        accountButton.addEventListener('click', function() {
            ShammamCopyAccountDirect(this.accountId, this);
        });
    }
    else if (ticket && ticket.client_id != null) {
        // otherwise lazy-load client details when button is clicked
        accountButton.clientData = {
            domain: localStorage.haloDomain,
            clientId: ticket.client_id
        };
        accountButton.addEventListener('click', async function() {
            try {
                await ShammamCopyAccountFetch(this.clientData.domain, this.clientData.clientId, this);
            } catch (error) {
                console.error('Error in account fetch:', error);
                ShammamCopyAccountNotFound(this);
            }
        });
    }
    else {
        // no place to look up the account id
        accountButton.addEventListener('click', function() {
            ShammamCopyAccountNotFound(this);
        });
    }
}

async function ShammamCopy(HaloDomain, TicketId, KlantId, TicketClient, TicketSummary, button) {
    // Build the ticket link and description from the parameters passed
    let ticketLink = 'https://' + HaloDomain + '/ticket?id=' + TicketId;
    
    // Format: TICKETID // KLANTID // ORGANIZATION NAME // TICKET TITLE
    let ticketDescription = TicketId;
    ticketDescription += KlantId != null ? ' // ' + KlantId : '';
    ticketDescription += TicketClient != null ? ' // ' + TicketClient : '';
    ticketDescription += TicketSummary != null ? ' // ' + TicketSummary : '';

    try {
        const htmlContent = `<a href="${ticketLink}" style="font-size:12pt">${ticketDescription}</a>`;
        
        const clipboardItem = new ClipboardItem({
            'text/html': new Blob([htmlContent], { type: 'text/html' }),
            'text/plain': new Blob([ticketDescription], { type: 'text/plain' })
        });
        
        await navigator.clipboard.write([clipboardItem]);
    } catch (err) {
        console.error('Failed to copy: ', err);
        // Fallback for older browsers
        CopyPlainTextToClipboard(ticketDescription);
    }

    // Change styling of Shammam button to a check mark
    setShammamIcon(button, 'fa-check-circle');

    // After a couple seconds revert Shammam button back to normal styling
    setTimeout(() => {
        setShammamIcon(button, 'fa-link');
    }, 3000);
}

function ShammamCopyNumber(TicketId, button) {
    // Copy ticket number as trimmed plaintext using modern Clipboard API with fallback
    CopyPlainTextToClipboard(TicketId);

    // Change styling of number button to a check mark
    setShammamIcon(button, 'fa-check-circle');

    // After a couple seconds revert number button back to normal styling
    let p = new Promise((resolve, reject) => {
        setTimeout(resolve, 3000);
    }).then(() => {
        setShammamIcon(button, 'fa-ticket');
    });
}

// Open a new chat in Claude Desktop with only the ticket link as prompt. Claude reads
// the ticket itself through the HaloPSA connector, so no ticket content ends up in the
// URL. Claude Desktop handles claude:// links; the prompt is prefilled, not sent.
function OpenTicketInClaude(ticketLink) {
    const claudeUrl = 'claude://claude.ai/new?q=' + encodeURIComponent(ticketLink);
    // An anchor click hands the custom scheme to the OS without leaving the Halo page.
    const a = document.createElement('a');
    a.href = claudeUrl;
    a.rel = 'noopener';
    a.click();
}

// Copy account id directly (value already known)
function ShammamCopyAccountDirect(AccountId, button) {
    // Copy account id as trimmed plaintext using modern Clipboard API with fallback
    CopyPlainTextToClipboard(AccountId);

    // Change styling of account button to a check mark
    setShammamIcon(button, 'fa-check-circle');

    // After a couple seconds revert account button back to building icon
    let p = new Promise((resolve, reject) => {
        setTimeout(resolve, 3000);
    }).then(() => {
        setShammamIcon(button, 'fa-building');
    });
}

// Helper: copy trimmed plaintext to clipboard, use navigator.clipboard when possible with a safe fallback
function CopyPlainTextToClipboard(text) {
    let s = '' + (text == null ? '' : text);
    s = s.trim();

    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(s).catch(() => {
            // fallback to execCommand if writeText fails
            let ta = document.createElement('textarea');
            ta.value = s;
            // ensure out of view and not influence layout
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            ta.style.top = '0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (e) { }
            ta.remove();
        });
        return;
    }

    // fallback for older browsers
    let textarea = document.createElement('textarea');
    textarea.value = s;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try { document.execCommand('copy'); } catch (e) { }
    textarea.remove();
}

// Fetch client details and try to extract the account id ($ACCOUNTSID / Customer ID for Accounting Integration)
async function ShammamCopyAccountFetch(HaloDomain, ClientId, button) {
    try {
        // Show spinner/feedback by swapping icon
        setShammamIcon(button, 'fa-spinner fa-spin');

        console.log('Fetching client data for ID:', ClientId, 'on domain:', HaloDomain);

        // Request client data from background script
        const client = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                action: 'getClient',
                clientId: ClientId
            }, (response) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else if (response.error) {
                    reject(new Error(response.error));
                } else if (response.client) {
                    resolve(response.client);
                } else {
                    reject(new Error('No client data received'));
                }
            });
        });

        console.log('Client data received:', client);
        console.log('Client data keys:', Object.keys(client));

        // Enhanced search for the account ID in client data
        function searchForAccountId(obj, path = '') {
            if (!obj || typeof obj !== 'object') return null;
            
            // First, check if this is a customfields array similar to what we do for tickets
            if (Array.isArray(obj)) {
                console.log(`Searching in array at ${path}, length:`, obj.length);
                for (let i = 0; i < obj.length; i++) {
                    let field = obj[i];
                    if (field && typeof field === 'object') {
                        // HaloPSA custom fields often have structure like {name: "Field Name", value: "Field Value"}
                        if (field.name && field.value) {
                            let fieldName = field.name.toString().toLowerCase();
                            console.log(`Checking custom field: ${field.name} = ${field.value}`);
                            if (fieldName.includes('account') || fieldName.includes('customer') || 
                                fieldName.includes('client id') || fieldName.includes('accounts') ||
                                fieldName.includes('integration') || fieldName.includes('external') ||
                                fieldName.includes('erp') || fieldName.includes('billing')) {
                                let value = field.value.toString().trim();
                                if (value && value !== '0' && value !== '' && !/^[0\s]*$/.test(value)) {
                                    console.log(`Found account ID in custom field: ${value} (field: ${field.name})`);
                                    return value;
                                }
                            }
                        }
                        // Also check if it has id/label structure
                        if (field.id && field.label && field.value) {
                            let fieldLabel = field.label.toString().toLowerCase();
                            console.log(`Checking labeled field: ${field.label} = ${field.value}`);
                            if (fieldLabel.includes('account') || fieldLabel.includes('customer') || 
                                fieldLabel.includes('client id') || fieldLabel.includes('accounts') ||
                                fieldLabel.includes('integration') || fieldLabel.includes('external') ||
                                fieldLabel.includes('erp') || fieldLabel.includes('billing')) {
                                let value = field.value.toString().trim();
                                if (value && value !== '0' && value !== '' && !/^[0\s]*$/.test(value)) {
                                    console.log(`Found account ID in labeled field: ${value} (label: ${field.label})`);
                                    return value;
                                }
                            }
                        }
                        // Recursively search nested objects
                        let r = searchForAccountId(field, `${path}[${i}]`);
                        if (r) return r;
                    }
                }
                return null;
            }
            
            // Standard object property search
            for (let k in obj) {
                if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
                try {
                    let val = obj[k];
                    if (val == null) continue;
                    let key = k.toString().toLowerCase();
                    let currentPath = path ? `${path}.${k}` : k;
                    
                    console.log(`Checking property: ${currentPath} = ${val}`);
                    
                    // Enhanced search patterns for account IDs
                    if (key.includes('accountsid') || key.includes('accounts_id') || 
                        key.includes('customerid') || key.includes('customer_id') || 
                        key.includes('customer id') || key.includes('account id') ||
                        key.includes('cfaccountsid') || key.includes('cf_accountsid') ||
                        key.includes('cfcustomerid') || key.includes('cf_customerid') ||
                        key === 'cf1' || key === 'cf2' || key === 'cf3' || key === 'cf4' || key === 'cf5' ||
                        key.includes('customfield') || key.includes('custom_field') ||
                        key.includes('external') || key.includes('integration') ||
                        key.includes('erp') || key.includes('billing') || key.includes('account')) {
                        if (typeof val === 'string' || typeof val === 'number') {
                            let stringVal = val.toString().trim();
                            if (stringVal && stringVal !== '0' && stringVal !== '' && !/^[0\s]*$/.test(stringVal)) {
                                console.log(`Found potential account ID: ${stringVal} at ${currentPath}`);
                                return stringVal;
                            }
                        }
                    }
                    
                    // Look for numeric values in likely fields that might contain account IDs
                    if (typeof val === 'string' && (key.includes('customer') || key.includes('account') || key.includes('cf') || key.includes('field'))) {
                        // Enhanced value-only heuristics for account IDs
                        if (/^[0-9]{3,15}$/.test(val.trim()) && val.trim() !== '0') {
                            console.log(`Found potential numeric account ID: ${val} at ${currentPath}`);
                            return val.trim();
                        }
                    }
                    
                    // Recursively search nested objects and arrays
                    if (typeof val === 'object') {
                        let r = searchForAccountId(val, currentPath);
                        if (r) return r;
                    }
                } catch (e) { 
                    console.log(`Error searching in ${currentPath}:`, e);
                }
            }
            return null;
        }

        let accountId = searchForAccountId(client);
        console.log('Final account ID found:', accountId);

        if (accountId != null && accountId !== '0') {
            ShammamCopyAccountDirect(accountId, button);
            return;
        }

        // if still not found, show not found feedback
        console.log('Account ID not found in client data, showing not found feedback');
        ShammamCopyAccountNotFound(button);
    }
    catch (e) {
        console.log('Error fetching client for account id:', e);
        
        // Show more helpful error message
        setShammamIcon(button, 'fa-exclamation-triangle', 'Could not fetch client data. The account ID may need to be found manually.');
        
        // Revert to building icon after a while
        setTimeout(() => {
            setShammamIcon(button, 'fa-building', 'Copy account ID');
        }, 5000); // Longer timeout to show the error
    }
}

function ShammamCopyAccountNotFound(button) {
    setShammamIcon(button, 'fa-question-circle', 'Account ID not found automatically. Check client details manually.');

    // Show a more helpful message in console
    console.log('Account ID not found. You may need to:');
    console.log('1. Check the client record in HaloPSA for custom fields containing the account ID');
    console.log('2. Look for fields like "Customer ID", "Account ID", "External ID", or "ERP ID"');
    console.log('3. Update the search function if the field has a different name');

    // revert icon after a while
    let p = new Promise((resolve, reject) => {
        setTimeout(resolve, 5000);
    }).then(() => {
        setShammamIcon(button, 'fa-building', 'Copy customer account ID');
    });
}