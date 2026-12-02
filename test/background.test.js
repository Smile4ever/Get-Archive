"use strict";
// Runs the background scripts against a fake browser API
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ROOT } = require("./helpers.js");

const SCRIPTS = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).background.scripts;
const SERVICE_WORKER = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).background.service_worker;
const EXTENSION_ID = "getarchive@hugsmile.eu";

function event(){
	let listeners = [];
	return {
		listeners: listeners,
		addListener: (fn) => listeners.push(fn),
		removeListener: (fn) => listeners.splice(listeners.indexOf(fn), 1),
		fire: (...args) => listeners.map((fn) => fn(...args))
	};
}

// A fake Firefox, or a fake Chrome with { chrome: true }: no theme_icons, menu icons, tab menus, event filters or clipboard in the background
function createBrowser(initialStorage, options){
	let chrome = options != null && options.chrome === true;
	let local = Object.assign({}, initialStorage);
	let session = {};
	let onChanged = event();
	let area = (store, name) => ({
		get: async (keys) => {
			let result = {};
			for(let key of keys == null ? Object.keys(store) : [].concat(keys)) if(store[key] !== undefined) result[key] = JSON.parse(JSON.stringify(store[key]));
			return result;
		},
		set: async (values) => {
			let changes = {};
			for(let key of Object.keys(values)){
				changes[key] = { oldValue: store[key], newValue: values[key] };
				store[key] = JSON.parse(JSON.stringify(values[key]));
			}
			if(name == "local") setTimeout(() => onChanged.fire(changes, name), 0);
		},
		remove: async (keys) => {
			for(let key of [].concat(keys)) delete store[key];
		}
	});

	let nextTabId = 100;
	let browser = {
		local: local,
		sessionData: session,
		menus: [],
		created: [],
		updated: [],
		removed: [],
		shown: [],
		clipboard: [],
		// Text that the clipboard API reads
		clipboardText: "https://example.com/clipboard",
		icons: [],
		offscreenDocuments: 0,
		optionsOpened: 0,
		visited: [],
		searches: [],
		// Answers of the content script: (tabId, request) => answer
		contentScript: () => null,
		runtime: {
			id: EXTENSION_ID,
			lastError: null,
			getManifest: () => ({ version: "2026.11.30" }),
			getURL: (file) => (chrome ? "chrome-extension://test/" : "moz-extension://test/") + file,
			openOptionsPage: async () => { browser.optionsOpened++; },
			onMessage: event(), onStartup: event(), onInstalled: event()
		},
		i18n: {
			getMessage: (id, substitutions) => id + (substitutions ? ":" + [].concat(substitutions).join(",") : ""),
			getUILanguage: () => "en-US"
		},
		storage: { local: area(local, "local"), session: area(session, "session"), onChanged: onChanged },
		badges: [],
		// The badge and the tooltip of the toolbar button per tab
		tabBadges: {},
		tabTitles: {},
		tabPopups: {},
		cleared: [],
		action: {
			setIcon: async (details) => { browser.icons.push(details.path); }, enable: async () => {}, disable: async () => {}, onClicked: event(),
			setBadgeText: async (details) => { if(details.tabId != null) browser.tabBadges[details.tabId] = details.text; else browser.badges.push(details.text); },
			setBadgeBackgroundColor: async () => {},
			setTitle: async (details) => { if(details.tabId != null) browser.tabTitles[details.tabId] = details.title; },
			setPopup: async (details) => { if(details.tabId != null) browser.tabPopups[details.tabId] = details.popup; }
		},
		contextMenus: {
			onClicked: event(),
			removeAll: async () => { browser.menus.length = 0; },
			create: (properties, callback) => {
				if(chrome && (properties.icons != null || properties.contexts.includes("tab"))){
					throw new TypeError("Error in invocation of contextMenus.create");
				}
				browser.runtime.lastError = browser.menus.some((menu) => menu.id == properties.id) ? { message: "duplicate id" } : null;
				if(browser.runtime.lastError == null) browser.menus.push(properties);
				if(callback) callback();
				browser.runtime.lastError = null;
			},
			update: async (id, properties) => {
				let menu = browser.menus.find((menu) => menu.id == id);
				if(menu == null) throw new Error("Cannot find menu item with id " + id);
				Object.assign(menu, properties);
			},
			// Firefox only
			onShown: chrome ? undefined : event(),
			onHidden: chrome ? undefined : event(),
			refresh: chrome ? undefined : async () => { browser.menuRefreshes++; }
		},
		menuRefreshes: 0,
		// The active tab of the focused window
		activeTab: { id: 1, active: true, url: "https://example.com/" },
		windows: { onFocusChanged: event() },
		tabs: {
			onUpdated: event(), onRemoved: event(), onActivated: event(),
			query: async () => [browser.activeTab],
			create: async (properties) => { let tab = Object.assign({ id: nextTabId++ }, properties); browser.created.push(properties); return tab; },
			update: async (tabId, properties) => { browser.updated.push([tabId, properties.url]); return { id: tabId, url: properties.url }; },
			get: async (tabId) => ({ id: tabId, status: "loading", url: "about:blank" }),
			remove: async (tabId) => { browser.removed.push(tabId); },
			sendMessage: async (tabId, request) => browser.contentScript(tabId, request)
		},
		notifications: {
			create: async (id, options) => { browser.shown.push(Object.assign({ id: id }, options)); return id; },
			clear: async (id) => { browser.cleared.push(id); return true; },
			onClicked: event()
		},
		history: { addUrl: async (details) => { browser.visited.push(details.url); } },
		search: { query: async (details) => { browser.searches.push(details); } },
		webRequest: { onCompleted: event(), onErrorOccurred: event() }
	};
	if(chrome){
		let onUpdated = browser.tabs.onUpdated;
		let addListener = onUpdated.addListener;
		onUpdated.addListener = (fn, filter) => {
			if(filter !== undefined) throw new TypeError("This event does not support filters");
			addListener(fn);
		};
		// The offscreen document (src/background/offscreen.js) answers messages with target "offscreen"
		browser.offscreen = {
			createDocument: async (details) => {
				assert.strictEqual(details.url, "offscreen.html");
				if(browser.offscreenDocuments > 0) throw new Error("Only a single offscreen document may be created.");
				browser.offscreenDocuments++;
			},
			closeDocument: async () => {
				if(browser.offscreenDocuments == 0) throw new Error("No current offscreen document.");
				browser.offscreenDocuments--;
			}
		};
		browser.runtime.sendMessage = async (request) => {
			assert.strictEqual(browser.offscreenDocuments, 1, "the offscreen document is open");
			assert.strictEqual(request.target, "offscreen");
			if(request.type == "copy"){
				browser.clipboard.push(request.text);
				return true;
			}
			return request.type == "paste" ? browser.clipboardText : null;
		};
	} else {
		browser.runtime.getBrowserInfo = async () => ({ name: "Firefox" });
	}
	return browser;
}

function loadBackground(browser){
	let context = {
		console: console,
		URL: URL,
		Date: Date,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout
	};
	context.globalThis = context;
	vm.createContext(context);
	let run = (script) => vm.runInContext(fs.readFileSync(path.join(ROOT, script), "utf8"), context, { filename: script });
	if(browser.offscreen != null){
		// Chrome: a service worker without navigator.clipboard, that loads the scripts with importScripts()
		context.chrome = browser;
		context.navigator = {};
		context.importScripts = (...scripts) => scripts.forEach((script) => run(path.posix.join(path.posix.dirname(SERVICE_WORKER), script)));
		run(SERVICE_WORKER);
	} else {
		context.browser = browser;
		context.navigator = {
			clipboard: {
				writeText: async (text) => { browser.clipboard.push(text); },
				readText: async () => browser.clipboardText
			}
		};
		for(let script of SCRIPTS) run(script);
	}
	return context;
}

// Sends a message like a content script does: the answer comes through sendResponse
function ask(browser, request, sender){
	return new Promise((resolve) => {
		let keepOpen = browser.runtime.onMessage.listeners[0](request, sender, resolve);
		if(keepOpen !== true) resolve(undefined);
	});
}

// The tests of other menu items without Copy archive link, which has tests of its own
const NO_COPYLINK = { getarchive_show_contextmenu_item_copylink: false, getarchive_show_actionmenu_item_copylink: false };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms || 20));
const plain = (value) => JSON.parse(JSON.stringify(value));
const tab = (url, id) => ({ id: id || 1, index: 0, windowId: 1, url: url });
const failed = (url, tabId, statusCode) => ({ url: url, tabId: tabId || 1, method: "GET", type: "main_frame", statusCode: statusCode || 404, responseHeaders: [] });

test("the listeners are registered synchronously, in Firefox and Chrome", () => {
	for(let chrome of [false, true]){
		let browser = createBrowser({}, { chrome: chrome });
		loadBackground(browser);
		for(let listeners of [browser.runtime.onInstalled, browser.runtime.onStartup, browser.runtime.onMessage, browser.contextMenus.onClicked,
			browser.action.onClicked, browser.tabs.onUpdated, browser.tabs.onRemoved, browser.tabs.onActivated, browser.windows.onFocusChanged,
			browser.webRequest.onCompleted, browser.webRequest.onErrorOccurred, browser.storage.onChanged]){
			assert.strictEqual(listeners.listeners.length, 1);
		}
		if(!chrome){
			assert.strictEqual(browser.contextMenus.onShown.listeners.length, 1);
		}
	}
});

test("the context menus follow the preferences, without duplicates", async () => {
	let browser = createBrowser(NO_COPYLINK);
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	browser.runtime.onStartup.fire();
	await wait();
	assert.deepStrictEqual(browser.menus.map((menu) => menu.id), [
		"get:archive.org", "get:archive.is", "separator", "search:google", "save:archive.org", "save:archive.is",
		"separator-copy", "copy-close", "separator-paste", "paste", "paste-reference",
		"action:archive.org", "action:archive.is", "action-separator", "options", "help"
	]);
	assert.strictEqual(browser.menus.find((menu) => menu.id == "search:google").title, "menu_search:Google");
	assert.strictEqual(browser.menus.find((menu) => menu.id == "options").contexts.join(), "action");

	await browser.storage.local.set({ getarchive_show_contextmenu_item_webcitation: true, getarchive_show_contextmenu_item_archiveis: false, getarchive_search_engine: "auto" });
	await wait();
	assert.deepStrictEqual(browser.menus.filter((menu) => menu.contexts.includes("page") && menu.documentUrlPatterns == null).map((menu) => menu.id), [
		"get:archive.org", "get:webcitation.org", "separator", "search:auto", "save:archive.org", "save:archive.is"
	]);
	assert.strictEqual(browser.menus.find((menu) => menu.id == "search:auto").title, "menu_search_default_engine");
});

test("the menu of the toolbar button follows its own preferences", async () => {
	let browser = createBrowser(Object.assign({ getarchive_show_actionmenu_item_archiveis: false, getarchive_show_actionmenu_item_webcitation: false }, NO_COPYLINK));
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	let actionMenu = () => browser.menus.filter((menu) => menu.contexts.includes("action")).map((menu) => menu.id);
	assert.deepStrictEqual(actionMenu(), ["action:archive.org", "action-separator", "options", "help"]);

	await browser.storage.local.set({ getarchive_show_actionmenu_item_archiveorg: false });
	await wait();
	assert.deepStrictEqual(actionMenu(), ["options", "help"], "no separator without archive services");

	await browser.storage.local.set({ getarchive_show_actionmenu_item_options: false, getarchive_show_actionmenu_item_help: false, getarchive_show_actionmenu_item_webcitation: true });
	await wait();
	assert.deepStrictEqual(actionMenu(), ["action:webcitation.org"]);
	assert.ok(browser.menus.some((menu) => menu.id == "get:archive.is"), "the context menu of the page keeps its own preferences");
});

// Ids of the visible menu items of a context
// Without the items that only some pages have (documentUrlPatterns): the browser checks those itself
const visibleMenus = (browser, context) => browser.menus.filter((menu) => menu.contexts.includes(context) && menu.visible !== false && menu.documentUrlPatterns == null).map((menu) => menu.id);

test("Firefox: on a page of an archive the menus don't get or save that page with the same archive", async () => {
	let browser = createBrowser(NO_COPYLINK);
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	let shown = (pageUrl) => { browser.contextMenus.onShown.fire({ contexts: ["page"], pageUrl: pageUrl }, tab(pageUrl)); return wait(); };

	await shown("https://web.archive.org/web/20190102030405/https://example.com/");
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["get:archive.is", "separator", "search:google", "save:archive.is"]);
	assert.deepStrictEqual(visibleMenus(browser, "action"), ["action:archive.is", "action-separator", "options", "help"]);
	assert.strictEqual(browser.menuRefreshes, 1);

	await shown("https://archive.ph/AbCdE");
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["get:archive.org", "separator", "search:google", "save:archive.org"]);
	assert.strictEqual(browser.menuRefreshes, 2);

	await shown("https://archive.org/details/book");
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["get:archive.org", "get:archive.is", "separator", "search:google", "save:archive.org", "save:archive.is"], "not a snapshot of the Wayback Machine");
	await shown("https://example.com/");
	assert.strictEqual(browser.menuRefreshes, 3, "no refresh when nothing changes");

	// Only archive.org in the menu: no separator above the search
	await browser.storage.local.set({ getarchive_show_contextmenu_item_archiveis: false });
	await wait();
	await shown("https://web.archive.org/web/1/https://example.com/");
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["search:google", "save:archive.is"]);

	// A rebuild keeps the items hidden
	await browser.storage.local.set({ getarchive_search_engine: "bing" });
	await wait();
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["search:bing", "save:archive.is"]);
});

test("Chrome: the menus follow the active tab", async () => {
	let browser = createBrowser(NO_COPYLINK, { chrome: true });
	loadBackground(browser);
	browser.activeTab = { id: 1, active: true, url: "https://archive.is/20120530154426/https://example.com/" };
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["get:archive.org", "separator", "search:google", "save:archive.org"]);

	browser.activeTab = { id: 2, active: true, url: "https://example.com/" };
	browser.tabs.onActivated.fire({ tabId: 2, windowId: 1 });
	await wait();
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["get:archive.org", "get:archive.is", "separator", "search:google", "save:archive.org", "save:archive.is"]);

	browser.activeTab = { id: 2, active: true, url: "https://web.archive.org/web/1/https://example.com/" };
	browser.tabs.onUpdated.fire(2, { url: browser.activeTab.url }, browser.activeTab);
	await wait();
	assert.deepStrictEqual(visibleMenus(browser, "page"), ["get:archive.is", "separator", "search:google", "save:archive.is"]);

	browser.activeTab = { id: 3, active: true, url: "https://example.org/" };
	browser.windows.onFocusChanged.fire(2);
	await wait();
	assert.strictEqual(visibleMenus(browser, "page").length, 6);
});

test("context menu: copy and close on archive pages, paste in text fields", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	let menu = (id) => browser.menus.find((menu) => menu.id == id);
	assert.ok(menu("copy-close").documentUrlPatterns.includes("*://*.archive.org/*"));
	assert.ok(menu("copy-close").documentUrlPatterns.includes("*://*.archive.ph/*"));
	assert.ok(!menu("copy-close").contexts.includes("editable"));
	assert.deepStrictEqual(plain(menu("paste").contexts), ["editable"]);
	assert.strictEqual(menu("paste").documentUrlPatterns, undefined);
	assert.deepStrictEqual(plain(menu("paste-reference").documentUrlPatterns), ["*://nl.wikipedia.org/*"]);

	let requests = [];
	browser.contentScript = (tabId, request) => { requests.push([tabId, request]); return true; };
	let snapshot = tab("https://web.archive.org/web/20190102030405/https://example.com/", 4);
	browser.contextMenus.onClicked.fire({ menuItemId: "copy-close", pageUrl: snapshot.url }, snapshot);
	browser.contextMenus.onClicked.fire({ menuItemId: "paste", editable: true, frameId: 0 }, tab("https://example.com/", 5));
	browser.contextMenus.onClicked.fire({ menuItemId: "paste-reference", editable: true, frameId: 0 }, tab("https://nl.wikipedia.org/w/index.php?action=edit", 6));
	await wait();
	assert.deepStrictEqual(browser.clipboard, [snapshot.url]);
	assert.deepStrictEqual(browser.removed, [4]);
	// The tab is gone, so the toolbar button and a notification tell that the URL was copied
	assert.deepStrictEqual(browser.badges, ["✓"]);
	assert.strictEqual(browser.shown.length, 1);

	// Every copy is a new notification (an update of the same notification doesn't pop up on Windows), the previous one goes away
	browser.contextMenus.onClicked.fire({ menuItemId: "copy-close", pageUrl: snapshot.url }, snapshot);
	await wait();
	assert.strictEqual(browser.shown.length, 2);
	assert.notStrictEqual(browser.shown[0].id, browser.shown[1].id);
	assert.deepStrictEqual(browser.cleared, [browser.shown[0].id]);
	assert.deepStrictEqual(plain(requests).filter(([tabId]) => tabId != 4), [[5, { type: "paste", reference: false }], [6, { type: "paste", reference: true }]]);

	// Turned off in the options
	await browser.storage.local.set({ getarchive_show_contextmenu_item_copy: false, getarchive_show_contextmenu_item_paste: false });
	await wait();
	assert.ok(!browser.menus.some((menu) => /^(copy-close|separator-copy|paste|separator-paste|paste-reference)$/.test(menu.id)));
});

test("old preferences are migrated", async () => {
	let browser = createBrowser({ getarchive_default_archive_service: "webcache.googleusercontent.com", getarchive_show_contextmenu_item_googlecache: true });
	let context = loadBackground(browser);
	let prefs = await context.GetArchive.background.ensureState();
	assert.strictEqual(prefs.getarchive_default_archive_service, "archive.org");
	assert.deepStrictEqual(browser.local, { getarchive_default_archive_service: "archive.org" });
});

test("an update gets the new defaults of the shortcuts, a new install has them too", async () => {
	let browser = createBrowser({ getarchive_disable_all_shortcuts: true, getarchive_enable_ctrl_c: true });
	let context = loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "update", previousVersion: "2026.11.30.1" });
	await wait();
	assert.strictEqual(browser.local.getarchive_disable_all_shortcuts, false);
	assert.strictEqual(browser.local.getarchive_enable_ctrl_c, false);
	let prefs = context.GetArchive.background.getState();
	assert.strictEqual(prefs.getarchive_disable_all_shortcuts, false);
	assert.strictEqual(prefs.getarchive_key_services, false);
	assert.strictEqual(prefs.getarchive_archiveorg_keyboard_shortcut_enabled, true);

	browser = createBrowser();
	context = loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.strictEqual(browser.local.getarchive_disable_all_shortcuts, undefined);
	prefs = context.GetArchive.background.getState();
	assert.strictEqual(prefs.getarchive_disable_all_shortcuts, false, "Ctrl+3, Ctrl+4 and Ctrl+5 work");
	assert.strictEqual(prefs.getarchive_enable_ctrl_c, false);
	assert.strictEqual(prefs.getarchive_key_search, false);
});

test("automatic retrieval forwards a dead page once, also when going back", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	let onCompleted = browser.webRequest.onCompleted;
	let onTabUpdated = browser.tabs.onUpdated;

	onCompleted.fire(failed("https://example.com/gone"));
	await wait();
	assert.deepStrictEqual(browser.updated, [[1, "https://web.archive.org/web/1/https://example.com/gone"]]);
	assert.strictEqual(browser.shown[0].message, "notify_load_failed_auto:404\n\nhttps://example.com/gone");

	// The user goes back to the dead page
	onTabUpdated.fire(1, { url: "https://web.archive.org/web/1/https://example.com/gone" }, tab("https://web.archive.org/web/1/https://example.com/gone"));
	onTabUpdated.fire(1, { url: "https://example.com/gone" }, tab("https://example.com/gone"));
	onCompleted.fire(failed("https://example.com/gone"));
	await wait();
	assert.strictEqual(browser.updated.length, 1, "no loop");

	// Another page and then the dead page again
	onTabUpdated.fire(1, { url: "https://example.com/" }, tab("https://example.com/"));
	await wait();
	onCompleted.fire(failed("https://example.com/gone"));
	await wait();
	assert.strictEqual(browser.updated.length, 2);
});

test("automatic retrieval: two tabs at the same time", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.webRequest.onCompleted.fire(failed("https://example.com/a", 1));
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://example.org/b", 2), { error: "NS_ERROR_UNKNOWN_HOST" }));
	await wait();
	assert.deepStrictEqual(plain(browser.sessionData.retrievedTabs), { 1: "https://example.com/a", 2: "https://example.org/b" });
	assert.deepStrictEqual(Object.keys(browser.sessionData.pendingTabs), ["1", "2"]);
});

test("automatic retrieval skips what isn't a dead page", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.webRequest.onCompleted.fire(failed("https://web.archive.org/web/1/https://example.com/gone"));
	browser.webRequest.onCompleted.fire(failed("http://localhost:8080/"));
	browser.webRequest.onCompleted.fire(failed("https://en.wikipedia.org/wiki/Not_yet"));
	browser.webRequest.onCompleted.fire(failed("https://example.com/", 1, 200));
	browser.webRequest.onCompleted.fire(Object.assign(failed("https://example.com/"), { method: "POST" }));
	browser.webRequest.onCompleted.fire(Object.assign(failed("https://example.com/"), { tabId: -1 }));
	browser.webRequest.onCompleted.fire(Object.assign(failed("https://example.com/", 1, 503), { responseHeaders: [{ name: "CF-Mitigated", value: "challenge" }] }));
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://example.com/"), { error: "NS_BINDING_ABORTED" }));
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.deepStrictEqual(browser.shown, []);
});

test("without automatic retrieval there's only a notification", async () => {
	let browser = createBrowser({ getarchive_automatic_retrieval: false });
	loadBackground(browser);
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://example.com/gone"), { error: "NS_ERROR_CONNECTION_REFUSED" }));
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.strictEqual(browser.shown[0].message, "notify_load_failed_manual:NS_ERROR_CONNECTION_REFUSED\n\nhttps://example.com/gone");
});

test("the toolbar button opens the archive next to the tab and copies the snapshot URL", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: false } : null;
	browser.action.onClicked.fire(Object.assign(tab("https://example.com/page", 7), { index: 3 }));
	await wait();
	assert.deepStrictEqual(plain(browser.created), [{ url: "https://web.archive.org/web/1/https://example.com/page", active: true, windowId: 1, openerTabId: 7, index: 4 }]);

	// The redirect of the Wayback Machine to a snapshot
	let snapshot = "https://web.archive.org/web/20190102030405/https://example.com/page";
	browser.tabs.onUpdated.fire(100, { status: "loading", url: snapshot }, tab(snapshot, 100));
	browser.tabs.onUpdated.fire(100, { status: "complete" }, Object.assign(tab(snapshot, 100), { title: " Example page " }));
	await wait();
	assert.deepStrictEqual(browser.clipboard, [snapshot]);
	assert.deepStrictEqual(plain(browser.shown.map((notification) => [notification.title, notification.message])), [["notify_copied_title:web.archive.org", "Example page\n" + snapshot + "\nJanuary 2, 2019"]]);
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});

	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab(snapshot, 100));
	await wait();
	assert.strictEqual(browser.clipboard.length, 1, "copied once");
});

test("a snapshot that loads before it was marked is copied", async () => {
	let dead = "https://example.com/gone";
	let snapshot = "https://web.archive.org/web/20190102030405/https://example.com/gone";
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: false } : null;

	// Same tab: the dead page finishes loading and the snapshot loads before tabs.update() answers
	let update = browser.tabs.update;
	browser.tabs.update = async (tabId, properties) => {
		browser.tabs.onUpdated.fire(1, { status: "complete" }, tab(dead));
		await wait();
		browser.tabs.onUpdated.fire(1, { status: "loading", url: snapshot }, tab(snapshot));
		browser.tabs.onUpdated.fire(1, { status: "complete" }, tab(snapshot));
		await wait();
		return update(tabId, properties);
	};
	browser.webRequest.onCompleted.fire(failed(dead));
	await wait(100);
	assert.deepStrictEqual(browser.clipboard, [snapshot]);
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});

	// New tab: it has loaded when tabs.create() answers
	browser.tabs.get = async (tabId) => Object.assign(tab(snapshot, tabId), { status: "complete" });
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait();
	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab(snapshot, 100));
	await wait();
	assert.deepStrictEqual(browser.clipboard, [snapshot, snapshot], "copied once");
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});
});

test("a dead page or an archive page is replaced, a page that loads is not", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: tabId == 1 } : null;
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", pageUrl: "https://example.com/404" }, tab("https://example.com/404", 1));
	browser.contextMenus.onClicked.fire({ menuItemId: "action:archive.is" }, tab("https://web.archive.org/web/1/https://example.com/a", 2));
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", pageUrl: "https://example.com/ok" }, tab("https://example.com/ok", 3));
	await wait();
	assert.deepStrictEqual(browser.updated.sort(), [[1, "https://archive.is/https://example.com/404"], [2, "https://archive.is/https://example.com/a"]]);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://archive.is/https://example.com/ok"]);
});

test("context menu: a link, a URL in the selected text and the links in the selection", async () => {
	let browser = createBrowser({ getarchive_related_tabs: false });
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getSelectionLinks" ? ["https://example.com/1", "https://example.com/2"] : null;
	let page = tab("https://example.com/");
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.org", linkUrl: "https://example.com/link", pageUrl: page.url }, page);
	browser.contextMenus.onClicked.fire({ menuItemId: "save:archive.is", selectionText: "see ttp://example.com/text.", pageUrl: page.url }, page);
	await wait();
	browser.contextMenus.onClicked.fire({ menuItemId: "get:webcitation.org", selectionText: "two links", pageUrl: page.url }, page);
	await wait();
	assert.deepStrictEqual(plain(browser.created), [
		{ url: "https://web.archive.org/web/1/https://example.com/link", active: true, windowId: 1 },
		{ url: "https://archive.is/?run=1&url=http%3A%2F%2Fexample.com%2Ftext", active: true, windowId: 1 },
		{ url: "https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2F1", active: false, windowId: 1 },
		{ url: "https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2F2", active: false, windowId: 1 }
	]);
	assert.deepStrictEqual(Object.keys(browser.sessionData.pendingTabs), ["100", "101"], "only a single archive tab is copied");
});

test("archive.today: forward to the first snapshot and copy the long link", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	let listing = "https://archive.is/https://example.com/";
	let snapshot = "https://archive.ph/AbCdE";
	browser.contentScript = (tabId, request) => {
		switch(request.type){
			case "getPageInfo": return { invalid: false };
			case "getArchiveTodayListing": return { state: "found", firstSnapshot: snapshot };
			case "getLongLink": return "https://archive.ph/2012.05.30-154426/https://example.com/";
		}
		return null;
	};
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", pageUrl: "https://example.com/" }, tab("https://example.com/"));
	await wait();
	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab(listing, 100));
	await wait();
	assert.deepStrictEqual(browser.updated, [[100, snapshot]]);

	browser.tabs.onUpdated.fire(100, { status: "complete", url: snapshot }, tab(snapshot, 100));
	await wait();
	assert.deepStrictEqual(browser.clipboard, ["https://archive.is/20120530154426/https://example.com/"]);
	assert.deepStrictEqual(browser.visited, ["https://archive.is/20120530154426/https://example.com/"]);
});

test("archive.today: no snapshots", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getArchiveTodayListing" ? { state: "none", firstSnapshot: null } : { invalid: false };
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", linkUrl: "https://example.com/" }, tab("https://example.com/"));
	await wait();
	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab("https://archive.is/https://example.com/", 100));
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.deepStrictEqual(browser.shown.map((notification) => notification.message), ["notify_not_found"]);
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});
});

test("messages of the content script", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	let sender = { id: EXTENSION_ID, tab: tab("https://web.archive.org/web/20190102030405/https://example.com/") };

	assert.strictEqual(browser.runtime.onMessage.listeners[0]({ type: "copyPageUrl" }, { id: "evil@example.com", tab: sender.tab }, () => {}), undefined, "only messages of Get Archive");
	assert.strictEqual(browser.runtime.onMessage.listeners[0]({ type: "copyPageUrl" }, { id: EXTENSION_ID }, () => {}), undefined, "only messages of a tab");

	assert.strictEqual(await ask(browser, { type: "copyPageUrl", close: true }, sender), true);
	assert.deepStrictEqual(browser.clipboard, [sender.tab.url]);
	assert.deepStrictEqual(browser.removed, [1]);
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), "https://example.com/clipboard");
	assert.strictEqual(await ask(browser, { type: "copyPageUrl" }, { id: EXTENSION_ID, tab: tab("about:blank") }), false);

	await ask(browser, { type: "openArchive", service: "archive.org", url: "https://example.com/selected" }, { id: EXTENSION_ID, tab: tab("https://example.com/") });
	assert.strictEqual(await ask(browser, { type: "openArchive", service: "webcache.googleusercontent.com" }, sender), null);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/web/1/https://example.com/selected"]);
});

test("search: the context menu has an item per chosen search engine, also one that the user added", async () => {
	let wiki = { id: "custom-wiki", name: "Wikipedia", url: "https://nl.wikipedia.org/w/index.php?search=%s&ns0=1" };
	let browser = createBrowser({
		getarchive_search_engine: "duckduckgo",
		getarchive_search_engines_menu: ["google", "custom-wiki", "auto", "custom-gone"],
		getarchive_custom_search_engines: [wiki]
	});
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	let search = browser.menus.filter((menu) => menu.id.startsWith("search:"));
	assert.deepStrictEqual(search.map((menu) => menu.id), ["search:google", "search:custom-wiki", "search:auto"], "a search engine that doesn't exist is left out");
	assert.deepStrictEqual(search.map((menu) => menu.title), ["menu_search:Google", "menu_search:Wikipedia", "menu_search_default_engine"]);
	assert.strictEqual(search[1].icons["16"], "icons/search/custom.svg");

	// The menu item says which search engine; the key g uses the default one
	browser.contextMenus.onClicked.fire({ menuItemId: "search:custom-wiki", selectionText: "dode link" }, tab("https://example.com/", 1));
	await wait();
	await ask(browser, { type: "search" }, { id: EXTENSION_ID, tab: tab("https://example.com/", 2) });
	assert.deepStrictEqual(browser.updated, [[1, "https://nl.wikipedia.org/w/index.php?search=dode%20link&ns0=1"], [2, "https://duckduckgo.com/?q=https%3A%2F%2Fexample.com%2F"]]);

	// No search engine ticked: no search item
	await browser.storage.local.set({ getarchive_search_engines_menu: [] });
	await wait();
	assert.ok(!browser.menus.some((menu) => menu.id.startsWith("search")));
});

test("search: with the default search engine or a search engine of the preferences", async () => {
	let browser = createBrowser({ getarchive_search_engine: "auto" });
	let context = loadBackground(browser);
	browser.contextMenus.onClicked.fire({ menuItemId: "search", selectionText: "dead link" }, tab("https://example.com/"));
	await wait();
	assert.deepStrictEqual(plain(browser.searches), [{ text: "dead link", tabId: 1 }]);

	await browser.storage.local.set({ getarchive_search_engine: "duckduckgo" });
	await wait();
	assert.strictEqual(context.GetArchive.background.getState().getarchive_search_engine, "duckduckgo");
	browser.contextMenus.onClicked.fire({ menuItemId: "search", linkUrl: "https://example.com/files/report.pdf" }, tab("https://example.com/"));
	await wait();
	assert.deepStrictEqual(browser.updated, [[1, "https://duckduckgo.com/?q=site%3Aexample.com%20report.pdf"]]);
});

test("search: on an edit page of a wiki the edit page stays open", async () => {
	let browser = createBrowser({ getarchive_search_engine: "auto" });
	let context = loadBackground(browser);
	let edit = tab("https://nl.wikipedia.org/w/index.php?title=Voorbeeld&action=edit", 5);
	browser.contextMenus.onClicked.fire({ menuItemId: "search", selectionText: "dead link" }, edit);
	await wait();
	assert.deepStrictEqual(plain(browser.searches), [{ text: "dead link", disposition: "NEW_TAB" }]);

	await browser.storage.local.set({ getarchive_search_engine: "duckduckgo" });
	await wait();
	assert.strictEqual(context.GetArchive.background.getState().getarchive_search_engine, "duckduckgo");
	browser.contextMenus.onClicked.fire({ menuItemId: "search", linkUrl: "https://example.com/files/report.pdf" }, edit);
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://duckduckgo.com/?q=site%3Aexample.com%20report.pdf"]);
});

test("Chrome: menus without icons and tab menu, the dark icon for the browser theme", async () => {
	let browser = createBrowser(NO_COPYLINK, { chrome: true });
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.deepStrictEqual(browser.menus.map((menu) => menu.id), [
		"get:archive.org", "get:archive.is", "separator", "search:google", "save:archive.org", "save:archive.is",
		"separator-copy", "copy-close", "separator-paste", "paste", "paste-reference",
		"action:archive.org", "action:archive.is", "action-separator", "help"
	]);
	assert.ok(browser.menus.every((menu) => menu.icons == null && !menu.contexts.includes("tab")));
	assert.deepStrictEqual(browser.icons, ["/icons/dark/getarchive-64.png"]);

	await browser.storage.local.set({ getarchive_icon_theme: "light" });
	await wait();
	assert.deepStrictEqual(browser.icons.slice(1), ["/icons/light/getarchive-64.png"]);
});

test("Firefox: menus with icons and tab menu, theme_icons for the browser theme", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	// Icons for the archive services and the search engine
	assert.ok(browser.menus.filter((menu) => /^(get|save|action):|^search$/.test(menu.id)).every((menu) => menu.icons != null));
	assert.ok(browser.menus.find((menu) => menu.id == "get:archive.org").contexts.includes("tab"));
	assert.deepStrictEqual(browser.icons, [null]);
});

test("Firefox: Options in the menu of the toolbar button opens the options page", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contextMenus.onClicked.fire({ menuItemId: "options" }, tab("https://example.com/", 1));
	await wait();
	assert.strictEqual(browser.optionsOpened, 1);
	assert.deepStrictEqual(browser.created, []);
	assert.deepStrictEqual(browser.updated, []);
});

test("Chrome: the clipboard through an offscreen document", async () => {
	let browser = createBrowser({}, { chrome: true });
	let context = loadBackground(browser);
	let sender = { id: EXTENSION_ID, tab: tab("https://web.archive.org/web/20190102030405/https://example.com/") };

	assert.strictEqual(await ask(browser, { type: "copyPageUrl" }, sender), true);
	assert.deepStrictEqual(browser.clipboard, [sender.tab.url]);
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), "https://example.com/clipboard");
	assert.strictEqual(browser.offscreenDocuments, 0, "closed again");

	// At the same time: one after another, so there is only one offscreen document
	let answers = await Promise.all([
		ask(browser, { type: "readClipboard" }, sender),
		context.GetArchive.background.copyTabUrl(tab("https://archive.is/20120530154426/https://example.com/")),
		ask(browser, { type: "readClipboard" }, sender)
	]);
	assert.deepStrictEqual(answers, ["https://example.com/clipboard", true, "https://example.com/clipboard"]);
	assert.strictEqual(browser.offscreenDocuments, 0);

	// An offscreen document that is still open (the service worker stopped) is used and closed
	browser.offscreenDocuments = 1;
	browser.clipboardText = "https://example.com/other";
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), "https://example.com/other");
	assert.strictEqual(browser.offscreenDocuments, 0);
});

test("Chrome: copying falls back to the page when the offscreen document fails", async () => {
	let browser = createBrowser({}, { chrome: true });
	loadBackground(browser);
	browser.runtime.sendMessage = async () => { throw new Error("Could not establish connection"); };
	let copied = [];
	browser.contentScript = (tabId, request) => {
		if(request.type == "copy"){
			copied.push(request.text);
			return true;
		}
		return null;
	};
	let sender = { id: EXTENSION_ID, tab: tab("https://web.archive.org/web/20190102030405/https://example.com/") };
	assert.strictEqual(await ask(browser, { type: "copyPageUrl" }, sender), true);
	assert.deepStrictEqual(copied, [sender.tab.url]);
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), null);
	assert.strictEqual(browser.offscreenDocuments, 0);
});

test("Chrome: network errors forward a dead page", async () => {
	let browser = createBrowser({}, { chrome: true });
	loadBackground(browser);
	let details = (error, tabId) => ({ url: "https://dead.example.com/", tabId: tabId, method: "GET", type: "main_frame", error: error });
	browser.webRequest.onErrorOccurred.fire(details("net::ERR_NAME_NOT_RESOLVED", 1));
	browser.webRequest.onErrorOccurred.fire(details("net::ERR_ABORTED", 2));
	browser.webRequest.onErrorOccurred.fire(details("net::ERR_CERT_DATE_INVALID", 3));
	await wait();
	assert.deepStrictEqual(browser.updated, [[1, "https://web.archive.org/web/1/https://dead.example.com/"]]);
});

test("archive.today: the domain of the options is opened, saved into and copied", async () => {
	let browser = createBrowser({ getarchive_archivetoday_domain: "archive.ph", getarchive_related_tabs: false });
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: false } : null;
	let page = tab("https://example.com/");
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", linkUrl: "https://example.com/a" }, page);
	browser.contextMenus.onClicked.fire({ menuItemId: "save:archive.is", linkUrl: "https://example.com/b" }, page);
	await wait();
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://archive.ph/https://example.com/a", "https://archive.ph/?run=1&url=https%3A%2F%2Fexample.com%2Fb"]);

	// The long link has the chosen domain, also for a snapshot on another domain of archive.today
	let context = loadBackground(createBrowser({ getarchive_archivetoday_domain: "archive.md" }));
	await context.GetArchive.background.ensureState();
	let copied = await context.GetArchive.background.copyTabUrl(tab("https://archive.is/2012.05.30-154426/https://example.com/"));
	assert.strictEqual(copied, true);
	assert.strictEqual(context.GetArchive.services.toLongArchiveTodayUrl("https://archive.is/2012.05.30-154426/https://example.com/"), "https://archive.md/20120530154426/https://example.com/");
});

test("Help in the menu of the toolbar button opens the user guide", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contextMenus.onClicked.fire({ menuItemId: "help" }, tab("https://example.com/", 3));
	await wait();
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://github.com/Smile4ever/Get-Archive#readme"]);
});

test("the Wayback Machine opens the snapshot of the options", async () => {
	let browser = createBrowser({ getarchive_wayback_snapshot: "calendar" });
	loadBackground(browser);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait();
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/web/*/https://example.com/page"]);
	await browser.storage.local.set({ getarchive_wayback_snapshot: "newest" });
	await wait();
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait();
	assert.strictEqual(browser.created[1].url, "https://web.archive.org/web/2/https://example.com/page");
});

test("without copying after loading, the snapshot is not copied but the key c still copies", async () => {
	let browser = createBrowser({ getarchive_copy_on_load: false });
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: false } : null;
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait();
	let snapshot = "https://web.archive.org/web/20190102030405/https://example.com/page";
	browser.tabs.onUpdated.fire(100, { status: "complete", url: snapshot }, tab(snapshot, 100));
	await wait();
	assert.deepStrictEqual(browser.clipboard, []);
	assert.deepStrictEqual(browser.shown, []);
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {}, "no longer waiting");

	assert.strictEqual(await ask(browser, { type: "copyPageUrl", close: true }, { id: EXTENSION_ID, tab: tab(snapshot, 100) }), true);
	assert.deepStrictEqual(browser.clipboard, [snapshot]);
});

test("notifications can be turned off per kind, the badge stays", async () => {
	let browser = createBrowser({ getarchive_notify_copy: false, getarchive_notify_retrieval: false });
	loadBackground(browser);
	browser.webRequest.onCompleted.fire(failed("https://example.com/gone"));
	await wait();
	assert.strictEqual(browser.updated.length, 1, "retrieved without a notification");
	let snapshot = "https://web.archive.org/web/20190102030405/https://example.com/gone";
	assert.strictEqual(await ask(browser, { type: "copyPageUrl", close: false }, { id: EXTENSION_ID, tab: tab(snapshot, 1) }), true);
	assert.deepStrictEqual(browser.shown, []);
	assert.deepStrictEqual(browser.badges.filter(Boolean), ["✓"]);

	// Errors still have a notification
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.org", pageUrl: "about:config" }, tab("about:config", 2));
	await wait();
	assert.deepStrictEqual(browser.shown.map((notification) => notification.message), ["notify_unsupported_page"]);

	await browser.storage.local.set({ getarchive_notify_errors: false });
	await wait();
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.org", pageUrl: "about:config" }, tab("about:config", 2));
	await wait();
	assert.strictEqual(browser.shown.length, 1);
});

test("automatic retrieval follows the errors and the sites of the options", async () => {
	let browser = createBrowser({ getarchive_retrieval_errors: "gone", getarchive_retrieval_exclude: "example.org" });
	loadBackground(browser);
	browser.webRequest.onCompleted.fire(failed("https://example.com/busy", 1, 503));
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://example.com/slow", 2), { error: "NS_ERROR_NET_TIMEOUT" }));
	browser.webRequest.onCompleted.fire(failed("https://www.example.org/gone", 3));
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.deepStrictEqual(browser.shown, []);

	browser.webRequest.onCompleted.fire(failed("https://example.com/gone", 4, 410));
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://gone.example.com/", 5), { error: "NS_ERROR_UNKNOWN_HOST" }));
	// A wiki is not skipped any more: the list of the options replaces the default
	browser.webRequest.onCompleted.fire(failed("https://en.wikipedia.org/wiki/Gone", 6));
	await wait();
	assert.deepStrictEqual(browser.updated.map(([tabId]) => tabId).sort(), [4, 5, 6]);
});

test("new tabs in the background", async () => {
	let browser = createBrowser({ getarchive_open_in_background: true });
	loadBackground(browser);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	// A search from an edit page of a wiki opens in a new tab
	browser.contextMenus.onClicked.fire({ menuItemId: "search:google", selectionText: "dead link" }, tab("https://nl.wikipedia.org/w/index.php?title=Voorbeeld&action=edit", 8));
	await wait();
	assert.deepStrictEqual(browser.created.map((created) => created.active), [false, false]);
	browser.contextMenus.onClicked.fire({ menuItemId: "help" }, tab("https://example.com/", 3));
	await wait();
	assert.strictEqual(browser.created[2].active, true, "Help opens in front");
});

test("WebCite is hidden until it is shown in the options", async () => {
	let browser = createBrowser({ getarchive_show_webcitation: false, getarchive_show_contextmenu_item_webcitation: true, getarchive_show_actionmenu_item_webcitation: true, getarchive_default_archive_service: "webcitation.org" });
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.ok(!browser.menus.some((menu) => menu.id.includes("webcitation")));
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait();
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/web/1/https://example.com/page"], "archive.org instead");

	await browser.storage.local.set({ getarchive_show_webcitation: true });
	await wait();
	assert.deepStrictEqual(browser.menus.filter((menu) => menu.id.includes("webcitation")).map((menu) => menu.id), ["get:webcitation.org", "action:webcitation.org"]);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait();
	assert.strictEqual(browser.created[1].url, "https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2Fpage");
});

test("Paste as archive reference is on the wiki of the options", async () => {
	let browser = createBrowser({ getarchive_wiki: "en.wikipedia.org" });
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.deepStrictEqual(plain(browser.menus.find((menu) => menu.id == "paste-reference").documentUrlPatterns), ["*://en.wikipedia.org/*"]);
});

// A fake fetch for the archive checks: the pages that archive.org has. Anything else that is asked fails the test.
// archiveToday: the pages that archive.today has; without it, archive.today may not be asked (it is never prefetched).
function fakeArchives(context, archived, archiveToday){
	let asked = [];
	context.fetch = async (url) => {
		asked.push(url);
		let timemap = /^https:\/\/archive\.\w+\/timemap\//.exec(url);
		if(timemap != null){
			assert.ok(archiveToday != null, "archive.today is only asked when copying: " + url);
			let page = url.substring(timemap[0].length);
			if(!archiveToday.includes(page)){
				return { ok: false, status: 404, text: async () => "" };
			}
			let text = "<" + page + '>; rel="original",\n' +
				"<http://archive.md/20120530154426/" + page + '>; rel="first memento"; datetime="Wed, 30 May 2012 15:44:26 GMT",\n' +
				"<http://archive.md/20200304050607/" + page + '>; rel="last memento"; datetime="Wed, 04 Mar 2020 05:06:07 GMT"';
			return { ok: true, status: 200, text: async () => text };
		}
		assert.ok(url.startsWith("https://archive.org/wayback/available?url="), "only archive.org is asked: " + url);
		let page = decodeURIComponent(url.substring("https://archive.org/wayback/available?url=".length).replace(/&timestamp=1$/, ""));
		let closest = archived.includes(page) ? { available: true, status: "200", url: "http://web.archive.org/web/20190102030405/" + page } : undefined;
		return { ok: true, status: 200, json: async () => ({ url: page, archived_snapshots: closest ? { closest: closest } : {} }) };
	};
	return asked;
}

test("search: the key g with the search engine chosen on the page, and the new search engines", async () => {
	let browser = createBrowser({ getarchive_search_engines_menu: ["google", "qwant", "wiki"], getarchive_wiki: "de.wikipedia.org" });
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.deepStrictEqual(browser.menus.filter((menu) => menu.id.startsWith("search:")).map((menu) => menu.title), ["menu_search:Google", "menu_search:Qwant", "menu_search:de.wikipedia.org"]);
	let sender = { id: EXTENSION_ID, tab: tab("https://nl.wikipedia.org/w/index.php?title=Voorbeeld&action=edit", 4) };
	await ask(browser, { type: "search", engine: "wiki" }, sender);
	await ask(browser, { type: "search", engine: "qwant" }, sender);
	await ask(browser, { type: "search", engine: "unknown" }, sender);
	assert.deepStrictEqual(browser.created.map((created) => created.url.replace(/[?].*/, "")), ["https://de.wikipedia.org/w/index.php", "https://www.qwant.com/", "https://www.google.com/search"], "an unknown one: the default");
});

test("archive check: turned off, nothing is asked", async () => {
	let browser = createBrowser({ getarchive_check_archives: false });
	let context = loadBackground(browser);
	let asked = fakeArchives(context, []);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	browser.contextMenus.onShown.fire({ contexts: ["link"], linkUrl: "https://example.com/link", pageUrl: "https://example.com/" }, tab("https://example.com/", 1));
	browser.webRequest.onCompleted.fire(failed("https://example.com/gone", 3));
	await wait();
	assert.deepStrictEqual(asked, []);
	assert.strictEqual(browser.created.length, 1);
});

for(let chrome of [false, true]){
	test((chrome ? "Chrome" : "Firefox") + " archive check: the page in front is checked with archive.org, the toolbar button shows the answer", async () => {
		let browser = createBrowser({ getarchive_check_archives: true }, { chrome: chrome });
		let context = loadBackground(browser);
		let asked = fakeArchives(context, ["https://example.com/page"]);
		browser.activeTab = { id: 1, active: true, url: "https://example.com/page" };
		browser.runtime.onInstalled.fire({ reason: "install" });
		await wait(50);
		let title = (id) => browser.menus.find((menu) => menu.id == id).title;
		assert.strictEqual(browser.tabBadges[1], "✓");
		assert.strictEqual(browser.tabTitles[1], "Get Archive – archive.org: January 2, 2019");
		assert.strictEqual(title("action:archive.org"), "menu_get_archiveorg – January 2, 2019");
		assert.strictEqual(title("action:archive.is"), "menu_get_archiveis", "archive.today is never asked");
		assert.strictEqual(title("get:archive.org"), "menu_get_archiveorg", "the context menu is never about a check");
		assert.strictEqual(asked.length, 1);

		// Another tab comes to the front: a local page is never sent, its badge stays empty
		browser.activeTab = { id: 2, active: true, url: "http://localhost/" };
		browser.tabs.onActivated.fire({ tabId: 2 });
		await wait(50);
		assert.strictEqual(browser.tabBadges[2], undefined);
		assert.strictEqual(title("action:archive.org"), "menu_get_archiveorg", "the plain title again");
		// Back to the first tab: from the cache
		browser.activeTab = { id: 1, active: true, url: "https://example.com/page" };
		browser.tabs.onActivated.fire({ tabId: 1 });
		await wait(50);
		assert.strictEqual(title("action:archive.org"), "menu_get_archiveorg – January 2, 2019");
		assert.strictEqual(asked.length, 1, "asked once");

		// A page without a copy loads in the tab in front
		browser.activeTab = { id: 1, active: true, url: "https://example.com/other" };
		browser.tabs.onUpdated.fire(1, { url: "https://example.com/other" }, browser.activeTab);
		await wait(50);
		assert.strictEqual(asked.length, 2);
		assert.strictEqual(browser.tabBadges[1], "✕");
		assert.strictEqual(browser.tabTitles[1], "Get Archive – archive.org: menu_not_archived");
		assert.strictEqual(title("action:archive.org"), "menu_get_archiveorg – menu_not_archived");

		// A local page in that tab: the badge goes away
		browser.activeTab = { id: 1, active: true, url: "http://localhost/" };
		browser.tabs.onUpdated.fire(1, { url: "http://localhost/" }, browser.activeTab);
		await wait(50);
		assert.strictEqual(browser.tabBadges[1], "");
		assert.strictEqual(browser.tabTitles[1], "Get Archive");
	});
}

test("archive check: the copy flash shows on a tab with a badge, which comes back afterwards", async () => {
	let browser = createBrowser({ getarchive_check_archives: true });
	let context = loadBackground(browser);
	fakeArchives(context, ["https://example.com/page"]);
	browser.activeTab = { id: 1, active: true, url: "https://example.com/page" };
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait(50);
	assert.strictEqual(browser.tabBadges[1], "✓");
	browser.clipboard.length = 0;
	// Ctrl+C on that page fails to copy: the tab shows ! for a moment
	context.navigator.clipboard.writeText = async () => { throw new Error("denied"); };
	await ask(browser, { type: "copyPageUrl", close: false }, { id: EXTENSION_ID, tab: tab("https://example.com/page", 1) });
	assert.strictEqual(browser.tabBadges[1], "!");
});

test("archive check: links in the context menus are never checked", async () => {
	let browser = createBrowser({ getarchive_check_archives: true });
	let context = loadBackground(browser);
	browser.activeTab = { id: 1, active: true, url: "http://localhost/" };
	let asked = fakeArchives(context, []);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	browser.contextMenus.onShown.fire({ contexts: ["link"], linkUrl: "https://example.com/link", pageUrl: "http://localhost/" }, tab("http://localhost/", 1));
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.org", linkUrl: "https://example.com/link", pageUrl: "http://localhost/" }, tab("http://localhost/", 1));
	await wait(50);
	assert.deepStrictEqual(asked, []);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/web/1/https://example.com/link"]);
});

test("archive check: an archive without the page offers to save it", async () => {
	let browser = createBrowser({ getarchive_check_archives: true });
	let context = loadBackground(browser);
	fakeArchives(context, []);
	browser.action.onClicked.fire(tab("https://example.com/new", 7));
	await wait(50);
	assert.deepStrictEqual(browser.created, [], "the empty archive doesn't open");
	let offer = browser.shown[0];
	assert.strictEqual(offer.message, "notify_not_archived:archive.org\n\nhttps://example.com/new");
	browser.notifications.onClicked.fire(offer.id);
	await wait();
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/save/https://example.com/new"]);
});

test("archive check: automatic retrieval opens archive.today when archive.org doesn't have the page", async () => {
	let browser = createBrowser({ getarchive_check_archives: true });
	let context = loadBackground(browser);
	let asked = fakeArchives(context, ["https://example.com/kept"]);
	browser.webRequest.onCompleted.fire(failed("https://example.com/gone", 1));
	await wait(50);
	assert.deepStrictEqual(browser.updated, [[1, "https://archive.is/https://example.com/gone"]]);

	browser.webRequest.onCompleted.fire(failed("https://example.com/kept", 2));
	await wait(50);
	assert.deepStrictEqual(browser.updated[1], [2, "https://web.archive.org/web/1/https://example.com/kept"]);
	assert.strictEqual(asked.length, 2, "only archive.org is asked");
});
test("archive check: when the archives don't answer, everything works as before", async () => {
	let browser = createBrowser({ getarchive_check_archives: true });
	let context = loadBackground(browser);
	context.fetch = async () => { throw new TypeError("NetworkError"); };
	browser.webRequest.onCompleted.fire(failed("https://example.com/gone", 1));
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait(50);
	assert.deepStrictEqual(browser.updated, [[1, "https://web.archive.org/web/1/https://example.com/gone"]]);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/web/1/https://example.com/page"]);
	assert.deepStrictEqual(plain(browser.sessionData.archiveChecks || {}), {}, "nothing cached");
});

test("archive check: on a page that archive.org doesn't have, the toolbar button shows the remaining options", async () => {
	let browser = createBrowser({ getarchive_check_archives: true });
	let context = loadBackground(browser);
	fakeArchives(context, ["https://example.com/kept"]);
	browser.activeTab = { id: 1, active: true, url: "https://example.com/new" };
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait(50);
	assert.strictEqual(browser.tabPopups[1], "popup.html");

	// A page that archive.org has: a click opens it again
	browser.activeTab = { id: 1, active: true, url: "https://example.com/kept" };
	browser.tabs.onUpdated.fire(1, { url: "https://example.com/kept" }, browser.activeTab);
	await wait(50);
	assert.strictEqual(browser.tabPopups[1], "");

	// With archive.today as default archive service the toolbar button opens that one, so no popup
	await browser.storage.local.set({ getarchive_default_archive_service: "archive.is" });
	await wait(50);
	browser.activeTab = { id: 2, active: true, url: "https://example.com/new" };
	browser.tabs.onActivated.fire({ tabId: 2 });
	await wait(50);
	assert.strictEqual(browser.tabPopups[2], "");
	assert.strictEqual(browser.tabBadges[2], "✕", "the badge is still there");
});

test("archive check: the buttons of the popup work on the tab in front", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	let page = Object.assign(tab("https://example.com/new", 5), { index: 2 });
	browser.tabs.get = async (tabId) => tabId == 5 ? page : null;
	let popup = { id: EXTENSION_ID, url: "moz-extension://test/popup.html" };
	await ask(browser, { type: "popup", action: "save", service: "archive.org", tabId: 5 }, popup);
	await ask(browser, { type: "popup", action: "get", service: "archive.is", tabId: 5 }, popup);
	await ask(browser, { type: "popup", action: "save", service: "archive.is", tabId: 5 }, popup);
	await ask(browser, { type: "popup", action: "search", tabId: 5 }, popup);
	await ask(browser, { type: "popup", action: "save", service: "nonsense", tabId: 5 }, popup);
	await ask(browser, { type: "popup", action: "save", service: "archive.org", tabId: 99 }, popup);
	await ask(browser, { type: "copyPageUrl" }, popup);
	assert.deepStrictEqual(browser.created.map((created) => created.url), [
		"https://web.archive.org/save/https://example.com/new",
		"https://archive.is/https://example.com/new",
		"https://archive.is/?run=1&url=https%3A%2F%2Fexample.com%2Fnew"
	]);
	assert.deepStrictEqual(browser.updated.map(([tabId, url]) => [tabId, url.replace(/[?].*/, "")]), [[5, "https://www.google.com/search"]], "the search");
	assert.deepStrictEqual(browser.clipboard, [], "other messages only come from a tab");
});

test("popup of the manifest: \"click\" does what a click on the toolbar button does, \"info\" says what that is", async () => {
	let browser = createBrowser({ getarchive_toolbar_action: "save", getarchive_check_archives: false });
	loadBackground(browser);
	let page = Object.assign(tab("https://example.com/new", 5), { index: 2 });
	browser.tabs.get = async (tabId) => tabId == 5 ? page : null;
	let popup = { id: EXTENSION_ID, url: "moz-extension://test/popup.html" };
	let info = await ask(browser, { type: "popup", action: "info", tabId: 5 }, popup);
	assert.strictEqual(info.toolbarAction, "save");
	await ask(browser, { type: "popup", action: "click", tabId: 5 }, popup);
	await wait(50);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/save/https://example.com/new"]);
});

test("archive check: a click before the answer opens the popup, or else offers to save", async () => {
	let browser = createBrowser({ getarchive_check_archives: true });
	let context = loadBackground(browser);
	fakeArchives(context, []);
	let opened = 0;
	browser.action.openPopup = async () => { opened++; };
	browser.action.onClicked.fire(tab("https://example.com/new", 7));
	await wait(50);
	assert.strictEqual(opened, 1);
	assert.strictEqual(browser.tabPopups[7], "popup.html");
	assert.deepStrictEqual(browser.shown, [], "no notification");

	browser.action.openPopup = async () => { throw new Error("openPopup requires a user gesture"); };
	browser.action.onClicked.fire(tab("https://example.com/other", 8));
	await wait(50);
	assert.strictEqual(browser.shown[0].message, "notify_not_archived:archive.org\n\nhttps://example.com/other");
});

test("archive check: on by default, and a click opens the popup at once, also when the browser removed it", async () => {
	let browser = createBrowser();
	let context = loadBackground(browser);
	let asked = fakeArchives(context, []);
	browser.activeTab = { id: 1, active: true, url: "https://example.com/new" };
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait(50);
	assert.strictEqual(asked.length, 1, "on by default");
	assert.strictEqual(browser.tabBadges[1], "✕");

	// Firefox removed the popup of the tab (a page loaded), so the click comes to onClicked
	delete browser.tabPopups[1];
	let opened = 0;
	browser.action.openPopup = () => { opened++; return Promise.resolve(); };
	browser.action.onClicked.fire(browser.activeTab);
	assert.strictEqual(opened, 1, "opened in the click handler itself, before anything is awaited");
	assert.strictEqual(browser.tabPopups[1], "popup.html");
	await wait(50);
	assert.deepStrictEqual(browser.created, [], "archive.org didn't open");
	assert.deepStrictEqual(browser.shown, [], "no notification");

	// When the browser refuses, the click does what it does without the popup: the notification that offers to save
	browser.action.openPopup = () => Promise.reject(new Error("not now"));
	browser.action.onClicked.fire(browser.activeTab);
	await wait(50);
	assert.strictEqual(browser.shown.length, 1);
	assert.strictEqual(browser.shown[0].message, "notify_not_archived:archive.org\n\nhttps://example.com/new");
});

test("Copy archive link: a submenu in both menus, nothing opens, the snapshot of the check when it is known", async () => {
	let browser = createBrowser({ getarchive_archivetoday_domain: "archive.ph" });
	let context = loadBackground(browser);
	let asked = fakeArchives(context, ["https://example.com/page", "https://example.com/link"], ["https://example.com/page", "https://example.com/a"]);
	browser.activeTab = { id: 1, active: true, url: "https://example.com/page" };
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait(50);
	assert.strictEqual(asked.length, 1, "the check of the page in front: only archive.org");
	let ids = browser.menus.map((menu) => menu.id);
	assert.ok(ids.includes("copylink") && ids.includes("actioncopy"));
	assert.deepStrictEqual(browser.menus.filter((menu) => menu.parentId == "actioncopy").map((menu) => menu.title), ["archive.org", "archive.today"]);
	assert.ok(browser.menus.filter((menu) => menu.contexts.includes("action") && menu.parentId == null).length <= 6, "at most 6 items at the top of the menu of the toolbar button");

	// The toolbar button: the snapshot that the check found
	browser.contextMenus.onClicked.fire({ menuItemId: "actioncopy:archive.org" }, tab("https://example.com/page", 1));
	await wait(50);
	assert.deepStrictEqual(browser.clipboard, ["https://web.archive.org/web/20190102030405/https://example.com/page"]);
	assert.strictEqual(asked.length, 1, "known: not asked again");
	// archive.today: its newest snapshot (TimeMap), as the long link on the domain of the options, not its listing page
	browser.contextMenus.onClicked.fire({ menuItemId: "actioncopy:archive.is" }, tab("https://example.com/page", 1));
	await wait(50);
	assert.strictEqual(browser.clipboard[1], "https://archive.ph/20200304050607/https://example.com/page");
	assert.strictEqual(asked[1], "https://archive.today/timemap/https://example.com/page", "always asked on archive.today");
	// A link: archive.org is asked when copying, for the snapshot itself
	browser.contextMenus.onClicked.fire({ menuItemId: "copylink:archive.org", linkUrl: "https://example.com/link", pageUrl: "https://example.com/page" }, tab("https://example.com/page", 1));
	await wait(50);
	assert.strictEqual(browser.clipboard[2], "https://web.archive.org/web/20190102030405/https://example.com/link");
	// Several links in a selection: one per line; a link without a snapshot is left out, and the notification says so
	browser.contentScript = (tabId, request) => request.type == "getSelectionLinks" ? ["https://example.com/a", "https://example.com/b"] : null;
	browser.contextMenus.onClicked.fire({ menuItemId: "copylink:archive.is", selectionText: "two links", pageUrl: "https://example.com/page" }, tab("https://example.com/page", 1));
	await wait(50);
	assert.strictEqual(browser.clipboard[3], "https://archive.ph/20200304050607/https://example.com/a");
	assert.match(browser.shown[browser.shown.length - 1].message, /notify_links_skipped:1$/);

	assert.deepStrictEqual(browser.created, [], "nothing opened");
	assert.deepStrictEqual(browser.updated, []);
	// Every copy: at once the notification that the archive is asked, then the result (which replaces it)
	assert.strictEqual(browser.shown[0].message, "notify_copy_waiting:archive.org");
	assert.strictEqual(browser.shown[1].title, "notify_copied_title:web.archive.org");
	assert.ok(browser.cleared.includes(browser.shown[0].id), "the waiting notification was replaced");
});

test("Copy archive link: never a listing or redirect link; no snapshot offers to save, no answer copies nothing", async () => {
	let browser = createBrowser({ getarchive_check_archives: false });
	let context = loadBackground(browser);
	fakeArchives(context, [], []);
	// archive.today has no snapshot: the offer to save, nothing copied
	browser.contextMenus.onClicked.fire({ menuItemId: "copylink:archive.is", pageUrl: "https://example.com/new" }, tab("https://example.com/new", 1));
	await wait(50);
	assert.deepStrictEqual(browser.clipboard, []);
	assert.strictEqual(browser.shown[0].message, "notify_copy_waiting:archive.today", "at once");
	assert.strictEqual(browser.shown[1].message, "notify_not_archived:archive.today\n\nhttps://example.com/new");
	assert.strictEqual(browser.tabBadges[1], "!", "the busy badge … ends");
	// archive.today asks for a captcha (with status 200): nothing copied, the notification says so, and its click opens the archive
	context.fetch = async () => ({ ok: true, status: 200, text: async () => "<html>Please complete the security check</html>" });
	browser.contextMenus.onClicked.fire({ menuItemId: "copylink:archive.is", pageUrl: "https://example.com/new" }, tab("https://example.com/new", 1));
	await wait(50);
	assert.deepStrictEqual(browser.clipboard, []);
	let captcha = browser.shown[browser.shown.length - 1];
	assert.strictEqual(captcha.message, "notify_snapshot_captcha:archive.today\n\nhttps://example.com/new");
	assert.deepStrictEqual(browser.created, []);
	browser.notifications.onClicked.fire(captcha.id);
	await wait(50);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://archive.is/https://example.com/new"]);
	// No answer at all: the notification that the archive didn't answer
	context.fetch = async () => ({ ok: false, status: 500, text: async () => "" });
	browser.contextMenus.onClicked.fire({ menuItemId: "copylink:archive.is", pageUrl: "https://example.com/new" }, tab("https://example.com/new", 1));
	await wait(50);
	assert.strictEqual(browser.shown[browser.shown.length - 1].message, "notify_snapshot_failed:archive.today");
});

test("Copy archive link: on an archive page not that same archive, and the options turn it off", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	browser.contextMenus.onShown.fire({ contexts: ["page"], pageUrl: "https://web.archive.org/web/20190102030405/https://example.com/" }, tab("https://web.archive.org/web/20190102030405/https://example.com/"));
	await wait();
	let visible = (id) => browser.menus.find((menu) => menu.id == id).visible !== false;
	assert.ok(!visible("copylink:archive.org") && visible("copylink:archive.is"));
	assert.ok(!visible("actioncopy:archive.org") && visible("actioncopy:archive.is"));

	await browser.storage.local.set({ getarchive_show_contextmenu_item_copylink: false, getarchive_show_actionmenu_item_copylink: false });
	await wait(50);
	assert.ok(!browser.menus.some((menu) => /^(copylink|actioncopy)/.test(menu.id)));
});

test("the menu of the toolbar button never has more than 6 items at the top", async () => {
	let browser = createBrowser({ getarchive_show_webcitation: true, getarchive_show_actionmenu_item_webcitation: true });
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	let top = browser.menus.filter((menu) => menu.contexts.includes("action") && menu.parentId == null).map((menu) => menu.id);
	assert.deepStrictEqual(top, ["action:archive.org", "action:archive.is", "action:webcitation.org", "actioncopy", "options", "help"], "no separator when it would be the 7th");
});

test("toolbar button: open, copy the link or save, with the default archive service", async () => {
	let browser = createBrowser({ getarchive_check_archives: false, getarchive_toolbar_action: "copy", getarchive_default_archive_service: "archive.is" });
	let context = loadBackground(browser);
	fakeArchives(context, [], ["https://example.com/page"]);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait(50);
	assert.deepStrictEqual(browser.clipboard, ["https://archive.is/20200304050607/https://example.com/page"], "the newest snapshot, on the domain of the options");
	assert.deepStrictEqual(browser.created, [], "copied, nothing opened");

	await browser.storage.local.set({ getarchive_toolbar_action: "save" });
	await wait(50);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait(50);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://archive.is/?run=1&url=https%3A%2F%2Fexample.com%2Fpage"]);

	// WebCite can't save: archive.org instead
	await browser.storage.local.set({ getarchive_show_webcitation: true, getarchive_default_archive_service: "webcitation.org" });
	await wait(50);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait(50);
	assert.strictEqual(browser.created[1].url, "https://web.archive.org/save/https://example.com/page");

	await browser.storage.local.set({ getarchive_toolbar_action: "open", getarchive_default_archive_service: "archive.org" });
	await wait(50);
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait(50);
	assert.strictEqual(browser.created[2].url, "https://web.archive.org/web/1/https://example.com/page");
});

test("toolbar button: the menu is the popup of every tab, also of a tab with a check", async () => {
	let browser = createBrowser({ getarchive_toolbar_action: "menu" });
	let context = loadBackground(browser);
	let popups = [];
	browser.action.setPopup = async (details) => { if(details.tabId == null) popups.push(details.popup); else browser.tabPopups[details.tabId] = details.popup; };
	fakeArchives(context, ["https://example.com/kept"]);
	browser.activeTab = { id: 1, active: true, url: "https://example.com/kept" };
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait(50);
	assert.strictEqual(popups[popups.length - 1], "popup.html", "for all tabs");
	assert.strictEqual(browser.tabPopups[1], "popup.html", "a page that archive.org has: the menu too");

	// Back to opening: the popup of all tabs and of the tab go away
	await browser.storage.local.set({ getarchive_toolbar_action: "open" });
	await wait(50);
	assert.strictEqual(popups[popups.length - 1], "");
	assert.strictEqual(browser.tabPopups[1], "");

	// A click that comes to onClicked anyway (the popup was missing) opens it
	await browser.storage.local.set({ getarchive_toolbar_action: "menu" });
	await wait(50);
	let opened = 0;
	browser.action.openPopup = () => { opened++; return Promise.resolve(); };
	browser.action.onClicked.fire(browser.activeTab);
	assert.strictEqual(opened, 1, "at once");
	await wait(50);
	assert.deepStrictEqual(browser.created, []);
});

test("the popup: what to show, and copying a link", async () => {
	let browser = createBrowser();
	let context = loadBackground(browser);
	fakeArchives(context, ["https://example.com/kept"], ["https://example.com/kept"]);
	let pages = { 5: tab("https://example.com/kept", 5), 6: tab("https://example.com/new", 6), 7: tab("http://localhost/", 7) };
	browser.tabs.get = async (tabId) => pages[tabId];
	browser.activeTab = { id: 6, active: true, url: "https://example.com/new" };
	browser.tabs.onActivated.fire({ tabId: 6 });
	await wait(50);
	let popup = { id: EXTENSION_ID, url: "moz-extension://test/popup.html" };
	assert.deepStrictEqual(plain(await ask(browser, { type: "popup", action: "info", tabId: 6 }, popup)), { notArchived: true, defaultService: "archive.org", toolbarAction: "open" });
	assert.deepStrictEqual(plain(await ask(browser, { type: "popup", action: "info", tabId: 7 }, popup)), { notArchived: false, defaultService: "archive.org", toolbarAction: "open" }, "never checked: everything");
	await ask(browser, { type: "popup", action: "copy", service: "archive.is", tabId: 5 }, popup);
	assert.deepStrictEqual(browser.clipboard, ["https://archive.is/20200304050607/https://example.com/kept"]);
});
