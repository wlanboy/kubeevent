// Zeitangaben
import { h } from "./dom.js";


const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const TIME_UNITS = [["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];

export function parseTime(value) {
    if (!value) return null;
    // Ältere Antworten ohne Zeitzone sind UTC
    const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value);
    const date = new Date(hasZone ? value : value + "Z");
    return Number.isNaN(date.getTime()) ? null : date;
}

function relativeTime(date) {
    const seconds = Math.round((date.getTime() - Date.now()) / 1000);
    for (const [unit, size] of TIME_UNITS) {
        if (Math.abs(seconds) >= size || unit === "second") {
            return relativeFormat.format(Math.round(seconds / size), unit);
        }
    }
    return "";
}

export function timeElement(date) {
    if (!date) return "";
    return h("time", { datetime: date.toISOString(), title: date.toLocaleString(), "data-relative": "" },
        relativeTime(date));
}

export function formatTime(value) {
    const date = parseTime(value);
    return date ? date.toLocaleString() : "–";
}

export function eventTime(ev) {
    return parseTime(ev.last_timestamp) || parseTime(ev.created_at);
}

setInterval(() => {
    document.querySelectorAll("time[data-relative]").forEach(el => {
        el.textContent = relativeTime(new Date(el.dateTime));
    });
}, 30000);
