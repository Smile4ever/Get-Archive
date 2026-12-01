globalThis.browser = globalThis.browser || globalThis.chrome;

(function(root){
	"use strict";

	const GetArchive = root.GetArchive;
	const { PREFS, validPrefs } = GetArchive.defaults;
	const services = GetArchive.services;
	const { migrate, upgrade } = GetArchive.migrate;

	// Chrome has no icons in menus, no context menu on tabs, no theme_icons and no clipboard in the background (a service worker)
	const FIREFOX = typeof browser.runtime.getBrowserInfo == "function";
	const MENU_CONTEXTS = ["audio", "editable", "frame", "image", "link", "page", "selection", "tab", "video"].filter((context) => FIREFOX || context != "tab");
	const PENDING_KEY = "pendingTabs";
	const RETRIEVED_KEY = "retrievedTabs";
	// A tab opened by Get Archive copies the archive URL when it finishes loading, unless that takes longer than this
	const PENDING_TIMEOUT = 2 * 60 * 1000;
	const NOTIFY_TIMEOUT = 5000;
	const NOTIFY_RETRIEVAL_TIMEOUT = 8000;
	const ICON_DARK = "icons/dark/getarchive-64.png";
	const ICON_LIGHT = "icons/light/getarchive-64.png";

	const darkScheme = typeof root.matchMedia == "function" ? root.matchMedia("(prefers-color-scheme: dark)") : null;

	let prefs = validPrefs({});
	let statePromise = null;
	let menuQueue = Promise.resolve();
	let sessionQueue = Promise.resolve();
	const notificationTimers = {};

	function message(id, substitutions){
		return browser.i18n.getMessage(id, substitutions);
	}

	function run(promise){
		Promise.resolve(promise).catch((error) => console.error("Get Archive:", error));
	}

	function callAction(method, details){
		// The toolbar button API is missing on some platforms
		if(browser.action && typeof browser.action[method] == "function"){
			return Promise.resolve(browser.action[method](details)).catch(() => {});
		}
		return Promise.resolve();
	}

	async function loadState(){
		let stored = await browser.storage.local.get(null);
		let changes = migrate(stored);
		if(changes.remove.length > 0){
			await browser.storage.local.remove(changes.remove);
		}
		if(Object.keys(changes.set).length > 0){
			await browser.storage.local.set(changes.set);
		}
		prefs = validPrefs(Object.assign({}, stored, changes.set));
		await updateToolbarIcon();
		return prefs;
	}

	function ensureState(){
		if(statePromise == null){
			statePromise = loadState().catch((error) => {
				statePromise = null;
				throw error;
			});
		}
		return statePromise;
	}

	function reloadState(){
		statePromise = null;
		return ensureState().then(updateMenus);
	}

	function getState(){
		return prefs;
	}

	/* Icons */

	function toolbarIcon(){
		switch(prefs.getarchive_icon_theme){
			case "dark":
			case "dark_notiflight":
				return ICON_DARK;
			case "light":
			case "light_notifdark":
				return ICON_LIGHT;
			default:
				// Firefox: theme_icons of the manifest follow the browser theme. Chrome: the service worker can't see the theme.
				return FIREFOX ? null : ICON_DARK;
		}
	}

	function notificationIcon(){
		switch(prefs.getarchive_icon_theme){
			case "dark":
			case "light_notifdark":
				return ICON_DARK;
			case "light":
			case "dark_notiflight":
				return ICON_LIGHT;
			default:
				return darkScheme && darkScheme.matches ? ICON_LIGHT : ICON_DARK;
		}
	}

	function updateToolbarIcon(){
		if(browser.action == null || typeof browser.action.setIcon != "function"){
			return Promise.resolve();
		}
		let icon = toolbarIcon();
		// Absolute: Chrome resolves a relative path from the service worker (src/background/)
		return Promise.resolve(browser.action.setIcon({ path: icon && "/" + icon })).catch((error) => console.error("Get Archive:", error));
	}

	function updateActionForTab(tabId, url){
		return callAction(services.isHttpUrl(url) ? "enable" : "disable", tabId);
	}

	/* Notifications */

	function notify(kind, text, title, timeout){
		let id = "getarchive-" + kind;
		clearTimeout(notificationTimers[id]);
		return Promise.resolve(browser.notifications.create(id, {
			type: "basic",
			iconUrl: browser.runtime.getURL(notificationIcon()),
			title: title || "Get Archive",
			message: text
		})).then(() => {
			notificationTimers[id] = setTimeout(() => {
				Promise.resolve(browser.notifications.clear(id)).catch(() => {});
			}, timeout || NOTIFY_TIMEOUT);
		}).catch(() => {});
	}

	/* Context menus */

	function getServiceMenus(){
		return [
			{ service: "archive.org", pref: "getarchive_show_contextmenu_item_archiveorg", get: message("menu_get_archiveorg"), save: message("menu_save_archiveorg") },
			{ service: "archive.is", pref: "getarchive_show_contextmenu_item_archiveis", get: message("menu_get_archiveis"), save: message("menu_save_archiveis") },
			{ service: "webcitation.org", pref: "getarchive_show_contextmenu_item_webcitation", get: message("menu_get_webcitation"), save: null }
		];
	}

	function getSearchMenu(){
		switch(prefs.getarchive_search_engine){
			case "google":
				return { title: message("menu_search", ["Google"]), icon: "icons/search/google32.png" };
			case "duckduckgo":
				return { title: message("menu_search", ["DuckDuckGo"]), icon: "icons/search/duckduckgo32.png" };
			case "bing":
				return { title: message("menu_search", ["Bing"]), icon: "icons/search/bing32.png" };
			default:
				return { title: message("menu_search_default_engine"), icon: "icons/search/auto.svg" };
		}
	}

	function createMenu(properties, icon){
		if(icon && FIREFOX){
			properties.icons = { "16": icon };
		}
		return new Promise((resolve) => {
			try {
				browser.contextMenus.create(properties, () => {
					// Reading lastError marks it as handled
					resolve(browser.runtime.lastError == null);
				});
			} catch(error){
				console.error("Get Archive:", error);
				resolve(false);
			}
		});
	}

	async function createMenus(){
		await ensureState();
		await browser.contextMenus.removeAll();

		let menus = getServiceMenus();
		for(let menu of menus){
			if(prefs[menu.pref]){
				await createMenu({ id: "get:" + menu.service, title: menu.get, contexts: MENU_CONTEXTS }, services.SERVICES[menu.service].icon);
			}
		}

		await createMenu({ id: "separator", type: "separator", contexts: MENU_CONTEXTS });
		let search = getSearchMenu();
		await createMenu({ id: "search", title: search.title, contexts: MENU_CONTEXTS }, search.icon);

		for(let menu of menus){
			if(menu.save != null){
				await createMenu({ id: "save:" + menu.service, title: menu.save, contexts: MENU_CONTEXTS }, services.SERVICES[menu.service].icon);
			}
		}

		for(let menu of menus){
			await createMenu({ id: "action:" + menu.service, title: menu.get, contexts: ["action"] }, services.SERVICES[menu.service].icon);
		}
	}

	// Menus are rebuilt one after another, so two rebuilds never create the same id twice
	function updateMenus(){
		menuQueue = menuQueue.then(createMenus, createMenus);
		return menuQueue;
	}

	/* Tabs */

	function sendToTab(tabId, request, frameId){
		if(tabId == null || tabId < 0){
			return Promise.resolve(null);
		}
		let options = typeof frameId == "number" ? { frameId: frameId } : { frameId: 0 };
		return Promise.resolve(browser.tabs.sendMessage(tabId, request, options)).catch(() => null);
	}

	async function getPageInfo(tab){
		let info = await sendToTab(tab.id, { type: "getPageInfo" });
		return info && typeof info == "object" ? info : {};
	}

	async function getSessionMap(key){
		let result = await browser.storage.session.get(key);
		return result[key] && typeof result[key] == "object" ? result[key] : {};
	}

	// Updates run one after another, otherwise two tabs that change the same map at the same time lose a change
	function updateSessionMap(key, update){
		let next = sessionQueue.then(async () => {
			let map = await getSessionMap(key);
			update(map);
			await browser.storage.session.set({ [key]: map });
		});
		sessionQueue = next.catch(() => {});
		return next;
	}

	// "from" is the page that the tab leaves: until the tab reaches the archive, the events of that page don't count
	function markPending(tabId, from){
		return updateSessionMap(PENDING_KEY, (map) => {
			map[tabId] = { time: Date.now(), from: from || null };
		});
	}

	function clearPending(tabId){
		return updateSessionMap(PENDING_KEY, (map) => {
			delete map[tabId];
		});
	}

	// Marked before it navigates: a fast archive can finish loading before tabs.update() answers
	async function updateTracked(tabId, url, from){
		await markPending(tabId, from);
		try {
			return await browser.tabs.update(tabId, { url: url });
		} catch(error){
			await clearPending(tabId);
			throw error;
		}
	}

	async function openTab(url, tab, options){
		if(!options.newTab && tab != null && tab.id != null && tab.id >= 0){
			return options.track ? updateTracked(tab.id, url, tab.url) : browser.tabs.update(tab.id, { url: url });
		}
		let properties = { url: url, active: options.active !== false };
		if(tab != null && tab.id != null && tab.id >= 0){
			properties.windowId = tab.windowId;
			if(prefs.getarchive_related_tabs){
				properties.openerTabId = tab.id;
				properties.index = tab.index + 1 + (options.offset || 0);
			}
		}
		let opened = await browser.tabs.create(properties);
		if(options.track && opened != null){
			await markPending(opened.id, null);
			// The new tab can finish loading before it was marked
			let current = await Promise.resolve().then(() => browser.tabs.get(opened.id)).catch(() => null);
			if(current != null && current.status == "complete"){
				await onTabUpdated(opened.id, { status: "complete" }, current);
			}
		}
		return opened;
	}

	function isUsableUrl(url){
		return services.isHttpUrl(url) || /^ftp:\/\//i.test(url || "");
	}

	// What the user wants to archive, from the context menu click
	async function getTarget(info, tab){
		if(isUsableUrl(info.linkUrl)){
			return { kind: "link", url: info.linkUrl };
		}
		if(isUsableUrl(info.srcUrl)){
			return { kind: "media", url: info.srcUrl };
		}
		if(info.selectionText){
			let url = services.findUrlInText(info.selectionText);
			if(url){
				return { kind: "selection", url: url };
			}
			let links = await sendToTab(tab.id, { type: "getSelectionLinks" }, info.frameId);
			if(Array.isArray(links) && links.length > 0){
				return { kind: "links", urls: links };
			}
		}
		if(isUsableUrl(info.frameUrl)){
			return { kind: "frame", url: info.frameUrl };
		}
		return { kind: "page", url: info.pageUrl || tab.url };
	}

	// URLs to archive and whether the current tab may be replaced (for dead pages and archive pages)
	async function resolveTarget(target, tab){
		if(target.kind == "links"){
			return { urls: target.urls, replace: false };
		}

		let url = target.url;
		let replace = false;
		if(target.kind == "page"){
			let info = await getPageInfo(tab);
			if(isUsableUrl(info.talkUrl)){
				url = info.talkUrl;
			} else if(services.isArchiveUrl(url)){
				url = services.extractOriginalUrl(url) || (isUsableUrl(info.originalUrl) ? info.originalUrl : url);
				replace = true;
			} else {
				replace = info.invalid === true;
			}
		}
		return { urls: [url], replace: replace };
	}

	async function openArchive(service, target, tab, save){
		let resolved = await resolveTarget(target, tab);
		let urls = resolved.urls.filter(isUsableUrl);
		if(urls.length == 0){
			return notify("unsupported", message("notify_unsupported_page"));
		}

		let single = urls.length == 1;
		for(let i = 0; i < urls.length; i++){
			let url = save ? services.buildSaveUrl(service, urls[i]) : services.buildArchiveUrl(service, urls[i]);
			if(url == null){
				return;
			}
			await openTab(url, tab, {
				newTab: save || !resolved.replace,
				active: single,
				offset: i,
				track: single
			});
		}
	}

	async function search(info, tab){
		let result = services.buildSearchQuery(info.selectionText, isUsableUrl(info.linkUrl) ? info.linkUrl : tab.url, tab.url);
		if(!result.query){
			return;
		}

		if(prefs.getarchive_search_engine == "auto"){
			if(result.newTab){
				return browser.search.query({ text: result.query, disposition: "NEW_TAB" });
			}
			return browser.search.query({ text: result.query, tabId: tab.id });
		}
		return openTab(services.buildSearchUrl(prefs.getarchive_search_engine, result.query), tab, { newTab: result.newTab });
	}

	/* Clipboard */

	function hasClipboard(){
		return root.navigator != null && root.navigator.clipboard != null;
	}

	// Firefox: navigator.clipboard. Chrome: an offscreen document (offscreen-clipboard.js). Otherwise the page copies it.
	async function writeClipboard(text, tabId){
		if(hasClipboard()){
			try {
				await root.navigator.clipboard.writeText(text);
				return true;
			} catch(error){
				// copy from the page instead
			}
		} else if(GetArchive.offscreenClipboard != null && await GetArchive.offscreenClipboard.copy(text)){
			return true;
		}
		return (await sendToTab(tabId, { type: "copy", text: text })) === true;
	}

	async function readClipboard(){
		if(hasClipboard()){
			let text = await root.navigator.clipboard.readText().catch(() => null);
			return typeof text == "string" ? text : null;
		}
		return GetArchive.offscreenClipboard != null ? GetArchive.offscreenClipboard.paste() : null;
	}

	async function getUrlToCopy(tab){
		let url = tab.url;
		if(services.isArchiveTodayUrl(url) && prefs.getarchive_prefer_long_link){
			let longLink = services.toLongArchiveTodayUrl(url);
			if(longLink == null){
				let shareLink = await sendToTab(tab.id, { type: "getLongLink" });
				longLink = typeof shareLink == "string" ? services.toLongArchiveTodayUrl(shareLink) : null;
			}
			if(longLink != null){
				url = longLink;
				// The long link was never visited, so add it to make it findable in the address bar
				await Promise.resolve(browser.history.addUrl({ url: longLink })).catch(() => {});
			}
		}
		return url;
	}

	async function copyTabUrl(tab){
		if(!isUsableUrl(tab.url)){
			return false;
		}
		let url = await getUrlToCopy(tab);
		if(!(await writeClipboard(url, tab.id))){
			notify("copy", message("notify_copy_failed"));
			return false;
		}
		let date = services.formatDate(services.getDateFromUrl(url), browser.i18n.getUILanguage());
		// While a page loads, its title is its URL
		let title = String(tab.title || "").trim();
		let lines = [title != "" && title != tab.url && title != url ? title : null, services.decodeUrlForDisplay(url), date];
		notify("copy", lines.filter(Boolean).join("\n"), message("notify_copied_title", [services.hostOf(url)]));
		return true;
	}

	/* Listeners */

	async function onMenuClicked(info, tab){
		if(tab == null){
			return;
		}
		await ensureState();
		let id = String(info.menuItemId);
		let separator = id.indexOf(":");
		let kind = separator > -1 ? id.substring(0, separator) : id;
		let service = id.substring(separator + 1);

		switch(kind){
			case "get":
				return openArchive(service, await getTarget(info, tab), tab, false);
			case "save":
				return openArchive(service, await getTarget(info, tab), tab, true);
			case "action":
				return openArchive(service, { kind: "page", url: tab.url }, tab, false);
			case "search":
				return search(info, tab);
		}
	}

	async function onActionClicked(tab){
		await ensureState();
		return openArchive(prefs.getarchive_default_archive_service, { kind: "page", url: tab.url }, tab, false);
	}

	async function onMessage(request, tab){
		await ensureState();
		switch(request.type){
			case "openArchive":
				if(services.SERVICES[request.service] == null){
					return null;
				}
				return openArchive(request.service, isUsableUrl(request.url) ? { kind: "selection", url: request.url } : { kind: "page", url: tab.url }, tab, false).then(() => null);
			case "search":
				return search({}, tab).then(() => null);
			case "closeTab":
				return browser.tabs.remove(tab.id).then(() => null);
			case "copyPageUrl": {
				let copied = await copyTabUrl(tab);
				if(copied && request.close){
					await browser.tabs.remove(tab.id);
				}
				return copied;
			}
			case "readClipboard":
				return readClipboard();
		}
		return null;
	}

	const loadingTabs = new Set();

	async function onTabUpdated(tabId, changeInfo, tab){
		if(changeInfo.url != null || changeInfo.status == "loading"){
			updateActionForTab(tabId, tab.url);
		}
		if(changeInfo.url != null && !services.isArchiveUrl(changeInfo.url)){
			let retrieved = (await getSessionMap(RETRIEVED_KEY))[tabId];
			if(retrieved != null && retrieved != changeInfo.url){
				await updateSessionMap(RETRIEVED_KEY, (map) => delete map[tabId]);
			}
		}
		if(changeInfo.status != "complete" && changeInfo.url == null){
			return;
		}

		let pending = (await getSessionMap(PENDING_KEY))[tabId];
		if(pending == null){
			return;
		}
		if(typeof pending != "object" || Date.now() - pending.time > PENDING_TIMEOUT){
			return clearPending(tabId);
		}
		if(!services.isArchiveUrl(tab.url)){
			// The page that the tab leaves, or about:blank before the archive
			if((pending.from != null && tab.url == pending.from) || !services.isHttpUrl(tab.url)){
				return;
			}
			return clearPending(tabId);
		}
		if(pending.from != null){
			await updateSessionMap(PENDING_KEY, (map) => {
				if(map[tabId] != null) map[tabId].from = null;
			});
		}
		if(changeInfo.status != "complete"){
			return;
		}

		// openTab() catches up with a new tab that loaded before it was marked, so this can run twice for the same page
		let key = tabId + " " + tab.url;
		if(loadingTabs.has(key)){
			return;
		}
		loadingTabs.add(key);
		try {
			await onArchiveLoaded(tab);
		} finally {
			loadingTabs.delete(key);
		}
	}

	async function onArchiveLoaded(tab){
		let tabId = tab.id;
		await ensureState();
		if(services.isArchiveTodayListingUrl(tab.url)){
			if(!prefs.getarchive_automatic_forward){
				return; // the user picks a snapshot, which is copied when it loads
			}
			let listing = await sendToTab(tabId, { type: "getArchiveTodayListing" });
			if(listing != null && listing.state == "found" && isUsableUrl(listing.firstSnapshot)){
				await browser.tabs.update(tabId, { url: listing.firstSnapshot });
			} else if(listing != null && listing.state == "none"){
				await clearPending(tabId);
				notify("not-found", message("notify_not_found"));
			}
			return;
		}

		// Save progress pages, "not archived" pages and redirect notices are not copied: wait for the snapshot
		if(!services.isSnapshotUrl(tab.url) || (await getPageInfo(tab)).invalid === true){
			return;
		}
		await clearPending(tabId);
		return copyTabUrl(tab);
	}

	async function retrieve(details, reason){
		if(details.tabId == null || details.tabId < 0 || (details.method && details.method != "GET") || !services.isGoodToArchive(details.url)){
			return;
		}
		await ensureState();

		// Going back to a page that was retrieved before shows that page instead of the archive again
		let retrieved = await getSessionMap(RETRIEVED_KEY);
		if(retrieved[details.tabId] == details.url){
			return;
		}
		await updateSessionMap(RETRIEVED_KEY, (map) => {
			map[details.tabId] = details.url;
		});

		let text = "\n\n" + services.decodeUrlForDisplay(details.url);
		if(!prefs.getarchive_automatic_retrieval){
			return notify("retrieval", message("notify_load_failed_manual", [reason]) + text, null, NOTIFY_RETRIEVAL_TIMEOUT);
		}
		notify("retrieval", message("notify_load_failed_auto", [reason]) + text, null, NOTIFY_RETRIEVAL_TIMEOUT);
		let archiveUrl = services.buildArchiveUrl(prefs.getarchive_default_archive_service, details.url);
		await updateTracked(details.tabId, archiveUrl, details.url);
	}

	async function onInstalled(details){
		if(details && details.reason == "update"){
			let stored = await browser.storage.local.get(null);
			let set = upgrade(stored, details.previousVersion);
			if(Object.keys(set).length > 0){
				await browser.storage.local.set(set);
			}
			statePromise = null;
		}
		await ensureState();
		await updateMenus();
	}

	browser.runtime.onInstalled.addListener((details) => run(onInstalled(details)));
	browser.runtime.onStartup.addListener(() => run(ensureState().then(updateMenus)));

	browser.storage.onChanged.addListener((changes, area) => {
		if(area == "local" && Object.keys(changes).some((key) => key in PREFS)){
			run(reloadState());
		}
	});

	browser.contextMenus.onClicked.addListener((info, tab) => run(onMenuClicked(info, tab)));

	if(browser.action && browser.action.onClicked){
		browser.action.onClicked.addListener((tab) => run(onActionClicked(tab)));
	}

	// Answers with sendResponse: Chrome ignores a returned Promise
	browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
		if(request == null || typeof request.type != "string" || sender.tab == null || sender.id != browser.runtime.id){
			return undefined;
		}
		onMessage(request, sender.tab).then(sendResponse, (error) => {
			console.error("Get Archive:", error);
			sendResponse(null);
		});
		return true;
	});

	let onUpdated = (tabId, changeInfo, tab) => run(onTabUpdated(tabId, changeInfo, tab));
	if(FIREFOX){
		browser.tabs.onUpdated.addListener(onUpdated, { properties: ["status", "url"] });
	} else {
		browser.tabs.onUpdated.addListener(onUpdated); // Chrome has no filter
	}

	browser.tabs.onRemoved.addListener((tabId) => {
		run(updateSessionMap(PENDING_KEY, (map) => delete map[tabId]).then(() => updateSessionMap(RETRIEVED_KEY, (map) => delete map[tabId])));
	});

	const REQUEST_FILTER = { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] };

	browser.webRequest.onCompleted.addListener((details) => {
		if(services.isFailedResponse(details.statusCode, details.responseHeaders)){
			run(retrieve(details, String(details.statusCode)));
		}
	}, REQUEST_FILTER, ["responseHeaders"]);

	browser.webRequest.onErrorOccurred.addListener((details) => {
		if(services.NETWORK_FAIL_ERRORS.includes(details.error)){
			run(retrieve(details, details.error));
		}
	}, REQUEST_FILTER);

	GetArchive.background = { ensureState, reloadState, getState, updateMenus, openArchive, copyTabUrl, retrieve, onTabUpdated };
})(globalThis);
