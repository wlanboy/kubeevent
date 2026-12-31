// DOM-Helfer

export const $ = id => document.getElementById(id);

// Baut Elemente ohne innerHTML, Texte landen immer als Textknoten
export function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value === null || value === undefined || value === false) continue;
        if (key === "class") node.className = value;
        else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat()) {
        if (child === null || child === undefined || child === false) continue;
        node.append(child instanceof Node ? child : String(child));
    }
    return node;
}

/** Link, der statt zu navigieren onClick aufruft. */
export function actionLink(label, onClick, attrs = {}) {
    return h("a", { href: "#", ...attrs, onclick: e => { e.preventDefault(); onClick(e); } }, label);
}
