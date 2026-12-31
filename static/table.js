// Event-Tabelle und Pagination für Stream und Suche
import { actionLink, h } from "./dom.js";
import { eventTime, formatTime, timeElement } from "./time.js";


function typeClass(type) {
    return type === "Warning" ? "type-warning" : "type-normal";
}

function filterLink(label, onSelect) {
    // stopPropagation: der Klick soll die Zeile nicht aufklappen
    return actionLink(label, e => { e.stopPropagation(); onSelect(); },
        { class: "filter-link", title: `Filter by ${label}` });
}

function detailsRow(ev) {
    const entries = [
        ["Message", h("span", { class: "full-message" }, ev.message || "–")],
        ["Type", ev.type || "–"],
        ["Reason", ev.reason || "–"],
        ["Count", ev.count ?? "–"],
        ["Object", `${ev.involved_kind || "?"} ${ev.namespace}/${ev.involved_name || "?"}`],
        ["Component", ev.component || "–"],
        ["Host", ev.host || "–"],
        ["First seen", formatTime(ev.first_timestamp)],
        ["Last seen", formatTime(ev.last_timestamp)],
        ["Received", formatTime(ev.created_at)],
        ["Event name", ev.name || "–"],
        ["UID", ev.uid || "–"],
    ];
    return h("tr", { class: "details-row" },
        h("td", { colspan: "5" },
            h("dl", { class: "details" }, entries.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]))));
}

function objectCell(ev, ctx) {
    const name = ev.involved_name ? filterLink(ev.involved_name, () => ctx.onName(ev.involved_name)) : "?";
    return h("td", { class: "col-object" },
        h("div", { class: "obj" },
            h("kbd", {}, ev.involved_kind || "?"),
            h("div", {},
                h("div", { class: "obj-ns" }, filterLink(ev.namespace, () => ctx.onNamespace(ev.namespace))),
                h("div", { class: "obj-name" }, name))));
}

/** Klick oder Enter/Leertaste klappt die Details unter der Zeile auf und zu. */
function attachToggle(row, ev, expanded) {
    const toggle = () => {
        // Beim Markieren von Text nicht auf- oder zuklappen
        if (String(window.getSelection() || "").length > 0) return;
        const open = !expanded.has(ev.id);
        if (open) {
            expanded.add(ev.id);
            row.after(detailsRow(ev));
        } else {
            expanded.delete(ev.id);
            if (row.nextElementSibling?.classList.contains("details-row")) row.nextElementSibling.remove();
        }
        row.setAttribute("aria-expanded", String(open));
    };
    row.addEventListener("click", toggle);
    row.addEventListener("keydown", e => {
        if (e.target === row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(); }
    });
}

/**
 * Baut die Zeilen für ein Event. ctx liefert:
 *  expanded: Set der aufgeklappten Event-IDs
 *  onNamespace(ns), onName(name): Klick auf die Filter-Links
 *  highlightAge(ev): ms seit Eingang, oder null wenn nicht hervorheben
 */
export function eventRows(ev, ctx) {
    const isOpen = ctx.expanded.has(ev.id);
    const age = ctx.highlightAge ? ctx.highlightAge(ev) : null;

    const row = h("tr", {
        class: "event-row" + (age !== null ? " is-new" : ""),
        tabindex: "0",
        "aria-expanded": String(isOpen),
        title: "Click for details",
    },
        h("td", { class: "col-time" }, timeElement(eventTime(ev))),
        h("td", { class: "col-type" }, h("span", { class: "type-pill " + typeClass(ev.type) }, ev.type || "")),
        h("td", { class: "col-reason" }, h("code", {}, ev.reason || "")),
        h("td", {},
            h("div", { class: "msg-wrap" },
                ev.count > 1 ? h("span", { class: "count-badge " + typeClass(ev.type) }, `${ev.count}x`) : null,
                h("span", { class: "msg" }, ev.message || ""))),
        objectCell(ev, ctx),
    );
    if (age !== null) row.style.setProperty("--kv-flash-delay", `-${age}ms`);

    attachToggle(row, ev, ctx.expanded);

    return isOpen ? [row, detailsRow(ev)] : [row];
}

export function messageRow(text, isError = false) {
    return h("tr", { class: "empty-row" + (isError ? " is-error" : "") }, h("td", { colspan: "5" }, text));
}

export function rangeInfo(start, shown, total) {
    if (total === 0) return "";
    return `Showing ${start + 1}–${start + shown} of ${total}`;
}

// --- Pagination ---
function pageWindow(page, pages) {
    const wanted = new Set([1, pages]);
    for (let p = page - 2; p <= page + 2; p++) if (p >= 1 && p <= pages) wanted.add(p);
    const result = [];
    let previous = 0;
    for (const p of [...wanted].sort((a, b) => a - b)) {
        if (p - previous > 1) result.push(null);
        result.push(p);
        previous = p;
    }
    return result;
}

export function renderPager(container, page, pages, onSelect) {
    container.replaceChildren();
    if (pages <= 1) return;

    const link = (label, target, { current = false, disabled = false, ariaLabel = null } = {}) => {
        if (disabled) return h("li", {}, h("span", { class: "pager-gap", "aria-disabled": "true" }, label));
        return h("li", {}, actionLink(label, () => onSelect(target),
            { "aria-current": current ? "page" : null, "aria-label": ariaLabel }));
    };

    container.append(link("‹ Prev", page - 1, { disabled: page === 1, ariaLabel: "Previous page" }));
    for (const p of pageWindow(page, pages)) {
        container.append(p === null ? link("…", 0, { disabled: true }) : link(String(p), p, { current: p === page }));
    }
    container.append(link("Next ›", page + 1, { disabled: page === pages, ariaLabel: "Next page" }));
}
