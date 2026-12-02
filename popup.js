// The popup of the toolbar button (the default_popup of the manifest; the background removes it where a click opens, copies
// or saves the archive). It shows for the tab in front: everything (the menu of getarchive_toolbar_action "menu"),
// or what is left when archive.org doesn't have the page. It reads that itself from storage (the options, and the archive
// checks in storage.session), without the background: in Chrome the service worker is often asleep, and waking it up kept
// the popup empty for a while. Each button asks the background to do it for that tab, then the popup closes.
globalThis.browser = globalThis.browser || globalThis.chrome;

// The same as CHECK_KEY and CHECK_TTL in background.js
const CHECK_KEY = "archiveChecks";
const CHECK_TTL = 60 * 60 * 1000;

const ICONS = { "archive.org": "icons/archiveorg32.png", "archive.is": "icons/archiveis32.png" };
// The black icons, inverted on a dark background (css/popup.css)
const MONO = ["icons/archiveorg32.png", "icons/search/auto.svg"];

// [action, service, text]; "copy" has the name of the archive after the text of the menu
const ALL = [
	["get", "archive.org", "menu_get_archiveorg"],
	["get", "archive.is", "menu_get_archiveis"],
	["copy", "archive.org", "menu_copylink"],
	["copy", "archive.is", "menu_copylink"],
	["save", "archive.org", "menu_save_archiveorg"],
	["save", "archive.is", "menu_save_archiveis"],
	["search", null, "single_keys_search"]
];
const NAMES = { "archive.org": "archive.org", "archive.is": "archive.today" };

function message(id){
	return browser.i18n.getMessage(id);
}

function button(tabId, [action, service, text], primary){
	let element = document.createElement("button");
	element.type = "button";
	element.dataset.action = action;
	if(service) element.dataset.service = service;
	if(primary) element.className = "primary";
	let icon = document.createElement("img");
	icon.src = service ? ICONS[service] : "icons/search/auto.svg";
	icon.alt = "";
	if(MONO.includes(icon.src.replace(/^.*?(icons\/)/, "$1"))) icon.className = "mono";
	let label = document.createElement("span");
	label.textContent = action == "copy" ? message(text) + ": " + NAMES[service] : message(text);
	element.append(icon, label);
	element.addEventListener("click", async () => {
		await browser.runtime.sendMessage({ type: "popup", action: action, service: service, tabId: tabId });
		window.close();
	});
	return element;
}

// Whether the popup is the menu (the same as toolbarPopup() in background.js): getarchive_toolbar_action "menu", or the
// remaining options on a page that archive.org doesn't have. Otherwise a click opens, copies or saves the archive.
function showsMenu(info){
	let action = info.toolbarAction;
	return action == null || action == "menu" || (info.notArchived && info.defaultService == "archive.org" && (action == "open" || action == "copy"));
}

// What the background answers to "info" (onPopupMessage() in background.js): { notArchived, defaultService, toolbarAction }
async function readInfo(tab){
	let { defaults, services } = globalThis.GetArchive;
	let [stored, session] = await Promise.all([
		browser.storage.local.get(null),
		browser.storage.session ? browser.storage.session.get(CHECK_KEY) : {}
	]);
	let prefs = defaults.validPrefs(stored);
	let service = prefs.getarchive_default_archive_service;
	let defaultService = service == "webcitation.org" && !prefs.getarchive_show_webcitation ? "archive.org" : service;
	let target = services.extractOriginalUrl(tab.url) || tab.url;
	let cached = prefs.getarchive_check_archives && services.isGoodToArchive(target, "") ? ((session && session[CHECK_KEY]) || {})[target] : null;
	let fresh = cached != null && Date.now() - cached.time < CHECK_TTL;
	return { notArchived: fresh && cached.result != null && cached.result.state == "none", defaultService: defaultService, toolbarAction: prefs.getarchive_toolbar_action };
}

async function init(){
	for(let element of document.querySelectorAll("[data-i18n]")){
		let text = message(element.getAttribute("data-i18n"));
		if(text) element.textContent = text;
	}
	document.documentElement.lang = browser.i18n.getUILanguage();
	let tabs = await browser.tabs.query({ active: true, currentWindow: true });
	if(tabs.length == 0) return;
	let tabId = tabs[0].id;
	let info = await readInfo(tabs[0]).catch(() => null);
	if(info == null){
		// Storage can't be read here: ask the background
		info = (await browser.runtime.sendMessage({ type: "popup", action: "info", tabId: tabId })) || {};
	}
	// popup.html is the popup of the manifest, so the browser always opens it, also when the background sleeps (Firefox
	// opened nothing when it had to wake up first). Where a click should open, copy or save the archive, the background does that.
	if(!showsMenu(info)){
		await browser.runtime.sendMessage({ type: "popup", action: "click", tabId: tabId });
		window.close();
		return;
	}
	// Without archive.org: saving into it comes first, getting or copying it makes no sense
	let items = info.notArchived ? [ALL[4], ALL[1], ALL[3], ALL[5], ALL[6]] : ALL;
	document.getElementById("not_archived").hidden = !info.notArchived;
	let actions = document.getElementById("actions");
	items.forEach((item, index) => actions.appendChild(button(tabId, item, info.notArchived ? index == 0 : item[0] == "get" && item[1] == info.defaultService)));
}

init().catch(console.error);
