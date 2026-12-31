// Einstieg: Tabs und Routing, die Ansichten liegen in stream.js, search.js und stats.js
import { $ } from "./dom.js";
import { navigate, readHash, tabState } from "./router.js";
import { showSearch } from "./search.js";
import { showStats, updateStatsTimer } from "./stats.js";
import { connectStream, showStream } from "./stream.js";

const VIEWS = { stream: showStream, search: showSearch, stats: showStats };

const tabLinks = [...document.querySelectorAll(".tab")];

function showTab(tab) {
    for (const link of tabLinks) {
        const active = link.dataset.tab === tab;
        link.setAttribute("aria-selected", String(active));
        link.tabIndex = active ? 0 : -1;
        $("tab-" + link.dataset.tab).hidden = !active;
    }
}

tabLinks.forEach((link, index) => {
    link.addEventListener("click", e => {
        e.preventDefault();
        navigate(link.dataset.tab, tabState[link.dataset.tab]);
    });
    link.addEventListener("keydown", e => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = tabLinks[(index + step + tabLinks.length) % tabLinks.length];
        next.focus();
        next.click();
    });
});

function route() {
    const { tab, params } = readHash();
    showTab(tab);
    tabState[tab] = Object.fromEntries(params);
    VIEWS[tab](params);
    updateStatsTimer(tab === "stats");
}

window.addEventListener("hashchange", route);

connectStream();
route();
