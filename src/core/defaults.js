(function(root){
	"use strict";

	const GetArchive = root.GetArchive = root.GetArchive || {};

	const PREFS = {
		"getarchive_search_engine": "google",
		"getarchive_enable_ctrl_c": true,
		"getarchive_require_focus": true,
		"getarchive_prefer_long_link": true,
		"getarchive_default_archive_service": "archive.org",
		"getarchive_show_contextmenu_item_archiveorg": true,
		"getarchive_show_contextmenu_item_archiveis": true,
		"getarchive_show_contextmenu_item_webcitation": false,
		"getarchive_automatic_forward": true,
		"getarchive_related_tabs": true,
		"getarchive_archiveorg_keyboard_shortcut": "CTRL+3",
		"getarchive_archiveis_keyboard_shortcut": "CTRL+4",
		"getarchive_webcitation_keyboard_shortcut": "CTRL+5",
		"getarchive_automatic_retrieval": true,
		"getarchive_disable_all_shortcuts": true,
		"getarchive_icon_theme": "auto"
	};

	const CHOICES = {
		"getarchive_search_engine": ["auto", "google", "duckduckgo", "bing"],
		"getarchive_default_archive_service": ["archive.org", "archive.is", "webcitation.org"],
		"getarchive_icon_theme": ["auto", "dark", "light", "dark_notiflight", "light_notifdark"]
	};

	function getDefaultPrefs(){
		return Object.assign({}, PREFS);
	}

	// Returns a complete preference object: unknown keys are dropped, wrong types and invalid choices fall back to the default.
	function validPrefs(stored){
		const result = getDefaultPrefs();
		const source = stored && typeof stored == "object" ? stored : {};

		for(const key of Object.keys(PREFS)){
			const value = source[key];
			if(typeof value != typeof PREFS[key]){
				continue;
			}
			if(CHOICES[key] && !CHOICES[key].includes(value)){
				continue;
			}
			result[key] = value;
		}

		return result;
	}

	GetArchive.defaults = { PREFS, CHOICES, getDefaultPrefs, validPrefs };

	if(typeof module === "object" && module.exports){
		module.exports = GetArchive.defaults;
	}
})(globalThis);
