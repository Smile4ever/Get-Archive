(function(root){
	"use strict";

	const GetArchive = root.GetArchive = root.GetArchive || {};

	const PREFS = {
		// The search engine of the key g (and of the context menu, when it shows one search engine)
		"getarchive_search_engine": "google",
		// The search engines in the context menu, in this order. Not saved yet: only getarchive_search_engine (see validPrefs()).
		"getarchive_search_engines_menu": ["google"],
		// Search engines that the user added: [{ id: "custom-…", name, url }], the url has %s for the search terms
		"getarchive_custom_search_engines": [],
		"getarchive_enable_ctrl_c": false,
		"getarchive_require_focus": true,
		"getarchive_prefer_long_link": true,
		"getarchive_hide_donation_banner": true,
		"getarchive_default_archive_service": "archive.org",
		// What a click on the toolbar button does with the default archive service: open it, copy its link, save the page into it,
		// or show a menu with all of these (popup.html)
		"getarchive_toolbar_action": "open",
		"getarchive_show_contextmenu_item_archiveorg": true,
		"getarchive_show_contextmenu_item_archiveis": true,
		"getarchive_show_contextmenu_item_webcitation": false,
		"getarchive_show_contextmenu_item_copy": true,
		"getarchive_show_contextmenu_item_paste": true,
		// Copy archive link (archive.org, archive.today), in the context menu and in the menu of the toolbar button
		"getarchive_show_contextmenu_item_copylink": true,
		"getarchive_show_actionmenu_item_copylink": true,
		"getarchive_show_actionmenu_item_archiveorg": true,
		"getarchive_show_actionmenu_item_archiveis": true,
		"getarchive_show_actionmenu_item_webcitation": false,
		"getarchive_show_actionmenu_item_options": true,
		// The domain of archive.today that Get Archive opens and copies
		"getarchive_archivetoday_domain": "archive.is",
		"getarchive_show_actionmenu_item_help": true,
		"getarchive_automatic_forward": true,
		"getarchive_related_tabs": true,
		"getarchive_archiveorg_keyboard_shortcut": "Ctrl+3",
		"getarchive_archiveis_keyboard_shortcut": "Ctrl+4",
		"getarchive_webcitation_keyboard_shortcut": "Ctrl+5",
		// Each shortcut above on or off, so a shortcut can be turned off without losing it
		"getarchive_archiveorg_keyboard_shortcut_enabled": true,
		"getarchive_archiveis_keyboard_shortcut_enabled": true,
		"getarchive_webcitation_keyboard_shortcut_enabled": true,
		"getarchive_automatic_retrieval": true,
		// By default only Ctrl+3, Ctrl+4 and Ctrl+5 work; Ctrl+C and the single keys are turned on in the options
		"getarchive_disable_all_shortcuts": false,
		// The single keys, each on or off (only used when the shortcuts are enabled)
		"getarchive_key_services": false,
		"getarchive_key_search": false,
		// The key g shows a choice of the search engines of the context menu (when there are several) instead of using the default one
		"getarchive_key_search_choose": false,
		"getarchive_key_copy_close": false,
		"getarchive_key_close_tab": false,
		"getarchive_key_insert": false,
		"getarchive_key_pause": false,
		"getarchive_key_linksearch": false,
		"getarchive_icon_theme": "auto",
		// Which snapshot of the Wayback Machine opens: the oldest, the newest or the calendar with all of them
		"getarchive_wayback_snapshot": "oldest",
		// After an archive that Get Archive opened has loaded: copy its URL
		"getarchive_copy_on_load": true,
		// Notifications per kind: the URL was copied, a page could not be loaded, something went wrong
		"getarchive_notify_copy": true,
		"getarchive_notify_retrieval": true,
		"getarchive_notify_errors": true,
		// Which errors count as a dead page: "all" (not found, server and network errors) or "gone" (404, 410, unknown server)
		"getarchive_retrieval_errors": "all",
		// Sites where automatic retrieval never happens, one per line; * matches anything, a site also covers its subdomains.
		// Wikis answer with 404 for pages that don't exist yet, which is not a dead link.
		"getarchive_retrieval_exclude": "*wiki*.org",
		// New tabs (archives, searches) open without leaving the current tab
		"getarchive_open_in_background": false,
		// The wiki of the key Pause, the key Alt+L and "Paste as archive reference"
		"getarchive_wiki": "nl.wikipedia.org",
		// WebCite no longer archives new pages: it is hidden everywhere until this is on
		"getarchive_show_webcitation": false,
		// Ask archive.org whether it has the page in front (the toolbar button shows the answer). On by default: the address of
		// every page goes to archive.org, which manifest.json declares (data_collection_permissions: browsingActivity).
		"getarchive_check_archives": true
	};

	// The search engines that are always there; "auto" is the default search engine of the browser
	const SEARCH_ENGINE_IDS = ["auto", "google", "duckduckgo", "bing", "brave", "startpage", "ecosia", "qwant", "wiki"];

	const CHOICES = {
		"getarchive_default_archive_service": ["archive.org", "archive.is", "webcitation.org"],
		// The same list as ARCHIVE_TODAY_HOSTS in services.js
		"getarchive_archivetoday_domain": ["archive.is", "archive.ph", "archive.today", "archive.li", "archive.vn", "archive.fo", "archive.md"],
		"getarchive_icon_theme": ["auto", "dark", "light", "dark_notiflight", "light_notifdark"],
		"getarchive_wayback_snapshot": ["oldest", "newest", "calendar"],
		"getarchive_toolbar_action": ["open", "copy", "save", "menu"],
		"getarchive_retrieval_errors": ["all", "gone"],
		// The same list as WIKIS in services.js
		"getarchive_wiki": ["nl.wikipedia.org", "en.wikipedia.org", "de.wikipedia.org"]
	};

	const CUSTOM_NAME_MAX = 60;

	// A web address with %s where the search terms go
	function isSearchUrl(url){
		if(typeof url != "string" || !url.includes("%s")){
			return false;
		}
		try {
			let parsed = new URL(url.split("%s").join("test"));
			return parsed.protocol == "https:" || parsed.protocol == "http:";
		} catch(error){
			return false;
		}
	}

	function isCustomEngine(engine){
		return engine != null && typeof engine == "object" && typeof engine.id == "string" && /^custom-[a-z0-9]+$/.test(engine.id) &&
			typeof engine.name == "string" && engine.name.trim() != "" && engine.name.length <= CUSTOM_NAME_MAX && isSearchUrl(engine.url);
	}

	// Lists and objects are checked here, the other preferences by their type
	const VALIDATORS = {
		"getarchive_search_engines_menu": (value) => Array.isArray(value) && value.every((id) => typeof id == "string"),
		"getarchive_custom_search_engines": (value) => Array.isArray(value)
	};

	function copy(value){
		return value != null && typeof value == "object" ? JSON.parse(JSON.stringify(value)) : value;
	}

	function getDefaultPrefs(){
		return copy(PREFS);
	}

	// Returns a complete preference object: unknown keys are dropped, wrong types and invalid choices fall back to the default.
	function validPrefs(stored){
		const result = getDefaultPrefs();
		const source = stored && typeof stored == "object" ? stored : {};

		for(const key of Object.keys(PREFS)){
			const value = source[key];
			if(VALIDATORS[key] ? !VALIDATORS[key](value) : typeof value != typeof PREFS[key]){
				continue;
			}
			if(CHOICES[key] && !CHOICES[key].includes(value)){
				continue;
			}
			result[key] = copy(value);
		}

		// Search engines: only valid custom ones, each id once; the default and the menu only name engines that exist
		let ids = new Set(SEARCH_ENGINE_IDS);
		result.getarchive_custom_search_engines = result.getarchive_custom_search_engines.filter((engine) => {
			if(!isCustomEngine(engine) || ids.has(engine.id)){
				return false;
			}
			ids.add(engine.id);
			return true;
		}).map((engine) => ({ id: engine.id, name: engine.name.trim(), url: engine.url }));
		if(!ids.has(result.getarchive_search_engine)){
			result.getarchive_search_engine = PREFS.getarchive_search_engine;
		}
		if(VALIDATORS.getarchive_search_engines_menu(source.getarchive_search_engines_menu)){
			result.getarchive_search_engines_menu = result.getarchive_search_engines_menu.filter((id, index, list) => ids.has(id) && list.indexOf(id) == index);
		} else {
			// Before the menu could show several search engines, it showed the one of getarchive_search_engine
			result.getarchive_search_engines_menu = [result.getarchive_search_engine];
		}

		return result;
	}

	GetArchive.defaults = { PREFS, CHOICES, SEARCH_ENGINE_IDS, CUSTOM_NAME_MAX, getDefaultPrefs, validPrefs, isSearchUrl, isCustomEngine };

	if(typeof module === "object" && module.exports){
		module.exports = GetArchive.defaults;
	}
})(globalThis);
