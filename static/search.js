// Such-Tab
import { $, h } from "./dom.js";
import { navigate } from "./router.js";
import { eventRows, messageRow, rangeInfo, renderPager } from "./table.js";


const SEARCH_PAGE_SIZE = 20;

const search = { page: 1, controller: null, expanded: new Set() };

const searchCtx = {
    expanded: search.expanded,
    onNamespace: value => {
        ensureOption($("searchNamespace"), value);
        $("searchNamespace").value = value;
        submitSearch();
    },
    onName: value => {
        $("searchInput").value = value;
        submitSearch();
    },
    highlightAge: null,
};

function ensureOption(select, value) {
    if (value && ![...select.options].some(o => o.value === value)) select.append(h("option", { value }, value));
}

function setSelect(select, value) {
    ensureOption(select, value);
    select.value = value;
}

function searchFormParams() {
    return {
        q: $("searchInput").value.trim(),
        type: $("searchType").value,
        ns: $("searchNamespace").value,
        kind: $("searchKind").value,
        range: $("searchRange").value,
        page: search.page > 1 ? search.page : "",
    };
}

function applySearchParams(params) {
    $("searchInput").value = params.get("q") || "";
    setSelect($("searchType"), params.get("type") || "");
    setSelect($("searchNamespace"), params.get("ns") || "");
    setSelect($("searchKind"), params.get("kind") || "");
    setSelect($("searchRange"), params.get("range") || "");
    search.page = Math.max(1, parseInt(params.get("page"), 10) || 1);
}

function submitSearch(page = 1) {
    search.page = page;
    navigate("search", searchFormParams());
}

function fillSelect(select, values) {
    const current = select.value;
    select.replaceChildren(h("option", { value: "" }, "All"), ...values.map(v => h("option", { value: v }, v)));
    setSelect(select, current);
}

async function loadFacets() {
    try {
        const res = await fetch("/events/facets");
        if (!res.ok) return;
        const data = await res.json();
        fillSelect($("searchNamespace"), data.namespaces || []);
        fillSelect($("searchKind"), data.kinds || []);
    } catch (e) {
        console.warn("Could not load filter values", e);
    }
}

/** Parameter für /events/search aus den Formularwerten. */
function apiQuery(form) {
    const api = new URLSearchParams({ page: search.page, page_size: SEARCH_PAGE_SIZE });
    if (form.q) api.set("q", form.q);
    if (form.type) api.set("type", form.type);
    if (form.ns) api.set("namespace", form.ns);
    if (form.kind) api.set("kind", form.kind);
    if (form.range) api.set("since", new Date(Date.now() - Number(form.range) * 3600000).toISOString());
    return api;
}

function renderResults(data) {
    const items = data.items || [];

    // Seite hinter dem Ende (z. B. nach Retention): auf die letzte Seite springen
    if (items.length === 0 && data.total > 0 && search.page > 1) {
        submitSearch(Math.max(1, data.pages));
        return;
    }

    search.expanded.clear();
    $("searchResults").replaceChildren(...(items.length
        ? items.flatMap(ev => eventRows(ev, searchCtx))
        : [messageRow("No events found.")]));
    $("searchInfo").textContent = rangeInfo((search.page - 1) * SEARCH_PAGE_SIZE, items.length, data.total);
    renderPager($("searchPagination"), search.page, data.pages || 1, p => submitSearch(p));
}

function renderSearchError(error) {
    $("searchResults").replaceChildren(messageRow(`Search failed: ${error.message}`, true));
    $("searchInfo").textContent = "";
    $("searchPagination").replaceChildren();
}

async function doSearch() {
    const api = apiQuery(searchFormParams());

    search.controller?.abort();
    const controller = new AbortController();
    search.controller = controller;

    $("searchBtn").setAttribute("aria-busy", "true");
    $("searchInfo").textContent = "Searching…";

    try {
        const res = await fetch(`/events/search?${api}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`server responded with HTTP ${res.status}`);
        renderResults(await res.json());
    } catch (e) {
        if (e.name !== "AbortError") renderSearchError(e);
    } finally {
        if (search.controller === controller) $("searchBtn").removeAttribute("aria-busy");
    }
}

$("searchForm").addEventListener("submit", e => { e.preventDefault(); submitSearch(); });
["searchType", "searchNamespace", "searchKind", "searchRange"].forEach(id => {
    $(id).addEventListener("change", () => submitSearch());
});
$("searchReset").addEventListener("click", () => {
    $("searchInput").value = "";
    ["searchType", "searchNamespace", "searchKind", "searchRange"].forEach(id => { $(id).value = ""; });
    submitSearch();
});

export function showSearch(params) {
    applySearchParams(params);
    loadFacets();
    doSearch();
}
