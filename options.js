globalThis.browser = globalThis.browser || globalThis.chrome;

const { PREFS, getDefaultPrefs } = GetArchive.defaults;
const { parseShortcut } = GetArchive.keyutils;
const SHORTCUT_PREFS = ["getarchive_archiveorg_keyboard_shortcut", "getarchive_archiveis_keyboard_shortcut", "getarchive_webcitation_keyboard_shortcut"];

let savedValues = null; // the preferences as they are in storage

/// Language of the options page. browser.i18n always uses the language of the browser,
/// so for another language the page reads _locales/<language>/messages.json itself.
const LANGUAGE_KEY = "getarchive_language"; // "" is the language of the browser
// The folders in _locales, with the name of the language in that language (test/locales.test.js checks this list)
const LANGUAGES = { "en": "English", "nl": "Nederlands", "zh_CN": "简体中文" };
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

/// Values of the form
function getFormValues(){
	let values = {};
	for(let p in PREFS){
		let value = control(p)[property(p)];
		values[p] = SHORTCUT_PREFS.includes(p) ? value.trim() : value;
	}
	return values;
}

function setFormValues(values){
	for(let p in PREFS) control(p)[property(p)] = values[p];
	formChanged();
}

function isDirty(){
	if(savedValues == null) return false;
	let values = getFormValues();
	return Object.keys(PREFS).some((p) => values[p] !== savedValues[p]);
}

async function getPreferences(){
	let result = await browser.storage.local.get(Object.keys(PREFS));
	return GetArchive.defaults.validPrefs(result);
}

// A shortcut that can't be used is saved anyway, but the field says why it does nothing
function checkShortcuts(){
	let invalid = false;
	for(let p of SHORTCUT_PREFS){
		let value = control(p).value.trim();
		let warning = value != "" && parseShortcut(value) == null ? message("shortcut_invalid") : "";
		document.querySelector("[data-shortcut-warning='" + p + "']").textContent = warning;
		control(p).classList.toggle("has-warning", warning != "");
		invalid = invalid || warning != "";
	}
	return invalid;
}

// Everything that depends on the values of the form
function formChanged(){
	checkShortcuts();
	let disabled = control("getarchive_disable_all_shortcuts").checked;
	for(let option of document.querySelectorAll(".shortcut-option")) option.classList.toggle("disabled", disabled);
	control("getarchive_require_focus").disabled = !control("getarchive_enable_ctrl_c").checked;
	updateSaveBar();
}

/// Save bar
function updateSaveBar(text){
	let dirty = isDirty();
	let status = document.querySelector("#save_status");
	if(text != undefined) status.textContent = text;
	else if(dirty) status.textContent = message("unsaved_changes");
	else if(status.textContent == message("unsaved_changes")) status.textContent = "";
	document.querySelector(".savebar").classList.toggle("dirty", dirty);
	document.querySelector("button.save").disabled = !dirty;
	document.querySelector("#revert_changes").disabled = !dirty;
}

async function saveOptions(){
	if(!isDirty()) return;
	let values = getFormValues();

	// The background and the content scripts reload their preferences through storage.onChanged
	await browser.storage.local.set(values);
	savedValues = values;
	setFormValues(values);
	updateSaveBar(message("notify_preferences_saved"));
}

async function restoreOptions(){
	savedValues = await getPreferences();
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
	document.querySelector("nav.views .title").append(" " + browser.runtime.getManifest().version);
	await restoreOptions();
	document.querySelector("#optionsform").hidden = false;
	document.querySelector(".refreshOptions").hidden = true;
}

window.addEventListener("DOMContentLoaded", () => init().catch(console.error), { passive: true });
window.addEventListener("hashchange", showView);
window.addEventListener("beforeunload", (e) => {
	if(!isDirty()) return;
	e.preventDefault();
	e.returnValue = "";
});
window.addEventListener("keydown", (e) => {
	if((e.ctrlKey || e.metaKey) && e.key == "s"){
		e.preventDefault();
		saveOptions().catch(console.error);
	}
});

document.querySelector("#optionsform").addEventListener("submit", (e) => { e.preventDefault(); saveOptions().catch(console.error); }, { passive: false });
for(let p in PREFS){
	control(p).addEventListener(property(p) == "checked" || control(p).tagName == "SELECT" ? "change" : "input", formChanged);
}

// Another tab changed the preferences: show them, unless there are changes that are not saved
browser.storage.onChanged.addListener(async (changes, area) => {
	if(area != "local" || savedValues == null || !Object.keys(changes).some((key) => key in PREFS)) return;
	let dirty = isDirty();
	savedValues = await getPreferences();
	if(!dirty) setFormValues(savedValues);
	else updateSaveBar();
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
	setFormValues(savedValues);
	updateSaveBar("");
});
document.querySelector("#restore_defaults").addEventListener("click", () => setFormValues(getDefaultPrefs()));
document.querySelector("#language").addEventListener("change", (e) => changeLanguage(e.target.value).catch(console.error));
