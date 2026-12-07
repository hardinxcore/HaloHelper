// Ticket toolbar fit: when our extra buttons leave too little room in Halo's ticket
// button bar, shrink Halo's own "Refresh" button to its icon. The label moves to the
// tooltip and aria-label, so the button stays understandable for screen readers.
//
// Loaded before content-tickets.js. Only function declarations here: the background
// script may inject this file more than once into the same page.

// Find Halo's Refresh button in a button bar. Halo marks it with data-id="refresh";
// as a fallback, take the button whose icon is a rotate/sync arrow and that also shows
// a text label. Neither depends on the label, so every Halo language works.
function findHaloRefreshButton(buttonBar) {
    const byId = buttonBar.querySelector('button[data-id="refresh"]');
    if (byId) return byId;
    for (const button of buttonBar.querySelectorAll('button')) {
        if (button.dataset.shammam) continue; // one of ours
        const icon = button.querySelector('svg, i');
        if (!icon) continue;
        const iconName = (icon.getAttribute('data-icon') || '') + ' ' + (icon.getAttribute('class') || '');
        if (!/rotate|sync|refresh|redo/i.test(iconName)) continue;
        if (!button.textContent.trim() && !button.hasAttribute('data-hh-refresh')) continue;
        return button;
    }
    return null;
}

// One shared style sheet. The compact look is keyed on our own data attributes, which
// Halo's React rendering leaves alone (it only patches attributes it manages itself).
function ensureToolbarFitStyle() {
    if (document.getElementById('hh-toolbar-fit-style')) return;
    const style = document.createElement('style');
    style.id = 'hh-toolbar-fit-style';
    style.textContent = `
        [data-hh-refresh][data-hh-compact] {
            font-size: 0 !important;
            gap: 0 !important;
            padding-left: 0 !important;
            padding-right: 0 !important;
            width: var(--hh-refresh-size) !important;
            min-width: var(--hh-refresh-size) !important;
            justify-content: center !important;
        }
        [data-hh-refresh][data-hh-compact] svg,
        [data-hh-refresh][data-hh-compact] i {
            font-size: var(--hh-refresh-icon-size) !important;
            margin: 0 !important;
        }`;
    document.head.appendChild(style);
}

// True when the bar does not fit: it overflows, wraps onto a second line, sticks out
// of its parent, or pushes a sibling bar onto the next line. In the ticket header
// our bar shares the title row with Halo's action buttons (E-mail, Notitie, ...);
// when the row is too full, Halo moves those actions below it.
function toolbarHasNoRoom(buttonBar) {
    const barTop = buttonBar.getBoundingClientRect().top;
    const parent = buttonBar.parentElement;
    if (parent) {
        for (const sibling of parent.querySelectorAll(':scope > .buttons-container')) {
            if (sibling === buttonBar || sibling.getClientRects().length === 0) continue;
            if (sibling.getBoundingClientRect().top > barTop + 4) return true;
        }
    }

    if (buttonBar.scrollWidth > buttonBar.clientWidth + 1) return true;

    const visible = Array.from(buttonBar.children).filter(el => el.getClientRects().length > 0);
    if (visible.length > 1) {
        const firstTop = visible[0].getBoundingClientRect().top;
        if (visible.some(el => Math.abs(el.getBoundingClientRect().top - firstTop) > 4)) return true;
    }

    if (parent) {
        const barRect = buttonBar.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();
        if (barRect.left < parentRect.left - 1 || barRect.right > parentRect.right + 1) return true;
    }
    return false;
}

function setRefreshCompact(button, compact) {
    if (compact) {
        if (button.hasAttribute('data-hh-compact')) return;
        // Remember the sizes of the full button before shrinking it.
        const icon = button.querySelector('svg, i');
        if (icon) button.style.setProperty('--hh-refresh-icon-size', getComputedStyle(icon).fontSize);
        button.style.setProperty('--hh-refresh-size', button.offsetHeight + 'px');
        const label = button.textContent.trim();
        if (label && !button.hasAttribute('aria-label')) {
            button.setAttribute('aria-label', label);
            button.dataset.hhAddedLabel = 'aria';
        }
        if (label && !button.hasAttribute('title')) {
            button.setAttribute('title', label);
            button.dataset.hhAddedTitle = 'title';
        }
        button.setAttribute('data-hh-compact', '');
    } else {
        if (!button.hasAttribute('data-hh-compact')) return;
        button.removeAttribute('data-hh-compact');
        if (button.dataset.hhAddedLabel) {
            button.removeAttribute('aria-label');
            delete button.dataset.hhAddedLabel;
        }
        if (button.dataset.hhAddedTitle) {
            button.removeAttribute('title');
            delete button.dataset.hhAddedTitle;
        }
    }
}

// Show the full Refresh button when it fits, otherwise the icon only. All reads and
// writes happen in one go, before the browser paints, so nothing flickers.
function fitTicketToolbar(buttonBar) {
    const refresh = findHaloRefreshButton(buttonBar);
    if (!refresh) return;
    ensureToolbarFitStyle();
    refresh.setAttribute('data-hh-refresh', '');

    setRefreshCompact(refresh, false);
    if (toolbarHasNoRoom(buttonBar)) setRefreshCompact(refresh, true);

    // Re-fit when the window or the side panels change the room available.
    if (!buttonBar._hhFitObserver && typeof ResizeObserver === 'function') {
        let pending = false;
        buttonBar._hhFitObserver = new ResizeObserver(() => {
            if (pending) return;
            pending = true;
            requestAnimationFrame(() => {
                pending = false;
                if (buttonBar.isConnected) fitTicketToolbar(buttonBar);
            });
        });
        buttonBar._hhFitObserver.observe(buttonBar);
        if (buttonBar.parentElement) buttonBar._hhFitObserver.observe(buttonBar.parentElement);
    }
}
