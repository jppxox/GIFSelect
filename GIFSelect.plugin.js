/**
 * @name GIFSelect
 * @author jppxox
 * @description Name, tag and categorize your favorite GIFs to find them faster.
 * @version 1.0.0
 * @source https://github.com/jppxox/GIFSelect
 */

const { Components, ContextMenu, Data, DOM, Hooks, Patcher, React, ReactUtils, UI, Utils, Webpack } = new BdApi("GIFSelect");
const h = React.createElement;

const PICKER_ID = "gif-picker-tab-panel";
const UNCATEGORIZED = "uncategorized";
const COLORS = ["#5865f2", "#eb459e", "#57a55a", "#e67e22", "#1abc9c", "#9b59b6", "#e74c3c", "#f1c40f"];

const DEFAULT_SETTINGS = {
    showBar: true,
    showCounts: true,
    labels: "always",
    searchNames: true,
    searchTags: true,
    searchCategories: true,
    searchLinks: true,
    searchMode: "all"
};

const CSS = `
.gs-bar { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 16px; color: var(--text-default, #dbdee1); font-size: 13px; max-height: 96px; overflow-y: auto; }
.gs-chip { --gs-color: #5865f2; display: inline-flex; align-items: center; gap: 6px; max-width: 180px; padding: 4px 10px; border: 1px solid color-mix(in srgb, var(--gs-color) 55%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--gs-color) 18%, transparent); color: var(--text-default, #dbdee1); font: inherit; font-size: 13px; line-height: 18px; cursor: pointer; }
.gs-chip:hover { background: color-mix(in srgb, var(--gs-color) 35%, transparent); }
.gs-chip:focus-visible { outline: 2px solid var(--text-link, #00a8fc); outline-offset: 1px; }
.gs-chip:disabled { opacity: .5; cursor: not-allowed; }
.gs-chip[aria-pressed=true] { border-color: var(--gs-color); box-shadow: inset 0 0 0 1px var(--gs-color); background: color-mix(in srgb, var(--gs-color) 45%, transparent); }
.gs-chip-plain { --gs-color: #80848e; }
.gs-chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gs-chip-count { opacity: .7; }
.gs-overlay { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; }
.gs-overlay-selected { box-shadow: inset 0 0 0 3px #5865f2; background: rgb(88 101 242 / 35%); }
.gs-label { position: absolute; right: 0; bottom: 0; left: 0; display: flex; align-items: center; gap: 4px; padding: 14px 8px 6px; border-radius: inherit; background: linear-gradient(transparent, rgb(0 0 0 / 75%)); color: #fff; font-size: 12px; font-weight: 600; line-height: 16px; }
.gs-label-hover { opacity: 0; }
*:hover > .gs-overlay > .gs-label-hover, *:focus > .gs-overlay > .gs-label-hover { opacity: 1; }
.gs-label-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gs-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.gs-form { display: flex; flex-direction: column; gap: 12px; color: var(--text-default, #dbdee1); }
.gs-form label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }
.gs-form .bd-text-input { width: 100%; box-sizing: border-box; }
.gs-row { display: flex; align-items: center; gap: 8px; }
.gs-row > .gs-color { flex: none; width: 36px; height: 32px; padding: 0; border: 0; background: none; cursor: pointer; }
.gs-row > .bd-text-input { flex: 1; min-width: 0; }
`;

const state = {};
let version = 0;
const store = new Utils.Store();
const useUpdates = () => Hooks.useStateFromStores([store], () => version);

function setState(changes) {
    Object.assign(state, changes);
    for (const key of ["settings", "categories", "gifs"]) {
        if (key in changes) Data.save(key, changes[key]);
    }
    version++;
    store.emitChange();
}

// Discord compares lists by reference, so the same input has to return the same list
function memoizeLast(fn) {
    let lastArgs, lastVersion, lastResult;
    return (...args) => {
        if (lastVersion !== version || args.some((arg, i) => arg !== lastArgs[i])) {
            lastResult = fn(...args);
            lastArgs = args;
            lastVersion = version;
        }
        return lastResult;
    };
}

const getFavorites = () => Webpack.getStore("UserSettingsProtoStore").frecencyWithoutFetchingLatest.favoriteGifs?.gifs ?? {};
const getInfo = url => ({ name: "", tags: [], categories: [], ...state.gifs[url] });
const splitList = text => [...new Set(text.split(",").map(item => item.trim()).filter(Boolean))];

function updateGifs(urls, getChanges) {
    const gifs = { ...state.gifs };
    for (const url of urls) {
        const info = getInfo(url);
        gifs[url] = { ...info, ...getChanges(info) };
    }
    setState({ gifs });
}

function updateCategory(id, changes) {
    setState({ categories: state.categories.map(category => category.id === id ? { ...category, ...changes } : category) });
}

function moveCategory(index, offset) {
    const categories = [...state.categories];
    categories.splice(index + offset, 0, ...categories.splice(index, 1));
    setState({ categories });
}

function addCategories(names) {
    setState({
        categories: [
            ...state.categories,
            ...names.map((name, i) => ({ id: crypto.randomUUID(), name, color: COLORS[(state.categories.length + i) % COLORS.length] }))
        ]
    });
}

function deleteCategory(id) {
    setState({
        filter: state.filter === id ? "" : state.filter,
        categories: state.categories.filter(category => category.id !== id),
        gifs: Object.fromEntries(Object.entries(state.gifs).map(([url, info]) => [
            url,
            { ...info, categories: info.categories.filter(other => other !== id) }
        ]))
    });
}

function isInCategory(url, id) {
    const { categories } = getInfo(url);
    if (!id) return true;
    return id === UNCATEGORIZED ? !categories.length : categories.includes(id);
}

const filterFavorites = memoizeLast(favorites => {
    const filter = state.settings.showBar ? state.filter : "";
    return filter ? favorites.filter(({ url }) => isInCategory(url, filter)) : favorites;
});

// Like Discord's own favorites search, so that "cat dance" finds "cat-dance"
const normalize = text => text.toLowerCase().replace(/[-_]/g, "");

function searchFavorites(favorites, query) {
    const { searchNames, searchTags, searchCategories, searchLinks, searchMode } = state.settings;
    const words = query.split(/[-_\s]+/).filter(Boolean).map(normalize);
    if (!words.length) return favorites;

    return favorites.filter(({ url }) => {
        const info = getInfo(url);
        const text = normalize([
            searchNames && info.name,
            searchTags && info.tags.join("\n"),
            searchCategories && state.categories.filter(({ id }) => info.categories.includes(id)).map(({ name }) => name).join("\n"),
            searchLinks && url
        ].filter(Boolean).join("\n"));

        return searchMode === "any" ? words.some(word => text.includes(word)) : words.every(word => text.includes(word));
    });
}

const addFavoritesToResults = memoizeLast((results, query, favorites) => {
    const matches = searchFavorites(
        Object.entries(favorites).map(([url, gif]) => ({ ...gif, url })).sort((a, b) => b.order - a.order),
        query
    );
    const urls = new Set(matches.map(({ url }) => url));
    return [...matches, ...results.filter(({ url }) => !urls.has(url))];
});

function toggleSelected(url) {
    if (!(url in getFavorites())) return;

    const selection = new Set(state.selection);
    if (!selection.delete(url)) selection.add(url);
    setState({ selection });
}

function getCategoryItems(urls) {
    const isEnabled = id => urls.every(url => getInfo(url).categories.includes(id));

    return [
        ...state.categories.map(({ id, name }) => ({
            type: "toggle",
            id: `gs-category-${id}`,
            label: name || "Unnamed",
            checked: isEnabled(id),
            action() {
                const enabled = isEnabled(id);
                updateGifs(urls, ({ categories }) => ({
                    categories: enabled ? categories.filter(other => other !== id) : [...new Set([...categories, id])]
                }));
            }
        })),
        { id: "gs-manage", label: "Manage Categories", action: openCategoryManager }
    ];
}

function openGifEditor(url) {
    let { name, tags } = getInfo(url);
    tags = tags.join(", ");

    UI.showConfirmationModal("Edit GIF", h("form", { className: "gs-form", onSubmit: submitModal },
        h("label", null, "Name", h(Components.TextInput, { defaultValue: name, placeholder: "Happy cat", onChange: value => { name = value; } })),
        h("label", null, "Tags", h(Components.TextInput, { defaultValue: tags, placeholder: "cat, dance, happy", onChange: value => { tags = value; } })),
        // Forms with multiple inputs only submit on enter if they have a submit button
        h("input", { type: "submit", hidden: true })
    ), {
        confirmText: "Save",
        cancelText: "Cancel",
        onConfirm: () => updateGifs([url], () => ({ name: name.trim(), tags: splitList(tags) }))
    });
}

function submitModal(event) {
    event.preventDefault();
    event.currentTarget.closest(".bd-modal-root").querySelector("button[type=submit]").click();
}

function openCategoryManager() {
    UI.showConfirmationModal("Categories", h(CategoryManager), { confirmText: "Done", cancelText: null });
}

function confirmDeleteCategory({ id, name }) {
    const count = Object.values(state.gifs).filter(({ categories }) => categories.includes(id)).length;
    UI.showConfirmationModal("Delete Category", h("div", { className: "gs-form" }, `Delete "${name}"? It will be removed from ${count} GIF${count === 1 ? "" : "s"}. The GIFs stay in your favorites.`), {
        danger: true,
        confirmText: "Delete",
        cancelText: "Cancel",
        onConfirm: () => deleteCategory(id)
    });
}

function CategoryManager() {
    useUpdates();
    const [names, setNames] = React.useState("");

    function handleSubmit(event) {
        event.preventDefault();
        addCategories(splitList(names));
        setNames("");
    }

    return h("div", { className: "gs-form" },
        state.categories.map((category, index) => h("div", { key: category.id, className: "gs-row" },
            h("input", {
                className: "gs-color",
                type: "color",
                "aria-label": `Color of ${category.name}`,
                value: category.color,
                onChange: event => updateCategory(category.id, { color: event.currentTarget.value })
            }),
            h(Components.TextInput, { ariaLabel: "Category name", value: category.name, onChange: name => updateCategory(category.id, { name }) }),
            h("button", { type: "button", className: "gs-chip gs-chip-plain", "aria-label": `Move ${category.name} up`, disabled: index === 0, onClick: () => moveCategory(index, -1) }, "↑"),
            h("button", { type: "button", className: "gs-chip gs-chip-plain", "aria-label": `Move ${category.name} down`, disabled: index === state.categories.length - 1, onClick: () => moveCategory(index, 1) }, "↓"),
            h("button", { type: "button", className: "gs-chip", style: { "--gs-color": "#e74c3c" }, "aria-label": `Delete ${category.name}`, onClick: () => confirmDeleteCategory(category) }, "Delete")
        )),
        h("form", { className: "gs-row", onSubmit: handleSubmit },
            h(Components.TextInput, { ariaLabel: "New categories", placeholder: "New categories, separated by commas", value: names, onChange: setNames }),
            // BetterDiscord's button prevents forms from submitting
            h("button", { type: "submit", className: "gs-chip", disabled: !splitList(names).length }, "Add")
        )
    );
}

function Chip({ name, count, color, ...props }) {
    return h("button", { type: "button", className: color ? "gs-chip" : "gs-chip gs-chip-plain", style: color && { "--gs-color": color }, ...props },
        h("span", { className: "gs-chip-name" }, name),
        count != null && state.settings.showCounts && h("span", { className: "gs-chip-count" }, count)
    );
}

function CategoryBar({ picker }) {
    const currentVersion = useUpdates();
    React.useEffect(() => picker.forceUpdate(), [picker, currentVersion]);
    React.useEffect(() => () => setState({ selection: null }), []);

    if (state.selection) {
        const urls = [...state.selection];
        return h("div", { className: "gs-bar" },
            h("span", null, `${urls.length} selected`),
            h(Chip, {
                name: "Select All",
                onClick: () => setState({ selection: new Set(searchFavorites(picker.props.favorites, picker.props.query).map(({ url }) => url)) })
            }),
            h(Chip, {
                name: "Categories",
                color: COLORS[0],
                disabled: !urls.length,
                onClick: event => ContextMenu.open(event, ContextMenu.buildMenu(getCategoryItems(urls)))
            }),
            h(Chip, { name: "Done", onClick: () => setState({ selection: null }) })
        );
    }

    const urls = Object.keys(getFavorites());
    const filters = [
        { id: "", name: "All" },
        ...state.categories,
        ...state.categories.length ? [{ id: UNCATEGORIZED, name: "Uncategorized" }] : []
    ];

    return h("div", { className: "gs-bar" },
        filters.map(({ id, name, color }) => h(Chip, {
            key: id,
            name: name || "Unnamed",
            color,
            count: urls.filter(url => isInCategory(url, id)).length,
            "aria-pressed": state.filter === id,
            onClick: () => setState({ filter: id })
        })),
        h(Chip, { name: "+", "aria-label": "Manage Categories", onClick: openCategoryManager }),
        h(Chip, { name: "Select", onClick: () => setState({ selection: new Set() }) })
    );
}

function GifOverlay({ url }) {
    useUpdates();
    if (!(url in getFavorites())) return null;

    const { name, categories } = getInfo(url);
    const colors = state.categories.filter(({ id }) => categories.includes(id));
    const { labels } = state.settings;

    return h("div", { className: state.selection?.has(url) ? "gs-overlay gs-overlay-selected" : "gs-overlay" },
        labels !== "never" && (name || colors.length > 0) && h("div", { className: `gs-label gs-label-${labels}` },
            colors.map(({ id, color }) => h("span", { key: id, className: "gs-dot", style: { background: color } })),
            h("span", { className: "gs-label-name" }, name)
        )
    );
}

function patchGifMenu(menu, { link }) {
    if (!(link in getFavorites())) return;

    menu.props.children = [
        menu.props.children,
        ContextMenu.buildItem({
            type: "group",
            items: [
                { id: "gs-edit", label: "Edit Name & Tags", action: () => openGifEditor(link) },
                { type: "submenu", id: "gs-categories", label: "Categories", items: getCategoryItems([link]) }
            ]
        })
    ].flat();
}

// The picker sends the focused GIF on enter, even while typing in a modal or selecting GIFs
function handleKeyDown(event) {
    if (event.key !== "Enter") return;
    if (state.selection || event.target.closest?.(".bd-modal-root")?.querySelector(".gs-form")) event.stopPropagation();
}

function patchGifModules() {
    const Gif = Webpack.getByPrototypeKeys("renderGIF", { searchExports: true });
    Patcher.after(Gif.prototype, "render", ({ props: { item: { url } } }, _, tile) => {
        if (!url) return;
        return React.cloneElement(
            tile,
            { onClick: event => state.selection ? toggleSelected(url) : tile.props.onClick(event) },
            ...tile.props.children,
            h(GifOverlay, { url })
        );
    });

    Patcher.instead(...Webpack.getWithKey(Webpack.Filters.byStrings("\"\"===", ".replace(/[-_ ]/g,\"\")")), (_, [favorites, query]) => searchFavorites(favorites, query));

    Patcher.after(Webpack.getStore("GIFPickerViewStore"), "getResultItems", (viewStore, _, results) => {
        const query = viewStore.getResultQuery();
        if (query) return addFavoritesToResults(results, query, getFavorites());
    });
}

// Discord has an old and a redesigned picker, which both use the same element id and props
function patchPicker(proto) {
    Patcher.before(proto, "render", picker => {
        picker.props = { ...picker.props, favorites: filterFavorites(picker.props.favorites) };
    });

    Patcher.after(proto, "render", (picker, _, panel) => {
        const { resultType, view } = picker.state;
        const showsFavorites = !picker.props.hideFavorites && (resultType === "Favorites" || view?.kind === "front");
        const visible = state.settings.showBar && Object.keys(getFavorites()).length > 0 && (showsFavorites || state.selection);

        return React.cloneElement(panel, null,
            ...panel.props.children.slice(0, -1),
            visible ? h(CategoryBar, { picker }) : null,
            panel.props.children.at(-1)
        );
    });
}

module.exports = class GIFSelect {
    start() {
        Object.assign(state, {
            settings: { ...DEFAULT_SETTINGS, ...Data.load("settings") },
            categories: Data.load("categories") ?? [],
            gifs: Data.load("gifs") ?? {},
            filter: "",
            selection: null
        });
        version++;

        this.patchedPickers = new Set();
        DOM.addStyle(CSS);
        ContextMenu.patch("gif-picker", patchGifMenu);
        window.addEventListener("keydown", handleKeyDown, true);
        this.observer();
    }

    stop() {
        window.removeEventListener("keydown", handleKeyDown, true);
        ContextMenu.unpatch("gif-picker", patchGifMenu);
        Patcher.unpatchAll();
        DOM.removeStyle();
        this.picker?.forceUpdate();
        this.panel = this.picker = null;
    }

    // The picker's class isn't exported, so it can only be found once it's open
    observer() {
        const panel = document.getElementById(PICKER_ID);
        if (panel === this.panel) return;

        this.panel = panel;
        this.picker = panel && ReactUtils.getOwnerInstance(panel, { filter: instance => instance.props?.favorites });
        if (!this.picker) return;

        const proto = this.picker.constructor.prototype;
        if (this.patchedPickers.has(proto)) return;

        if (!this.patchedPickers.size) patchGifModules();
        this.patchedPickers.add(proto);
        patchPicker(proto);
        this.picker.forceUpdate();
    }

    getSettingsPanel() {
        const setting = (id, name, note, type = "switch", props = {}) => ({ type, id, name, note, value: state.settings[id], ...props });

        return h("div", null,
            UI.buildSettingsPanel({
                settings: [
                    setting("showBar", "Show categories", "Show the category bar above your favorite GIFs."),
                    setting("showCounts", "Show counts", "Show how many GIFs each category has."),
                    setting("labels", "Show names on GIFs", "When to show the name and category colors of a GIF.", "dropdown", {
                        options: [{ label: "Always", value: "always" }, { label: "On hover", value: "hover" }, { label: "Never", value: "never" }]
                    }),
                    setting("searchNames", "Search names", "Find GIFs by their custom name."),
                    setting("searchTags", "Search tags", "Find GIFs by their tags."),
                    setting("searchCategories", "Search categories", "Find GIFs by the name of their categories."),
                    setting("searchLinks", "Search links", "Find GIFs by the words in their link."),
                    setting("searchMode", "Match", "How many of the searched words a GIF has to match.", "dropdown", {
                        options: [{ label: "All words", value: "all" }, { label: "Any word", value: "any" }]
                    })
                ],
                onChange: (_, id, value) => setState({ settings: { ...state.settings, [id]: value } })
            }),
            h(CategoryManager)
        );
    }
};
