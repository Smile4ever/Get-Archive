globalThis.browser = globalThis.browser || globalThis.chrome;

const { PREFS, getDefaultPrefs } = GetArchive.defaults;
const { parseShortcut, isSingleKey, formatShortcut, shortcutFromEvent } = GetArchive.keyutils;
const SHORTCUT_PREFS = ["getarchive_archiveorg_keyboard_shortcut", "getarchive_archiveis_keyboard_shortcut", "getarchive_webcitation_keyboard_shortcut"];
const FIREFOX = typeof browser.runtime.getBrowserInfo == "function";

// Shortcuts that the browser keeps for itself: a web page never gets them (Chromium: IsReservedCommandOrKey(), Firefox: reserved keys)
const RESERVED_SHORTCUTS = ["Ctrl+T", "Ctrl+N", "Ctrl+W", "Ctrl+Shift+T", "Ctrl+Shift+N", "Ctrl+Shift+W", "Ctrl+Shift+P", "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+PageUp", "Ctrl+PageDown", "Ctrl+Q", "Ctrl+Shift+Q", "Alt+F4"];
// The fixed keys of the Shortcuts tab: [shortcut, its checkbox, the message that says what it does]
const FIXED_SHORTCUTS = [["Ctrl+C", "getarchive_enable_ctrl_c", "ctrl_c_descr"], ["Alt+L", "getarchive_key_linksearch", "single_keys_linksearch"]];

let savedValues = null; // the preferences as they are in storage

/// Language of the options page. browser.i18n always uses the language of the browser,
/// so for another language the page reads _locales/<language>/messages.json itself.
const LANGUAGE_KEY = "getarchive_language"; // "" is the language of the browser
// The folders in _locales, with the name of the language in that language (test/locales.test.js checks this list)
const LANGUAGES = { "en": "English", "de": "Deutsch", "es": "Español", "fr": "Français", "it": "Italiano", "nl": "Nederlands", "pl": "Polski", "pt_BR": "Português (Brasil)", "ru": "Русский", "ja": "日本語", "ko": "한국어", "zh_CN": "简体中文" };
let language = "";
let languageMessages = null; // the messages of the chosen language, null for the language of the browser

async function loadLanguage(){
	let result = await browser.storage.local.get(LANGUAGE_KEY);
	language = result[LANGUAGE_KEY] in LANGUAGES ? result[LANGUAGE_KEY] : "";
	languageMessages = null;
	if(language != ""){
		let response = await fetch("_locales/" + language + "/messages.json");
		languageMessages = await response.json();
	}
	document.documentElement.lang = (language || browser.i18n.getUILanguage()).replace("_", "-");
}

// Fills in the placeholders the way browser.i18n does: $NAME$ is the content of the placeholder, $1 the first substitution
function formatMessage(entry, substitutions){
	let values = [].concat(substitutions == undefined ? [] : substitutions);
	let placeholders = entry.placeholders || {};
	let text = entry.message.replace(/\$([a-z0-9_@]+)\$/gi, (match, name) => {
		let key = Object.keys(placeholders).find((key) => key.toLowerCase() == name.toLowerCase());
		return key ? placeholders[key].content : match;
	});
	return text.replace(/\$(\d)/g, (match, n) => values[n - 1] != undefined ? String(values[n - 1]) : "").replace(/\$\$/g, "$");
}

function message(id, substitutions){
	if(languageMessages && languageMessages[id]) return formatMessage(languageMessages[id], substitutions);
	return browser.i18n.getMessage(id, substitutions);
}

function renderLanguagePicker(){
	let select = document.querySelector("#language");
	select.replaceChildren();
	select.setAttribute("aria-label", message("language"));
	select.title = message("language");
	let browserOption = element("option", null, message("language_browser"));
	browserOption.value = "";
	select.appendChild(browserOption);
	for(let code in LANGUAGES){
		let option = element("option", null, LANGUAGES[code]);
		option.value = code;
		option.lang = code.replace("_", "-");
		select.appendChild(option);
	}
	select.value = language;
}

// Translates everything on the page again, without a reload, so changes that are not saved stay
async function changeLanguage(code){
	await browser.storage.local.set({ [LANGUAGE_KEY]: code });
	await loadLanguage();
	translatePage();
	if(savedValues != null) formChanged();
}

function translatePage(){
	i18n();
	renderLanguagePicker();
	showView();
	// "Default search engine of the browser" and the Remove buttons are made by the script
	if(savedValues != null) renderSearchEngines(menuEngineIds(), control("getarchive_search_engine").value);
}

function element(tag, className, text){
	let node = document.createElement(tag);
	if(className) node.className = className;
	if(text != undefined) node.textContent = text;
	return node;
}

function control(p){
	return document.getElementById(p);
}

function property(p){
	return typeof PREFS[p] == "boolean" ? "checked" : "value";
}

// A switch with data-inverted shows the opposite of its preference ("Keyboard shortcuts" on = getarchive_disable_all_shortcuts false)
function isInverted(p){
	return control(p).hasAttribute("data-inverted");
}

/// Search engines: a checkbox per search engine (in the context menu or not), the default for the key g, and the ones the user added.
/// These two preferences are lists, not one form control each, so they are kept here.
const SEARCH_PREFS = ["getarchive_search_engines_menu", "getarchive_custom_search_engines"];
const BUILTIN_SEARCH = {
	"auto": [null, "icons/search/auto.svg"],
	"google": ["Google", "icons/search/google32.png"],
	"duckduckgo": ["DuckDuckGo", "icons/search/duckduckgo32.png"],
	"bing": ["Bing", "icons/search/bing32.png"],
	"brave": ["Brave Search", "icons/search/custom.svg"],
	"startpage": ["Startpage", "icons/search/custom.svg"],
	"ecosia": ["Ecosia", "icons/search/custom.svg"],
	"qwant": ["Qwant", "icons/search/custom.svg"],
	// The name is the wiki of the options (getarchive_wiki)
	"wiki": [null, "icons/search/custom.svg"]
};

function builtinSearchName(id){
	if(id == "auto") return message("search_engine_auto");
	if(id == "wiki") return control("getarchive_wiki").value;
	return BUILTIN_SEARCH[id][0];
}
let customEngines = [];

// All search engines, in the order of the options page and of the context menu
function searchEngines(){
	return GetArchive.defaults.SEARCH_ENGINE_IDS.map((id) => ({ id: id, name: builtinSearchName(id), icon: BUILTIN_SEARCH[id][1] }))
		.concat(customEngines.map((engine) => ({ id: engine.id, name: engine.name, url: engine.url, icon: "icons/search/custom.svg", custom: true })));
}

// The title of the menu item of a search engine, like the background makes it
function searchMenuTitle(engine){
	return engine.id == "auto" ? message("menu_search_default_engine") : message("menu_search", [engine.name]);
}

function menuEngineIds(){
	return Array.from(document.querySelectorAll("#search_engine_list input[data-engine]")).filter((box) => box.checked).map((box) => box.getAttribute("data-engine"));
}

function renderSearchEngines(menuIds, defaultId){
	let list = document.getElementById("search_engine_list");
	let select = control("getarchive_search_engine");
	let engines = searchEngines();
	list.replaceChildren();
	select.replaceChildren();
	for(let engine of engines){
		let row = element("div", "choice search-engine");
		let box = element("input");
		box.type = "checkbox";
		box.id = "search_engine_" + engine.id;
		box.setAttribute("data-engine", engine.id);
		box.checked = menuIds.includes(engine.id);
		let label = element("label");
		label.htmlFor = box.id;
		let icon = element("img", "engine-icon");
		icon.src = engine.icon;
		icon.alt = "";
		label.append(icon, element("span", null, engine.name));
		row.append(box, label);
		if(engine.custom){
			row.appendChild(element("span", "engine-url", engine.url));
			let remove = element("button", "remove", "✕");
			remove.type = "button";
			remove.title = message("search_remove");
			remove.setAttribute("aria-label", message("search_remove") + ": " + engine.name);
			remove.addEventListener("click", () => removeSearchEngine(engine.id));
			row.appendChild(remove);
		}
		list.appendChild(row);

		let option = element("option", null, engine.name);
		option.value = engine.id;
		select.appendChild(option);
	}
	select.value = engines.some((engine) => engine.id == defaultId) ? defaultId : "google";
}

function removeSearchEngine(id){
	let menuIds = menuEngineIds().filter((other) => other != id);
	let defaultId = control("getarchive_search_engine").value;
	customEngines = customEngines.filter((engine) => engine.id != id);
	renderSearchEngines(menuIds, defaultId == id ? (menuIds[0] || "google") : defaultId);
	userChanged();
}

function addSearchEngine(){
	let name = document.getElementById("search_add_name");
	let url = document.getElementById("search_add_url");
	let warning = document.getElementById("search_add_warning");
	if(name.value.trim() == ""){
		warning.textContent = message("search_add_name_missing");
		return name.focus();
	}
	if(!GetArchive.defaults.isSearchUrl(url.value.trim())){
		warning.textContent = message("search_add_url_invalid");
		return url.focus();
	}
	let engine = { id: "custom-" + Date.now().toString(36), name: name.value.trim(), url: url.value.trim() };
	customEngines.push(engine);
	// A new search engine is in the context menu right away
	renderSearchEngines(menuEngineIds().concat(engine.id), control("getarchive_search_engine").value);
	name.value = "";
	url.value = "";
	warning.textContent = "";
	userChanged();
}

/// Values of the form
function getFormValues(){
	let values = {};
	for(let p in PREFS){
		if(SEARCH_PREFS.includes(p)) continue;
		let value = control(p)[property(p)];
		if(isInverted(p)) value = !value;
		values[p] = SHORTCUT_PREFS.includes(p) ? formatShortcut(value) : value;
	}
	values.getarchive_search_engines_menu = menuEngineIds();
	values.getarchive_custom_search_engines = JSON.parse(JSON.stringify(customEngines));
	return values;
}

function setFormValues(values){
	// First the search engines, so the select has the option of the default search engine
	customEngines = JSON.parse(JSON.stringify(values.getarchive_custom_search_engines));
	renderSearchEngines(values.getarchive_search_engines_menu, values.getarchive_search_engine);
	for(let p in PREFS){
		if(SEARCH_PREFS.includes(p)) continue;
		let value = values[p];
		if(isInverted(p)) value = !value;
		control(p)[property(p)] = SHORTCUT_PREFS.includes(p) ? formatShortcut(value) : value;
	}
	formChanged();
}

// "CTRL+3" (saved by an older version) and "Ctrl+3" are the same shortcut; lists are compared by their content
function sameValue(p, a, b){
	if(SEARCH_PREFS.includes(p)) return JSON.stringify(a) == JSON.stringify(b);
	return SHORTCUT_PREFS.includes(p) ? formatShortcut(a) == formatShortcut(b) : a === b;
}

function isDirty(){
	if(savedValues == null) return false;
	let values = getFormValues();
	return Object.keys(PREFS).some((p) => !sameValue(p, values[p], savedValues[p]));
}

async function getPreferences(){
	let result = await browser.storage.local.get(Object.keys(PREFS));
	return GetArchive.defaults.validPrefs(result);
}

// Why a shortcut does nothing or does something else too, or "". It is saved anyway.
function shortcutWarning(p){
	let value = control(p).value.trim();
	// A shortcut that is turned off or empty can't be wrong
	if(!control(p + "_enabled").checked || value == ""){
		return "";
	}
	let parsed = parseShortcut(value);
	if(parsed == null){
		return message("shortcut_invalid");
	}
	if(isSingleKey(parsed)){
		return message("shortcut_single_key");
	}
	let shortcut = formatShortcut(value);
	if(RESERVED_SHORTCUTS.includes(shortcut)){
		return message("shortcut_reserved");
	}
	// A hidden WebCite shortcut does nothing, so it doesn't clash either
	let active = (other) => control(other + "_enabled").checked && !(other == "getarchive_webcitation_keyboard_shortcut" && !control("getarchive_show_webcitation").checked);
	let others = SHORTCUT_PREFS.filter((other) => other != p && active(other) && formatShortcut(control(other).value) == shortcut)
		.map((other) => control(other).getAttribute("data-service"));
	for(let [fixed, checkbox, description] of FIXED_SHORTCUTS){
		if(fixed == shortcut && control(checkbox).checked) others.push(message(description) + " (" + fixed + ")");
	}
	return others.length > 0 ? message("shortcut_duplicate", [others.join(", ")]) : "";
}

function checkShortcuts(){
	for(let p of SHORTCUT_PREFS){
		let warning = shortcutWarning(p);
		document.querySelector("[data-shortcut-warning='" + p + "']").textContent = warning;
		control(p).classList.toggle("has-warning", warning != "");
	}
}

/// Shortcut fields: click a field and press the shortcut. Tab moves on, Escape puts the old shortcut back, Backspace or Delete removes it.
function onShortcutKeyDown(event){
	let field = event.target;
	let noModifiers = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
	if(event.key == "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey){
		return;
	}
	event.preventDefault();
	event.stopPropagation(); // not Ctrl+S of the page
	if(noModifiers && event.key == "Escape"){
		if(field.hasAttribute("data-before")) field.value = field.getAttribute("data-before");
		field.blur();
	} else if(noModifiers && (event.key == "Backspace" || event.key == "Delete")){
		field.value = "";
	} else {
		let shortcut = shortcutFromEvent(event);
		if(shortcut == null){
			return; // only modifier keys so far
		}
		field.value = shortcut;
	}
	userChanged();
}

function setUpShortcutFields(){
	for(let p of SHORTCUT_PREFS){
		let field = control(p);
		field.readOnly = true; // the keys are read, not typed; pasting or typing "Ctrl+3" isn't needed
		field.addEventListener("keydown", onShortcutKeyDown);
		field.addEventListener("focus", () => {
			field.setAttribute("data-before", field.value);
			field.classList.add("recording");
		});
		field.addEventListener("blur", () => {
			field.removeAttribute("data-before");
			field.classList.remove("recording");
		});
	}
}

/// Preview of the menus, as they will look with the choices of the form
const SERVICE_MENUS = [
	["archiveorg", "icons/archiveorg32.png", "menu_get_archiveorg", "menu_save_archiveorg"],
	["archiveis", "icons/archiveis32.png", "menu_get_archiveis", "menu_save_archiveis"],
	["webcitation", "icons/webcite16.png", "menu_get_webcitation", null]
];

function previewItem(text, icon, note){
	let item = element("div", "item");
	let image = element("span", "icon");
	// Chrome shows no icons in the menus of an extension
	if(icon && FIREFOX){
		let img = element("img");
		img.src = icon;
		img.alt = "";
		image.appendChild(img);
	}
	item.append(image, element("span", "text", text));
	if(note) item.appendChild(element("span", "note", note));
	return item;
}

function renderPreview(id, items){
	let menu = document.getElementById(id);
	// No separator at the start, at the end or twice
	let cleaned = items.filter((item, i) => item != "-" || (i > 0 && items[i - 1] != "-" && i < items.length - 1));
	if(cleaned[0] == "-") cleaned.shift();
	menu.replaceChildren(...cleaned.map((item) => item == "-" ? element("div", "separator") : item));
	if(cleaned.length == 0) menu.appendChild(element("div", "empty", message("preview_empty")));
}

function updatePreviews(){
	let checked = (p) => control(p).checked;
	// A hidden WebCite has no menu items
	let shown = (id) => id != "webcitation" || checked("getarchive_show_webcitation");
	let items = [];
	for(let [id, icon, get] of SERVICE_MENUS){
		if(shown(id) && checked("getarchive_show_contextmenu_item_" + id)) items.push(previewItem(message(get), icon));
	}
	items.push("-");
	let menuIds = menuEngineIds();
	for(let engine of searchEngines().filter((engine) => menuIds.includes(engine.id))){
		items.push(previewItem(searchMenuTitle(engine), engine.icon));
	}
	// The background always shows Save into (only archive.org and archive.is can save)
	for(let [, icon, , save] of SERVICE_MENUS){
		if(save) items.push(previewItem(message(save), icon));
	}
	if(checked("getarchive_show_contextmenu_item_copylink")){
		items.push(previewItem(message("menu_copylink") + " ▸"));
	}
	if(checked("getarchive_show_contextmenu_item_copy")){
		items.push("-", previewItem(message("menu_copy_close"), null, message("preview_archive_only")));
	}
	if(checked("getarchive_show_contextmenu_item_paste")){
		items.push("-", previewItem(message("menu_paste"), null, message("preview_field_only")), previewItem(message("menu_paste_reference"), null, control("getarchive_wiki").value));
	}
	renderPreview("preview_context_menu", items);

	let actionItems = [];
	for(let [id, icon, get] of SERVICE_MENUS){
		if(shown(id) && checked("getarchive_show_actionmenu_item_" + id)) actionItems.push(previewItem(message(get), icon));
	}
	if(checked("getarchive_show_actionmenu_item_copylink")){
		actionItems.push(previewItem(message("menu_copylink") + " ▸"));
	}
	actionItems.push("-");
	if(FIREFOX && checked("getarchive_show_actionmenu_item_options")){
		actionItems.push(previewItem(message("menu_options")));
	}
	if(checked("getarchive_show_actionmenu_item_help")){
		actionItems.push(previewItem(message("menu_help")));
	}
	renderPreview("preview_action_menu", actionItems);
}

// Everything that depends on the values of the form
function formChanged(){
	checkShortcuts();
	// The switch "Keyboard shortcuts" turns everything below it on or off
	document.getElementById("shortcut_options").disabled = !control("getarchive_disable_all_shortcuts").checked;
	control("getarchive_require_focus").disabled = !control("getarchive_enable_ctrl_c").checked;
	control("getarchive_key_search_choose").disabled = !control("getarchive_key_search").checked;
	for(let p of SHORTCUT_PREFS) control(p).disabled = !control(p + "_enabled").checked;
	// WebCite no longer archives new pages: its options only appear when it is shown. The default archive service keeps
	// showing it while it is chosen, so the select never shows an empty value.
	// The default search engine is only used by the key g: say so when that key doesn't work
	let keyG = control("getarchive_disable_all_shortcuts").checked && control("getarchive_key_search").checked;
	document.getElementById("search_key_off").hidden = keyG;
	let webcitation = control("getarchive_show_webcitation").checked;
	for(let element of document.querySelectorAll(".webcitation-only")){
		element.hidden = !webcitation && !(element.tagName == "OPTION" && element.selected);
	}
	updatePreviews();
	updateSaveBar();
}

/// Every change is saved right away. "Undo changes" puts back the preferences as they were when the page opened.
let openedValues = null; // the preferences when the page opened
let savedTimer = null;

function differs(a, b){
	return a != null && b != null && Object.keys(PREFS).some((p) => !sameValue(p, a[p], b[p]));
}

function updateSaveBar(){
	document.querySelector("#revert_changes").disabled = !differs(getFormValues(), openedValues);
}

// "Saved" for a moment after each save
function showSaved(){
	let status = document.querySelector("#save_status");
	status.textContent = "✓ " + message("notify_preferences_saved");
	status.classList.add("visible");
	clearTimeout(savedTimer);
	savedTimer = setTimeout(() => status.classList.remove("visible"), 2000);
}

let saveQueue = Promise.resolve();

// Saves one after another, so a quick second change never ends up before the first
function saveOptions(){
	saveQueue = saveQueue.then(async () => {
		if(!isDirty()) return;
		let values = getFormValues();
		// The background and the content scripts reload their preferences through storage.onChanged
		await browser.storage.local.set(values);
		savedValues = values;
		showSaved();
	}).catch(console.error);
	return saveQueue;
}

// The user changed something in the form
function userChanged(){
	formChanged();
	saveOptions();
}

async function restoreOptions(){
	savedValues = await getPreferences();
	openedValues = savedValues;
	setFormValues(savedValues);
}

function i18n(){
	for(let element of document.querySelectorAll("[data-i18n]")){
		let id = element.getAttribute("data-i18n");
		let text = message(id);
		if(text == ""){
			console.error("i18n id " + id + " not found");
			continue;
		}
		element.textContent = text;
	}
	for(let element of document.querySelectorAll("[data-i18n-title]")){
		element.title = message(element.getAttribute("data-i18n-title"));
	}
	for(let element of document.querySelectorAll("[data-i18n-placeholder]")){
		element.placeholder = message(element.getAttribute("data-i18n-placeholder"));
	}
	for(let p of SHORTCUT_PREFS){
		control(p).placeholder = message("shortcut_placeholder");
	}
}

/// Views: #preferences (default), #shortcuts and #appearance, all parts of the form
function showView(){
	let links = Array.from(document.querySelectorAll("nav.views a[data-view]"));
	let link = links.find((link) => "#" + link.getAttribute("data-view") == location.hash) || links[0];
	let view = link.getAttribute("data-view");
	for(let element of document.querySelectorAll(".view")){
		element.hidden = element.getAttribute("data-view") != view;
	}
	for(let other of links){
		other.classList.toggle("active", other == link);
		if(other == link) other.setAttribute("aria-current", "page");
		else other.removeAttribute("aria-current");
	}
	document.title = "Get Archive - " + link.textContent;
}

async function init(){
	try{
		await loadLanguage();
	}catch(error){
		console.error("[Get Archive]: could not load the language", error);
	}
	translatePage();
	setUpShortcutFields();
	// Chrome has its own Options item in the menu of the toolbar button
	if(!FIREFOX){
		for(let choice of document.querySelectorAll(".firefox-only")) choice.hidden = true;
	}
	document.querySelector("nav.views .title").append(" " + browser.runtime.getManifest().version);
	await restoreOptions();
	document.querySelector("#optionsform").hidden = false;
	document.querySelector(".refreshOptions").hidden = true;
}

window.addEventListener("DOMContentLoaded", () => init().catch(console.error), { passive: true });
window.addEventListener("hashchange", showView);

document.querySelector("#optionsform").addEventListener("submit", (e) => e.preventDefault(), { passive: false });
for(let p in PREFS){
	if(SEARCH_PREFS.includes(p)) continue;
	control(p).addEventListener(property(p) == "checked" || control(p).tagName == "SELECT" ? "change" : "input", userChanged);
}
// The search engine "wiki" is named after the wiki of the options
control("getarchive_wiki").addEventListener("change", () => {
	renderSearchEngines(menuEngineIds(), control("getarchive_search_engine").value);
	formChanged();
});
// The checkboxes of the search engines are made again and again, so their parent listens
document.getElementById("search_engine_list").addEventListener("change", userChanged);
document.getElementById("search_add_button").addEventListener("click", addSearchEngine);
for(let id of ["search_add_name", "search_add_url"]){
	document.getElementById(id).addEventListener("keydown", (e) => {
		if(e.key == "Enter"){
			e.preventDefault();
			addSearchEngine();
		}
	});
}

// Another tab (or this page) saved the preferences: show what is saved
browser.storage.onChanged.addListener(async (changes, area) => {
	if(area != "local" || savedValues == null || !Object.keys(changes).some((key) => key in PREFS)) return;
	await saveQueue;
	savedValues = await getPreferences();
	if(differs(getFormValues(), savedValues)) setFormValues(savedValues);
});
// The language was chosen in another tab
browser.storage.onChanged.addListener((changes, area) => {
	if(area == "local" && LANGUAGE_KEY in changes && (changes[LANGUAGE_KEY].newValue || "") != language){
		loadLanguage().then(() => {
			translatePage();
			if(savedValues != null) formChanged();
		}).catch(console.error);
	}
});

document.querySelector("#revert_changes").addEventListener("click", () => {
	setFormValues(openedValues);
	saveOptions();
});
document.querySelector("#restore_defaults").addEventListener("click", () => {
	setFormValues(getDefaultPrefs());
	saveOptions();
});

/// Export and import: the preferences as a JSON file, for another browser or computer.
/// An imported file goes through validPrefs(), so unknown keys and wrong values are dropped; it can be undone with "Undo changes".
const EXPORT_FORMAT = "get-archive-preferences";

function exportPreferences(){
	let data = { format: EXPORT_FORMAT, version: browser.runtime.getManifest().version, preferences: getFormValues() };
	let blob = new Blob([JSON.stringify(data, null, "\t") + "\n"], { type: "application/json" });
	let link = element("a");
	link.href = URL.createObjectURL(blob);
	link.download = "get-archive-preferences.json";
	document.body.appendChild(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// The preferences in an exported file, or null when it isn't one
function readExport(text){
	let data;
	try {
		data = JSON.parse(text);
	} catch(error){
		return null;
	}
	if(data == null || typeof data != "object" || data.format != EXPORT_FORMAT || data.preferences == null || typeof data.preferences != "object"){
		return null;
	}
	return GetArchive.defaults.validPrefs(data.preferences);
}

async function importPreferences(file){
	let values = readExport(await file.text());
	let status = document.querySelector("#save_status");
	if(values == null){
		status.textContent = "✕ " + message("import_failed");
		status.classList.add("visible");
		clearTimeout(savedTimer);
		savedTimer = setTimeout(() => status.classList.remove("visible"), 4000);
		return;
	}
	setFormValues(values);
	await saveOptions();
}

document.querySelector("#export_preferences").addEventListener("click", exportPreferences);
document.querySelector("#import_preferences").addEventListener("click", () => document.querySelector("#import_file").click());
document.querySelector("#import_file").addEventListener("change", (e) => {
	let file = e.target.files[0];
	e.target.value = ""; // the same file can be chosen again
	if(file) importPreferences(file).catch(console.error);
});
document.querySelector("#language").addEventListener("change", (e) => changeLanguage(e.target.value).catch(console.error));
