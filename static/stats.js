// Stats-Tab
import { $, actionLink, h } from "./dom.js";
import { navigate } from "./router.js";


const STATS_REFRESH_MS = 30000;

let statsTimer = null;
let statsController = null;

export function updateStatsTimer(active) {
    clearInterval(statsTimer);
    statsTimer = active ? setInterval(() => { if (!document.hidden) loadStats(); }, STATS_REFRESH_MS) : null;
}

async function loadStats() {
    const hours = $("statsRange").value;
    statsController?.abort();
    const controller = new AbortController();
    statsController = controller;
    $("statsRefresh").setAttribute("aria-busy", "true");

    try {
        const res = await fetch(`/events/stats?hours=${encodeURIComponent(hours)}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`server responded with HTTP ${res.status}`);
        renderStats(await res.json());
        $("statsUpdated").textContent = `Updated ${new Date().toLocaleTimeString()} · refreshes every ${STATS_REFRESH_MS / 1000}s`;
    } catch (e) {
        if (e.name === "AbortError") return;
        $("statsUpdated").textContent = `Loading stats failed: ${e.message}`;
    } finally {
        if (statsController === controller) $("statsRefresh").removeAttribute("aria-busy");
    }
}

function tile(label, value, variant = "", note = null) {
    return h("article", { class: `tile ${variant}` },
        h("small", {}, label),
        h("h3", {}, String(value)),
        note ? h("small", { class: "muted" }, note) : null);
}

function topList(title, rows, emptyText) {
    return h("article", {},
        h("header", {}, h("strong", {}, title)),
        rows.length === 0
            ? h("p", { class: "muted" }, emptyText)
            : h("table", { class: "striped" },
                h("tbody", {}, rows.map(r => h("tr", {}, h("td", {}, r.label), h("td", { class: "num" }, r.count))))));
}

function renderTiles(s) {
    const warnings = s.by_type.Warning || 0;
    const share = s.total ? Math.round((warnings / s.total) * 100) : 0;
    return h("div", { class: "tiles" },
        tile("Events", s.total, "accent"),
        tile("Warnings", warnings, warnings > 0 ? "warn" : "", s.total ? `${share}% of all events` : null),
        tile("Namespaces", s.namespaces),
        tile("Watch restarts", s.watcher.restarts, s.watcher.restarts > 0 ? "warn" : "", "since app start"),
        tile("Watch errors", s.watcher.errors, s.watcher.errors > 0 ? "error" : "", "since app start"),
    );
}

function renderTopLists(s) {
    const range = String(s.hours);
    const searchLink = (text, params) => actionLink(text, () => navigate("search", { type: "Warning", range, ...params }));
    const warningList = (title, rows) => topList(title, rows, "No warnings in this time window.");

    return h("div", { class: "top-lists" },
        warningList("Namespaces with most warnings",
            s.top_warning_namespaces.map(r => ({
                label: searchLink(r.namespace, { ns: r.namespace }),
                count: r.count,
            }))),
        warningList("Most frequent warning reasons",
            s.top_warning_reasons.map(r => ({
                label: r.reason ? searchLink(r.reason, { q: r.reason }) : "(none)",
                count: r.count,
            }))),
        warningList("Objects with most warnings",
            s.top_warning_objects.map(r => ({
                label: h("span", {},
                    searchLink(r.name || "?", { q: r.name || "", ns: r.namespace }),
                    h("span", { class: "sub" }, `${r.kind || "?"} · ${r.namespace}`)),
                count: r.count,
            }))),
    );
}

function renderStats(s) {
    $("statsContent").replaceChildren(renderTiles(s), renderTopLists(s));
}

$("statsRange").addEventListener("change", e => navigate("stats", { hours: e.target.value }));
$("statsRefresh").addEventListener("click", loadStats);

export function showStats(params) {
    $("statsRange").value = params.get("hours") || "24";
    loadStats();
}
