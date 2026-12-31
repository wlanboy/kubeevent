// Stream-Tab: Live-Events per Server-Sent Events
import { $ } from "./dom.js";
import { rememberState } from "./router.js";
import { eventRows, messageRow, rangeInfo, renderPager } from "./table.js";
import { parseTime } from "./time.js";


const STREAM_PAGE_SIZE = 20;
const STREAM_RETRY_MS = 5000;
const HIGHLIGHT_MS = 4000;
// Dieselben Spalten wie FTS_COLUMNS in kubeevents/db.py, ein Test vergleicht beide Listen
const FILTER_FIELDS = ["message", "name", "involved_name", "involved_kind", "namespace", "reason", "type", "component", "host"];

const stream = {
    events: [],
    limit: 100,
    page: 1,
    paused: false,
    pending: 0,
    source: null,
    retryTimer: null,
    arrivedAt: new Map(),
    expanded: new Set(),
};

const streamCtx = {
    expanded: stream.expanded,
    onNamespace: value => setStreamFilter(value),
    onName: value => setStreamFilter(value),
    highlightAge: ev => {
        const arrived = stream.arrivedAt.get(ev.id);
        if (arrived === undefined) return null;
        const age = Date.now() - arrived;
        return age < HIGHLIGHT_MS ? age : null;
    },
};

const STATUS_LABELS = {
    connecting: "Connecting…",
    live: "Live",
    reconnecting: "Reconnecting…",
    disconnected: "Disconnected – retrying",
};

function setStatus(state) {
    const el = $("connStatus");
    el.dataset.state = state;
    el.textContent = STATUS_LABELS[state];
}

/** Neueste zuerst, wie der Server-Snapshot (created_at, dann id). */
function byReceivedDesc(a, b) {
    const diff = (parseTime(b.created_at)?.getTime() ?? 0) - (parseTime(a.created_at)?.getTime() ?? 0);
    return diff !== 0 ? diff : b.id - a.id;
}

export function connectStream() {
    if (stream.source) stream.source.close();
    clearTimeout(stream.retryTimer);
    setStatus("connecting");

    const source = new EventSource(`/events/stream?limit=${stream.limit}`);
    stream.source = source;

    source.onopen = () => setStatus("live");

    source.addEventListener("snapshot", e => {
        stream.events = JSON.parse(e.data);
        stream.arrivedAt.clear();
        renderStreamIfIdle(0);
    });

    source.addEventListener("append", e => {
        const known = new Set(stream.events.map(ev => ev.id));
        const fresh = JSON.parse(e.data).filter(ev => !known.has(ev.id));
        if (fresh.length === 0) return;

        const now = Date.now();
        fresh.forEach(ev => stream.arrivedAt.set(ev.id, now));
        stream.events = fresh.concat(stream.events).sort(byReceivedDesc).slice(0, stream.limit);
        renderStreamIfIdle(fresh.length);
    });

    source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) {
            setStatus("disconnected");
            stream.retryTimer = setTimeout(connectStream, STREAM_RETRY_MS);
        } else {
            setStatus("reconnecting");
        }
    };
}

function selectionInside(element) {
    const selection = window.getSelection();
    return selection && !selection.isCollapsed && element.contains(selection.anchorNode);
}

/** Bei Pause oder markiertem Text nur zählen, sonst neu zeichnen. */
function renderStreamIfIdle(newCount) {
    if (stream.paused || selectionInside($("streamBody"))) {
        stream.pending += newCount;
        updatePauseButton();
        return;
    }
    renderStream();
}

document.addEventListener("selectionchange", () => {
    if (stream.pending > 0 && !stream.paused && !selectionInside($("streamBody"))) renderStream();
});

function streamMatches(ev, filter) {
    if (!filter) return true;
    return FILTER_FIELDS.some(field => ev[field]?.toLowerCase().includes(filter));
}

function renderStream() {
    stream.pending = 0;
    const now = Date.now();
    for (const [id, arrived] of stream.arrivedAt) {
        if (now - arrived >= HIGHLIGHT_MS) stream.arrivedAt.delete(id);
    }
    const ids = new Set(stream.events.map(ev => ev.id));
    for (const id of stream.expanded) if (!ids.has(id)) stream.expanded.delete(id);

    const filter = $("streamFilter").value.trim().toLowerCase();
    const filtered = stream.events.filter(ev => streamMatches(ev, filter));
    const pages = Math.max(1, Math.ceil(filtered.length / STREAM_PAGE_SIZE));
    stream.page = Math.min(stream.page, pages);
    const start = (stream.page - 1) * STREAM_PAGE_SIZE;
    const pageItems = filtered.slice(start, start + STREAM_PAGE_SIZE);

    let rows;
    if (pageItems.length > 0) rows = pageItems.flatMap(ev => eventRows(ev, streamCtx));
    else if (stream.events.length > 0) rows = [messageRow("No events match the filter.")];
    else rows = [messageRow("Waiting for events…")];
    $("streamBody").replaceChildren(...rows);

    renderPager($("streamPagination"), stream.page, pages, p => { stream.page = p; renderStream(); });
    $("streamInfo").textContent = rangeInfo(start, pageItems.length, filtered.length)
        + (filter && filtered.length ? ` (filtered from ${stream.events.length})` : "");
    updatePauseButton();
}

function updatePauseButton() {
    const button = $("streamPause");
    button.setAttribute("aria-pressed", String(stream.paused));
    if (stream.paused) button.textContent = stream.pending > 0 ? `Resume (${stream.pending} new)` : "Resume";
    else button.textContent = "Pause";
}

function setStreamFilter(value) {
    $("streamFilter").value = value;
    stream.page = 1;
    rememberState("stream", { filter: value });
    renderStream();
    $("streamFilter").scrollIntoView({ behavior: "smooth", block: "center" });
}

$("streamFilter").addEventListener("input", e => {
    stream.page = 1;
    rememberState("stream", { filter: e.target.value });
    renderStream();
});

$("streamClear").addEventListener("click", () => {
    $("streamFilter").value = "";
    stream.page = 1;
    rememberState("stream", {});
    renderStream();
});

$("streamPause").addEventListener("click", () => {
    stream.paused = !stream.paused;
    if (stream.paused) updatePauseButton();
    else renderStream();
});

$("limitSelect").addEventListener("change", e => {
    stream.limit = parseInt(e.target.value, 10);
    stream.page = 1;
    connectStream();
});

/** Übernimmt den Filter aus der URL und zeichnet neu. */
export function showStream(params) {
    const filter = params.get("filter") || "";
    if ($("streamFilter").value !== filter) {
        $("streamFilter").value = filter;
        stream.page = 1;
    }
    renderStream();
}
