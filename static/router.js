// URL-Zustand (#tab?param=...)

const TABS = ["stream", "search", "stats"];

export const tabState = { stream: {}, search: {}, stats: {} };

function buildHash(tab, params) {
    const clean = Object.entries(params).filter(([, v]) => v !== "" && v !== null && v !== undefined);
    const query = new URLSearchParams(clean).toString();
    return `#${tab}${query ? "?" + query : ""}`;
}

export function readHash() {
    const raw = location.hash.slice(1);
    const split = raw.indexOf("?");
    const tab = split === -1 ? raw : raw.slice(0, split);
    const params = new URLSearchParams(split === -1 ? "" : raw.slice(split + 1));
    return { tab: TABS.includes(tab) ? tab : "stream", params };
}

/** Neuer History-Eintrag; löst über hashchange das Routing in app.js aus. */
export function navigate(tab, params = {}) {
    tabState[tab] = params;
    const hash = buildHash(tab, params);
    // Gleicher Hash löst kein hashchange aus, die Ansicht soll trotzdem neu laden
    if (hash === location.hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
    else location.hash = hash;
}

/** Zustand in der URL festhalten, ohne neu zu laden (z. B. beim Tippen). */
export function rememberState(tab, params) {
    tabState[tab] = params;
    history.replaceState(null, "", buildHash(tab, params));
}
