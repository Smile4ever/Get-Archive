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
	const COPY_CONTEXTS = ["frame", "image", "page", "selection"];
	// Copy archive link: the archives whose link works without opening it first (WebCite no longer archives)
	const COPYLINK_SERVICES = ["archive.org", "archive.is"];
	// Copy archive link asks the archive for each link: at most this many links of a selection
	const COPY_MAX = 10;
	// The user waits for Copy archive link: longer than for the archive check in the background
	const COPY_TIMEOUT = 15000;
	// The menu of the toolbar button can have at most this many items at the top, in Firefox and in Chrome
	const ACTION_MENU_LIMIT = 6;
	// The pages where services.isArchiveUrl() is true ("*.archive.org" also matches archive.org itself)
	const ARCHIVE_PATTERNS = ["*://*.archive.org/*", "*://*.webcitation.org/*", "*://archive.wikiwix.com/*"]
		.concat(services.ARCHIVE_TODAY_HOSTS.map((host) => "*://*." + host + "/*"));
	const PENDING_KEY = "pendingTabs";
	const RETRIEVED_KEY = "retrievedTabs";
	// A tab opened by Get Archive copies the archive URL when it finishes loading, unless that takes longer than this
	const PENDING_TIMEOUT = 2 * 60 * 1000;
	const NOTIFY_TIMEOUT = 5000;
	const NOTIFY_RETRIEVAL_TIMEOUT = 8000;
	const BADGE_TIMEOUT = 3000;
	// The user guide (README) on GitHub, for Help in the menu of the toolbar button
	const HELP_URL = "https://github.com/Smile4ever/Get-Archive#readme";
	const ICON_DARK = "icons/dark/getarchive-64.png";
	const ICON_LIGHT = "icons/light/getarchive-64.png";

	const darkScheme = typeof root.matchMedia == "function" ? root.matchMedia("(prefers-color-scheme: dark)") : null;

	let prefs = validPrefs({});
	let statePromise = null;
	let menuQueue = Promise.resolve();
	// The archive service of the page that the menus were last adjusted to; undefined: not adjusted yet (a restarted service worker)
	let menuArchive;
	let sessionQueue = Promise.resolve();
	const notificationTimers = {};
	// The id of the last notification of each kind
	const notificationIds = {};
	let notificationCount = 0;
	let badgeTimer = null;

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
		services.setArchiveTodayHost(prefs.getarchive_archivetoday_domain);
		services.setWaybackMode(prefs.getarchive_wayback_snapshot);
		// The menu of getarchive_toolbar_action "menu" is the popup of the toolbar button for every tab
		callAction("setPopup", { popup: prefs.getarchive_toolbar_action == "menu" ? POPUP : "" });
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

	// The rebuilt menus get the check of the current page again
	function reloadState(){
		statePromise = null;
		return ensureState().then(updateMenus).then(updateTabPopups).then(checkFrontPage);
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

	// Which preference turns each group of notifications on or off
	const NOTIFY_PREFS = { copied: "getarchive_notify_copy", retrieval: "getarchive_notify_retrieval", error: "getarchive_notify_errors" };

	// Each notification gets its own id: a notification that only updates an existing one (same id) pops up nowhere on Windows.
	// The previous notification of the same kind is removed. group: a key of NOTIFY_PREFS.
	// Resolves to the id of the notification, or null when it wasn't shown
	function notify(kind, group, text, title, timeout){
		if(!prefs[NOTIFY_PREFS[group]]){
			return Promise.resolve(null);
		}
		let previous = notificationIds[kind];
		if(previous != null){
			clearTimeout(notificationTimers[previous]);
			delete notificationTimers[previous];
			Promise.resolve(browser.notifications.clear(previous)).catch(() => {});
		}
		let id = "getarchive-" + kind + "-" + (++notificationCount);
		notificationIds[kind] = id;
		return Promise.resolve(browser.notifications.create(id, {
			type: "basic",
			iconUrl: browser.runtime.getURL(notificationIcon()),
			title: title || "Get Archive",
			message: text
		})).then(() => {
			notificationTimers[id] = setTimeout(() => {
				delete notificationTimers[id];
				Promise.resolve(browser.notifications.clear(id)).catch(() => {});
			}, timeout || NOTIFY_TIMEOUT);
			return id;
		}).catch(() => null);
	}

	// Feedback on the toolbar button, also when the system doesn't show notifications (Do not disturb) and the tab was closed
	// tabId: the tab of the copied page. A tab with the badge of an archive check (showIndicator()) shows the flash too,
	// and gets its own badge back afterwards.
	function flashBadge(text, color, tabId){
		clearTimeout(badgeTimer);
		callAction("setBadgeBackgroundColor", { color: color });
		callAction("setBadgeText", { text: text });
		let ownBadge = tabId != null && (tabIndicators.has(tabId) || busyTabs.has(tabId));
		busyTabs.delete(tabId);
		if(ownBadge){
			callAction("setBadgeBackgroundColor", { tabId: tabId, color: color });
			callAction("setBadgeText", { tabId: tabId, text: text });
		}
		badgeTimer = setTimeout(() => {
			callAction("setBadgeText", { text: "" });
			if(ownBadge){
				let current = tabIndicators.get(tabId);
				if(current != null){
					callAction("setBadgeBackgroundColor", { tabId: tabId, color: current.color });
				}
				callAction("setBadgeText", { tabId: tabId, text: current != null ? current.text : "" });
			}
		}, BADGE_TIMEOUT);
	}

	// The tabs that show … while Get Archive waits for an archive (Copy archive link); flashBadge() ends it
	const busyTabs = new Set();

	function showBusy(tabId){
		if(tabId == null || tabId < 0){
			return;
		}
		busyTabs.add(tabId);
		callAction("setBadgeBackgroundColor", { tabId: tabId, color: "#5b5b66" });
		callAction("setBadgeText", { tabId: tabId, text: "…" });
	}

	/* Context menus */

	// WebCite no longer archives new pages: its menu items only exist when getarchive_show_webcitation is on
	function getServiceMenus(){
		return [
			{ service: "archive.org", pref: "getarchive_show_contextmenu_item_archiveorg", actionPref: "getarchive_show_actionmenu_item_archiveorg", get: message("menu_get_archiveorg"), save: message("menu_save_archiveorg") },
			{ service: "archive.is", pref: "getarchive_show_contextmenu_item_archiveis", actionPref: "getarchive_show_actionmenu_item_archiveis", get: message("menu_get_archiveis"), save: message("menu_save_archiveis") },
			{ service: "webcitation.org", pref: "getarchive_show_contextmenu_item_webcitation", actionPref: "getarchive_show_actionmenu_item_webcitation", get: message("menu_get_webcitation"), save: null }
		].filter((menu) => menu.service != "webcitation.org" || prefs.getarchive_show_webcitation);
	}

	// The menu item of a search engine: a built-in one or one that the user added
	function getSearchMenu(engine){
		switch(engine){
			case "google":
				return { title: message("menu_search", ["Google"]), icon: "icons/search/google32.png" };
			case "duckduckgo":
				return { title: message("menu_search", ["DuckDuckGo"]), icon: "icons/search/duckduckgo32.png" };
			case "bing":
				return { title: message("menu_search", ["Bing"]), icon: "icons/search/bing32.png" };
			case "auto":
				return { title: message("menu_search_default_engine"), icon: "icons/search/auto.svg" };
			case "wiki":
				return { title: message("menu_search", [prefs.getarchive_wiki]), icon: "icons/search/custom.svg" };
		}
		// Brave Search, Startpage, Ecosia, Qwant: no logo of their own in Get Archive
		if(services.SEARCH_ENGINE_NAMES[engine] != null){
			return { title: message("menu_search", [services.SEARCH_ENGINE_NAMES[engine]]), icon: "icons/search/custom.svg" };
		}
		let custom = prefs.getarchive_custom_search_engines.find((other) => other.id == engine);
		return custom != null ? { title: message("menu_search", [custom.name]), icon: "icons/search/custom.svg" } : null;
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

	// Which menu items are visible on a page of this archive service (null: not an archive page).
	// Getting or saving a page with the archive that already shows it makes no sense.
	function getMenuVisibility(archive){
		let visible = {};
		let menus = getServiceMenus();
		for(let menu of menus){
			let other = menu.service != archive;
			if(prefs[menu.pref]){
				visible["get:" + menu.service] = other;
			}
			if(menu.save != null){
				visible["save:" + menu.service] = other;
			}
			if(prefs[menu.actionPref]){
				visible["action:" + menu.service] = other;
			}
		}
		for(let service of COPYLINK_SERVICES){
			if(prefs.getarchive_show_contextmenu_item_copylink){
				visible["copylink:" + service] = service != archive;
			}
			if(prefs.getarchive_show_actionmenu_item_copylink){
				visible["actioncopy:" + service] = service != archive;
			}
		}
		// No separator above or below nothing
		visible["separator"] = menus.some((menu) => visible["get:" + menu.service]);
		visible["action-separator"] = menus.some((menu) => visible["action:" + menu.service]);
		return visible;
	}

	async function createMenus(){
		await ensureState();
		await browser.contextMenus.removeAll();
		checkedTitles = false;

		let visibility = getMenuVisibility(menuArchive || null);
		let add = (properties, icon) => {
			if(visibility[properties.id] === false){
				properties.visible = false;
			}
			return createMenu(properties, icon);
		};

		let menus = getServiceMenus();
		for(let menu of menus){
			if(prefs[menu.pref]){
				await add({ id: "get:" + menu.service, title: menu.get, contexts: MENU_CONTEXTS }, services.SERVICES[menu.service].icon);
			}
		}

		await add({ id: "separator", type: "separator", contexts: MENU_CONTEXTS });
		// One item per search engine that the user chose, so the search engine is picked when searching
		for(let engine of prefs.getarchive_search_engines_menu){
			let search = getSearchMenu(engine);
			if(search != null){
				await add({ id: "search:" + engine, title: search.title, contexts: MENU_CONTEXTS }, search.icon);
			}
		}

		for(let menu of menus){
			if(menu.save != null){
				await add({ id: "save:" + menu.service, title: menu.save, contexts: MENU_CONTEXTS }, services.SERVICES[menu.service].icon);
			}
		}

		// The link of the archive on the clipboard, without opening it (archive.org can be slow)
		if(prefs.getarchive_show_contextmenu_item_copylink){
			await add({ id: "copylink", title: message("menu_copylink"), contexts: MENU_CONTEXTS });
			for(let service of COPYLINK_SERVICES){
				await add({ id: "copylink:" + service, parentId: "copylink", title: services.SERVICES[service].name, contexts: MENU_CONTEXTS }, services.SERVICES[service].icon);
			}
		}

		// Like the key c: only on the pages of an archive
		if(prefs.getarchive_show_contextmenu_item_copy){
			await add({ id: "separator-copy", type: "separator", contexts: COPY_CONTEXTS, documentUrlPatterns: ARCHIVE_PATTERNS });
			await add({ id: "copy-close", title: message("menu_copy_close"), contexts: COPY_CONTEXTS, documentUrlPatterns: ARCHIVE_PATTERNS });
		}

		// Like the keys Insert and Pause. Pause only differs from Insert on the chosen wiki.
		if(prefs.getarchive_show_contextmenu_item_paste){
			await add({ id: "separator-paste", type: "separator", contexts: ["editable"] });
			await add({ id: "paste", title: message("menu_paste"), contexts: ["editable"] });
			await add({ id: "paste-reference", title: message("menu_paste_reference"), contexts: ["editable"], documentUrlPatterns: ["*://" + prefs.getarchive_wiki + "/*"] });
		}

		let actionMenus = menus.filter((menu) => prefs[menu.actionPref]);
		for(let menu of actionMenus){
			await add({ id: "action:" + menu.service, title: menu.get, contexts: ["action"] }, services.SERVICES[menu.service].icon);
		}

		// Chrome already has Options in the menu of the toolbar button, Firefox only Manage Extension
		let copylink = prefs.getarchive_show_actionmenu_item_copylink;
		if(copylink){
			await add({ id: "actioncopy", title: message("menu_copylink"), contexts: ["action"] });
			for(let service of COPYLINK_SERVICES){
				await add({ id: "actioncopy:" + service, parentId: "actioncopy", title: services.SERVICES[service].name, contexts: ["action"] }, services.SERVICES[service].icon);
			}
		}

		let options = FIREFOX && prefs.getarchive_show_actionmenu_item_options;
		let help = prefs.getarchive_show_actionmenu_item_help;
		// The menu of the toolbar button has at most 6 items at the top (Firefox and Chrome): then no separator
		let topLevel = actionMenus.length + (copylink ? 1 : 0) + (options ? 1 : 0) + (help ? 1 : 0);
		if((options || help) && actionMenus.length + (copylink ? 1 : 0) > 0 && topLevel < ACTION_MENU_LIMIT){
			await add({ id: "action-separator", type: "separator", contexts: ["action"] });
		}
		if(options){
			await add({ id: "options", title: message("menu_options"), contexts: ["action"] });
		}
		if(help){
			await add({ id: "help", title: message("menu_help"), contexts: ["action"] });
		}
	}

	// Menus are rebuilt one after another, so two rebuilds never create the same id twice
	function updateMenus(){
		menuQueue = menuQueue.then(createMenus, createMenus);
		return menuQueue;
	}

	async function applyMenuVisibility(){
		await ensureState();
		let visibility = getMenuVisibility(menuArchive);
		// An item that doesn't exist (a preference changed meanwhile) is fixed by the next rebuild
		await Promise.all(Object.keys(visibility).map((id) => Promise.resolve().then(() => browser.contextMenus.update(id, { visible: visibility[id] })).catch(() => {})));
	}

	// Shows the menu items that make sense on this page. Resolves to true when the menus changed.
	async function showMenusFor(url){
		let archive = services.serviceOfArchiveUrl(url);
		if(archive === menuArchive){
			return false;
		}
		menuArchive = archive;
		menuQueue = menuQueue.then(applyMenuVisibility, applyMenuVisibility);
		await menuQueue;
		return true;
	}

	// Chrome has no event when a menu opens, so the menus follow the active tab of the focused window
	async function showMenusForActiveTab(){
		let tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
		if(Array.isArray(tabs) && tabs.length > 0){
			await showMenusFor(tabs[0].url);
			if(prefs.getarchive_check_archives || checkedTitles){
				run(checkActiveTab(tabs[0]));
			}
		}
	}

	// Only the archive check of the page in front (after the menus were rebuilt)
	async function checkFrontPage(){
		if(!prefs.getarchive_check_archives){
			return;
		}
		let tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
		if(Array.isArray(tabs) && tabs.length > 0){
			run(checkActiveTab(tabs[0]));
		}
	}

	// Firefox: the menus follow the page that the menu opens on (or the tab of a tab menu)
	async function onMenuShown(info, tab){
		let url = info.pageUrl || (tab != null ? tab.url : null);
		if(await showMenusFor(url)){
			browser.contextMenus.refresh();
		}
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

	// toolbar: opened by a click on the toolbar button
	async function openArchive(service, target, tab, save, toolbar){
		let resolved = await resolveTarget(target, tab);
		let urls = resolved.urls.filter(isUsableUrl);
		if(urls.length == 0){
			return notify("unsupported", "error", message("notify_unsupported_page"));
		}

		let single = urls.length == 1;
		// An archive without the page would only show "not archived": offer to save it instead.
		// Only for the current page (the toolbar button, its menu, the context menu of the page), never for a link.
		if(single && !save && target.kind == "page" && service == CHECKED_SERVICE && canCheck(urls[0])){
			let result = await checkArchive(urls[0]);
			if(result != null && result.state == "none"){
				// The toolbar button: the remaining options (the answer came after the click, so the popup wasn't there yet).
				// A browser that can't open it from here gets the notification.
				if(toolbar && tab != null){
					showIndicator(tab.id, result);
					if(await openPopup()){
						return;
					}
				}
				return offerSave(service, urls[0]);
			}
		}
		// A new tab in the background keeps the current tab in front (getarchive_open_in_background)
		let front = single && !prefs.getarchive_open_in_background;
		for(let i = 0; i < urls.length; i++){
			let url = save ? services.buildSaveUrl(service, urls[i]) : services.buildArchiveUrl(service, urls[i]);
			if(url == null){
				return;
			}
			await openTab(url, tab, {
				newTab: save || !resolved.replace,
				active: front,
				offset: i,
				track: single
			});
		}
	}

	// engine: the search engine of the menu item; the key g uses the default one
	async function search(info, tab, engine){
		let result = services.buildSearchQuery(info.selectionText, isUsableUrl(info.linkUrl) ? info.linkUrl : tab.url, tab.url);
		if(!result.query){
			return;
		}

		if(engine == null || getSearchMenu(engine) == null){
			engine = prefs.getarchive_search_engine;
		}
		if(engine == "auto"){
			if(result.newTab){
				return browser.search.query({ text: result.query, disposition: "NEW_TAB" });
			}
			return browser.search.query({ text: result.query, tabId: tab.id });
		}
		return openTab(services.buildSearchUrl(engine, result.query, prefs.getarchive_custom_search_engines, prefs.getarchive_wiki), tab,{ newTab: result.newTab, active: !prefs.getarchive_open_in_background });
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
			flashBadge("!", "#c5221f", tab.id);
			notify("copy", "error", message("notify_copy_failed"));
			return false;
		}
		flashBadge("✓", "#188038", tab.id);
		let date = services.formatDate(services.getDateFromUrl(url), browser.i18n.getUILanguage());
		// While a page loads, its title is its URL
		let title = String(tab.title || "").trim();
		let lines = [title != "" && title != tab.url && title != url ? title : null, services.decodeUrlForDisplay(url), date];
		notify("copy", "copied", lines.filter(Boolean).join("\n"), message("notify_copied_title", [services.hostOf(url)]));
		return true;
	}

	// The tab stays open when the URL wasn't copied
	async function copyAndClose(tab){
		let copied = await copyTabUrl(tab);
		if(copied){
			await browser.tabs.remove(tab.id);
		}
		return copied;
	}

	// The link of an archive for the page or link, on the clipboard, without opening it. archive.org: the snapshot of the archive
	// check when it is known, otherwise the link to the snapshot of the options (/web/1/ or /web/2/), which works for anyone.
	// Always ends with a notification (unless turned off) and ✓ or ! on the toolbar button, also when something fails
	async function copyArchiveLinks(service, target, tab){
		try {
			return await copySnapshotLinks(service, target, tab);
		} catch(error){
			console.error("Get Archive:", error);
			flashBadge("!", "#c5221f", tab != null ? tab.id : null);
			notify("copy", "error", message("notify_copy_failed"));
			return false;
		}
	}

	async function copySnapshotLinks(service, target, tab){
		let resolved = await resolveTarget(target, tab);
		let urls = resolved.urls.filter(isUsableUrl);
		if(urls.length == 0 || services.SERVICES[service] == null){
			return notify("unsupported", "error", message("notify_unsupported_page"));
		}
		let name = services.SERVICES[service].name;
		let links = [];
		let notArchived = [];
		let captcha = null;
		// Asking the archive can take a while (archive.org can be slow): say so at once. The result replaces this notification.
		if(service != "webcitation.org"){
			showBusy(tab.id);
			notify("copy", "copied", message("notify_copy_waiting", [name]));
		}
		for(let url of urls.slice(0, COPY_MAX)){
			let snapshot = await findSnapshot(service, url);
			if(snapshot != null && snapshot.state == "found"){
				links.push(snapshot.url);
			} else if(snapshot != null && snapshot.state == "none"){
				notArchived.push(url);
			} else if(snapshot != null && snapshot.state == "captcha" && captcha == null){
				captcha = url;
			}
		}
		let skipped = urls.length - links.length;
		if(links.length == 0){
			flashBadge("!", "#c5221f", tab.id);
			// No snapshot: offer to save the page. No answer: nothing is copied, never a link to a search or listing page.
			if(notArchived.length > 0 && service != "webcitation.org"){
				return offerSave(service, notArchived[0]);
			}
			// archive.today asks for its security check: a click opens the archive for the page, where the user can do it
			if(captcha != null){
				return offerOpen(service, captcha, message("notify_snapshot_captcha", [name]));
			}
			return notify("copy", "error", message("notify_snapshot_failed", [name]));
		}
		if(!(await writeClipboard(links.join("\n"), tab.id))){
			flashBadge("!", "#c5221f", tab.id);
			notify("copy", "error", message("notify_copy_failed"));
			return false;
		}
		flashBadge("✓", "#188038", tab.id);
		let lines = links.map(services.decodeUrlForDisplay);
		if(links.length == 1){
			lines.push(services.formatDate(services.getDateFromUrl(links[0]), browser.i18n.getUILanguage()));
		}
		if(skipped > 0){
			lines.push(message("notify_links_skipped", [String(skipped)]));
		}
		notify("copy", "copied", lines.filter(Boolean).join("\n"), message("notify_copied_title", [services.hostOf(links[0])]));
		return true;
	}

	// The snapshot of an archive for a page: { state: "found", url } with the URL of the snapshot itself, { state: "none" },
	// or null when the archive didn't answer. Asked when the user copies (also with the archive check off):
	// archive.org (the snapshot of the check when it is known) and archive.today (its TimeMap). WebCite: its query link.
	async function findSnapshot(service, url){
		if(service == CHECKED_SERVICE){
			let known = knownChecks.has(url) ? knownChecks.get(url) : await getCachedCheck(url);
			if(known != null && (known.state == "none" || known.url)){
				return known;
			}
			return withTimeout(askWayback(url, COPY_TIMEOUT), COPY_TIMEOUT).catch(() => null);
		}
		if(service == "archive.is"){
			let response = await fetchCheck(services.buildArchiveTodayTimemapUrl(url), COPY_TIMEOUT);
			return response != null ? withTimeout(response.text().catch(() => "").then((text) => services.parseArchiveTodayTimemap(response.status, text)), COPY_TIMEOUT) : null;
		}
		return { state: "found", url: services.buildArchiveUrl(service, url) };
	}

	/* Archive checks (getarchive_check_archives): does archive.org or archive.today have the page? */

	const CHECK_KEY = "archiveChecks";
	const CHECK_TTL = 60 * 60 * 1000;
	// Nothing waits longer: after this the check counts as unknown
	const CHECK_TIMEOUT = 3000;
	const CHECK_MAX = 200;
	// Only archive.org is asked: archive.today has no API and limits such questions
	const CHECKED_SERVICE = "archive.org";
	// The badge of the toolbar button, per tab: archive.org has the page, or not
	const INDICATOR_FOUND = { text: "✓", color: "#188038" };
	const INDICATOR_NONE = { text: "✕", color: "#c5221f" };
	// The remaining options, on a page that archive.org doesn't have
	const POPUP = "popup.html";
	const checksRunning = new Map();
	// The notification "not archived, click to save": notification id -> { service, url }
	// (open: true: the notification of a captcha, whose click opens the archive for the page instead)
	const saveOffers = {};
	// The badge and tooltip that each tab shows for its check: tabId -> { text, color, title }
	const tabIndicators = new Map();
	// The checks of this session in memory too (url -> result), so a click on the toolbar button can open the popup at once:
	// a browser only allows action.openPopup() right in the click handler, not after waiting for storage
	const knownChecks = new Map();
	// The title of "Get archive.org" in the menu of the toolbar button shows a check (it is put back when the next page has none)
	let checkedTitles = false;

	// Only real web pages; local addresses and pages of the archives themselves are never sent
	function canCheck(url){
		return prefs.getarchive_check_archives && services.isGoodToArchive(url, "");
	}

	function withTimeout(promise, timeout){
		return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), timeout || CHECK_TIMEOUT))]);
	}

	async function fetchCheck(url, timeout){
		if(typeof root.fetch != "function"){
			return null;
		}
		let controller = typeof root.AbortController == "function" ? new root.AbortController() : null;
		let timer = setTimeout(() => controller && controller.abort(), timeout || CHECK_TIMEOUT);
		try {
			return await root.fetch(url, { signal: controller ? controller.signal : undefined, credentials: "omit", cache: "no-store" });
		} catch(error){
			return null;
		} finally {
			clearTimeout(timer);
		}
	}

	async function askWayback(url, timeout){
		let response = await fetchCheck(services.buildWaybackCheckUrl(url, prefs.getarchive_wayback_snapshot == "oldest"), timeout);
		return response != null && response.ok ? services.parseWaybackCheck(await response.json().catch(() => null)) : null;
	}

	// { state, date (ISO), url } of archive.org, or null (unknown).
	// Kept for an hour in storage.session, so going back to a tab or a page answers at once.
	async function checkArchive(url){
		let cached = await getCachedCheck(url);
		if(cached !== undefined){
			return cached;
		}
		if(checksRunning.has(url)){
			return checksRunning.get(url);
		}
		let running = (async () => {
			let answer = await withTimeout(askWayback(url)).catch(() => null);
			if(answer == null){
				return null; // offline, a timeout: ask again next time
			}
			let result = { state: answer.state, url: answer.url, date: answer.date instanceof Date && !isNaN(answer.date) ? answer.date.toISOString() : null };
			await updateSessionMap(CHECK_KEY, (map) => {
				map[url] = { time: Date.now(), result: result };
				let urls = Object.keys(map);
				if(urls.length > CHECK_MAX){
					urls.sort((a, b) => map[a].time - map[b].time).slice(0, urls.length - CHECK_MAX).forEach((old) => delete map[old]);
				}
			});
			rememberCheck(url, result);
			return result;
		})();
		checksRunning.set(url, running);
		try {
			return await running;
		} finally {
			checksRunning.delete(url);
		}
	}

	// The result of a recent check, or undefined when there is none
	// At most CHECK_MAX, the oldest go first (a Map keeps the order in which they were added)
	function rememberCheck(url, result){
		knownChecks.delete(url);
		knownChecks.set(url, result);
		if(knownChecks.size > CHECK_MAX){
			knownChecks.delete(knownChecks.keys().next().value);
		}
	}

	async function getCachedCheck(url){
		let cached = (await getSessionMap(CHECK_KEY))[url];
		let result = cached != null && Date.now() - cached.time < CHECK_TTL ? cached.result : undefined;
		if(result !== undefined){
			rememberCheck(url, result);
		}
		return result;
	}

	// The toolbar button, right in its click handler (nothing is awaited): on a page that archive.org doesn't have, open the
	// popup with the remaining options. Firefox removes the popup of a tab when a page loads, so a click can come here before
	// showIndicator() set it again. Returns false when the click is for onActionClicked().
	function openPopupAtOnce(tab){
		if(tab == null || browser.action == null || typeof browser.action.openPopup != "function" || typeof browser.action.setPopup != "function"){
			return false;
		}
		let target = services.extractOriginalUrl(tab.url) || tab.url;
		let result = prefs.getarchive_check_archives ? knownChecks.get(target) : null;
		if(toolbarPopup(result != null && result.state == "none") == ""){
			return false;
		}
		try {
			browser.action.setPopup({ tabId: tab.id, popup: POPUP });
			// When the browser refuses anyway, the click does what it did without the popup
			Promise.resolve(browser.action.openPopup()).catch(() => run(onActionClicked(tab)));
			return true;
		} catch(error){
			return false;
		}
	}

	// "January 2, 2019" or "not archived"; null when nothing is known
	function checkText(result){
		if(result == null){
			return null;
		}
		if(result.state == "none"){
			return message("menu_not_archived");
		}
		return result.date != null ? services.formatDate(new Date(result.date), browser.i18n.getUILanguage()) : null;
	}

	// "Get archive.org – January 2, 2019" in the menu of the toolbar button; result null: the plain title again
	async function setCheckTitle(result){
		let menu = getServiceMenus().find((other) => other.service == CHECKED_SERVICE);
		let text = checkText(result);
		checkedTitles = text != null;
		await Promise.resolve().then(() => browser.contextMenus.update("action:" + CHECKED_SERVICE, { title: text != null ? menu.get + " – " + text : menu.get })).catch(() => {});
	}

	// The badge of the tab: ✓ (green) when archive.org has the page, ✕ (red) when it hasn't, nothing when it isn't known.
	// The tooltip says the same in words. A tab-specific badge wins over the global one, see flashBadge().
	function showIndicator(tabId, result){
		if(tabId == null || tabId < 0){
			return;
		}
		let indicator = result == null ? null : result.state == "found" ? INDICATOR_FOUND : INDICATOR_NONE;
		let text = checkText(result);
		// The toolbar button can't open archive.org for a page that it doesn't have: it shows the remaining options instead
		// (popup.html). "" is no popup: a click opens the default archive service.
		setTabPopup(tabId, indicator == INDICATOR_NONE);
		if(indicator == null){
			tabIndicators.delete(tabId);
			callAction("setBadgeText", { tabId: tabId, text: "" });
			callAction("setTitle", { tabId: tabId, title: "Get Archive" });
			return;
		}
		let title = "Get Archive – " + CHECKED_SERVICE + (text != null ? ": " + text : "");
		tabIndicators.set(tabId, { text: indicator.text, color: indicator.color, title: title });
		callAction("setBadgeBackgroundColor", { tabId: tabId, color: indicator.color });
		callAction("setBadgeText", { tabId: tabId, text: indicator.text });
		callAction("setTitle", { tabId: tabId, title: title });
	}

	// The page in front that was last checked: a check that answers after another page came to the front changes nothing
	let checkTarget = null;

	// Only the current page is checked, as soon as it is in front (it opens, or its tab or window is chosen), so the toolbar
	// button and its menu already show the answer. Links are never checked. On an archive: its original page.
	async function checkActiveTab(tab){
		await ensureState();
		let url = tab != null ? tab.url : null;
		let target = services.extractOriginalUrl(url) || url;
		checkTarget = target;
		if(!canCheck(target)){
			if(checkedTitles){
				await setCheckTitle(null);
			}
			if(tab != null && tabIndicators.has(tab.id)){
				showIndicator(tab.id, null);
			}
			return;
		}
		let result = await getCachedCheck(target);
		if(result === undefined){
			if(checkedTitles){
				await setCheckTitle(null);
			}
			result = await checkArchive(target);
		}
		if(checkTarget == target){
			await setCheckTitle(result);
			showIndicator(tab.id, result);
		}
	}

	async function offerSave(service, url){
		let id = await notify("not-archived", "error", message("notify_not_archived", [services.SERVICES[service].name]) + "\n\n" + services.decodeUrlForDisplay(url));
		if(id != null){
			saveOffers[id] = { service: service, url: url };
		}
	}

	// A notification of the copy whose click opens the archive for the page (instead of saving it)
	async function offerOpen(service, url, text){
		let id = await notify("copy", "error", text + "\n\n" + services.decodeUrlForDisplay(url));
		if(id != null){
			saveOffers[id] = { service: service, url: url, open: true };
		}
	}

	function onNotificationClicked(id){
		let offer = saveOffers[id];
		if(offer == null){
			return;
		}
		delete saveOffers[id];
		Promise.resolve(browser.notifications.clear(id)).catch(() => {});
		let target = offer.open ? services.buildArchiveUrl(offer.service, offer.url) : services.buildSaveUrl(offer.service, offer.url);
		run(ensureState().then(() => openTab(target, null, { newTab: true })));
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
			case "copylink":
				return separator > -1 ? copyArchiveLinks(service, await getTarget(info, tab), tab) : null;
			case "actioncopy":
				return separator > -1 ? copyArchiveLinks(service, { kind: "page", url: tab.url }, tab) : null;
			case "action":
				return openArchive(service, { kind: "page", url: tab.url }, tab, false);
			case "search":
				return search(info, tab, separator > -1 ? service : null);
			case "copy-close":
				return copyAndClose(tab);
			case "paste":
			case "paste-reference":
				// The content script reads the clipboard and pastes it where the text field has its cursor
				return sendToTab(tab.id, { type: "paste", reference: id == "paste-reference" }, info.frameId);
			case "options":
				return browser.runtime.openOptionsPage();
			case "help":
				return openTab(HELP_URL, tab, { newTab: true });
		}
	}

	// A hidden WebCite is never used, also not as the default archive service
	function defaultService(){
		let service = prefs.getarchive_default_archive_service;
		return service == "webcitation.org" && !prefs.getarchive_show_webcitation ? "archive.org" : service;
	}

	// What the toolbar button does (getarchive_toolbar_action) when it has no popup. The popup: see toolbarPopup().
	async function onActionClicked(tab){
		await ensureState();
		let service = defaultService();
		let page = { kind: "page", url: tab.url };
		switch(prefs.getarchive_toolbar_action){
			case "copy":
				return copyArchiveLinks(service, page, tab);
			case "save":
				// WebCite can't save pages
				return openArchive(services.SERVICES[service].save != null ? service : "archive.org", page, tab, true);
			case "menu":
				// The popup was missing (a page just loaded): open it, or else open the archive
				setTabPopup(tab.id, false);
				if(await openPopup()){
					return;
				}
		}
		return openArchive(service, page, tab, false, true);
	}

	// The popup of the toolbar button for a tab: the menu ("menu"), or the remaining options on a page that archive.org
	// doesn't have when the click would open or copy archive.org. "" is no popup: a click comes to onActionClicked().
	function toolbarPopup(notArchived){
		let action = prefs.getarchive_toolbar_action;
		if(action == "menu"){
			return POPUP;
		}
		return notArchived && defaultService() == CHECKED_SERVICE && (action == "open" || action == "copy") ? POPUP : "";
	}

	// The tabs with a popup of their own (tabId -> not archived), to set again when the preferences change.
	// A tab-specific popup wins over the one of all tabs, and Chrome can't remove it again: "" is no popup.
	const tabPopups = new Map();

	function setTabPopup(tabId, notArchived){
		if(tabId == null || tabId < 0){
			return;
		}
		tabPopups.set(tabId, notArchived);
		callAction("setPopup", { tabId: tabId, popup: toolbarPopup(notArchived) });
	}

	function updateTabPopups(){
		for(let [tabId, notArchived] of tabPopups){
			callAction("setPopup", { tabId: tabId, popup: toolbarPopup(notArchived) });
		}
	}

	// action.openPopup() only works shortly after a click, and not in every browser
	async function openPopup(){
		if(browser.action == null || typeof browser.action.openPopup != "function"){
			return false;
		}
		try {
			await browser.action.openPopup();
			return true;
		} catch(error){
			return false;
		}
	}

	// A button of popup.html, for the tab in front: save into an archive, get archive.today or search
	async function onPopupMessage(request){
		let tab = await Promise.resolve().then(() => browser.tabs.get(request.tabId)).catch(() => null);
		// The popup of the manifest opened where a click should open, copy or save the archive (the background hadn't removed
		// it yet, for example right after it woke up): do that. Answers at once, so the popup closes. Also on a page without
		// a usable URL: onActionClicked() says so, as without the popup.
		if(tab != null && request.action == "click"){
			run(onActionClicked(tab));
			return null;
		}
		if(tab == null || !isUsableUrl(tab.url)){
			return null;
		}
		await ensureState();
		let page = { kind: "page", url: tab.url };
		switch(request.action){
			case "save":
				return services.SERVICES[request.service] != null ? openArchive(request.service, page, tab, true).then(() => null) : null;
			case "get":
				return services.SERVICES[request.service] != null ? openArchive(request.service, page, tab, false).then(() => null) : null;
			case "copy":
				return services.SERVICES[request.service] != null ? copyArchiveLinks(request.service, page, tab).then(() => null) : null;
			case "search":
				return search({}, tab).then(() => null);
			case "info": {
				// What the popup shows: everything, or what is left when archive.org doesn't have the page
				let target = services.extractOriginalUrl(tab.url) || tab.url;
				let result = canCheck(target) ? (knownChecks.has(target) ? knownChecks.get(target) : await getCachedCheck(target)) : null;
				return { notArchived: result != null && result.state == "none", defaultService: defaultService(), toolbarAction: prefs.getarchive_toolbar_action };
			}
		}
		return null;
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
				// The key g: the default search engine, or the one chosen in the picker on the page
				return search({}, tab, typeof request.engine == "string" ? request.engine : null).then(() => null);
			case "closeTab":
				return browser.tabs.remove(tab.id).then(() => null);
			case "copyPageUrl":
				return request.close ? copyAndClose(tab) : copyTabUrl(tab);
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
		if(changeInfo.url != null && tab.active){
			run(showMenusForActiveTab());
		} else if(changeInfo.status == "complete" && tab.active && prefs.getarchive_check_archives){
			// Firefox resets the badge of a tab when it loads a page: show the check again (from the cache)
			run(checkActiveTab(tab));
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
				notify("not-found", "error", message("notify_not_found"));
			}
			return;
		}

		// Save progress pages, "not archived" pages and redirect notices are not copied: wait for the snapshot
		if(!services.isSnapshotUrl(tab.url) || (await getPageInfo(tab)).invalid === true){
			return;
		}
		await clearPending(tabId);
		// The key c and "Copy URL and close tab" still copy when this is off
		if(!prefs.getarchive_copy_on_load){
			return false;
		}
		return copyTabUrl(tab);
	}

	async function retrieve(details, reason){
		if(details.tabId == null || details.tabId < 0 || (details.method && details.method != "GET")){
			return;
		}
		// The preferences decide which sites are skipped (getarchive_retrieval_exclude)
		await ensureState();
		if(!services.isGoodToArchive(details.url, prefs.getarchive_retrieval_exclude)){
			return;
		}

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
			return notify("retrieval", "retrieval", message("notify_load_failed_manual", [reason]) + text, null, NOTIFY_RETRIEVAL_TIMEOUT);
		}
		// With the check: archive.org without the page would only say "not archived", so archive.today is tried instead
		let service = defaultService();
		if(service == CHECKED_SERVICE && canCheck(details.url)){
			let result = await checkArchive(details.url);
			if(result != null && result.state == "none"){
				service = "archive.is";
			}
		}
		notify("retrieval", "retrieval", message("notify_load_failed_auto", [reason]) + text, null, NOTIFY_RETRIEVAL_TIMEOUT);
		let archiveUrl = services.buildArchiveUrl(service, details.url);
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
		await showMenusForActiveTab();
	}

	browser.runtime.onInstalled.addListener((details) => run(onInstalled(details)));
	browser.runtime.onStartup.addListener(() => run(ensureState().then(updateMenus).then(showMenusForActiveTab)));

	browser.storage.onChanged.addListener((changes, area) => {
		if(area == "local" && Object.keys(changes).some((key) => key in PREFS)){
			run(reloadState());
		}
	});

	browser.contextMenus.onClicked.addListener((info, tab) => run(onMenuClicked(info, tab)));

	if(browser.contextMenus.onShown){
		browser.contextMenus.onShown.addListener((info, tab) => run(onMenuShown(info, tab)));
	}
	if(browser.notifications.onClicked){
		browser.notifications.onClicked.addListener(onNotificationClicked);
	}
	browser.tabs.onActivated.addListener(() => run(showMenusForActiveTab()));
	// Firefox for Android has no windows
	if(browser.windows && browser.windows.onFocusChanged){
		browser.windows.onFocusChanged.addListener(() => run(showMenusForActiveTab()));
	}

	if(browser.action && browser.action.onClicked){
		browser.action.onClicked.addListener((tab) => {
			if(!openPopupAtOnce(tab)){
				run(onActionClicked(tab));
			}
		});
	}

	// Answers with sendResponse: Chrome ignores a returned Promise
	browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
		if(request == null || typeof request.type != "string" || sender.id != browser.runtime.id){
			return undefined;
		}
		// The popup is a page of Get Archive itself, without a tab
		let answer = sender.tab == null ? (request.type == "popup" ? onPopupMessage(request) : null) : onMessage(request, sender.tab);
		if(answer == null){
			return undefined;
		}
		answer.then(sendResponse, (error) => {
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
		tabIndicators.delete(tabId);
		tabPopups.delete(tabId);
		run(updateSessionMap(PENDING_KEY, (map) => delete map[tabId]).then(() => updateSessionMap(RETRIEVED_KEY, (map) => delete map[tabId])));
	});

	const REQUEST_FILTER = { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] };

	// The broadest list decides here, without waiting for the preferences; retrieveIf() checks getarchive_retrieval_errors
	function retrieveIf(details, failed, reason){
		run(ensureState().then(() => failed(prefs.getarchive_retrieval_errors) ? retrieve(details, reason) : null));
	}

	browser.webRequest.onCompleted.addListener((details) => {
		if(services.isFailedResponse(details.statusCode, details.responseHeaders, "all")){
			retrieveIf(details, (mode) => services.isFailedResponse(details.statusCode, details.responseHeaders, mode), String(details.statusCode));
		}
	}, REQUEST_FILTER, ["responseHeaders"]);

	browser.webRequest.onErrorOccurred.addListener((details) => {
		if(services.isFailedNetworkError(details.error, "all")){
			retrieveIf(details, (mode) => services.isFailedNetworkError(details.error, mode), details.error);
		}
	}, REQUEST_FILTER);

	GetArchive.background = { ensureState, reloadState, getState, updateMenus, showMenusFor, openArchive, copyTabUrl, retrieve, onTabUpdated };
})(globalThis);
