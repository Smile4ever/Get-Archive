(function(root){
	"use strict";

	const GetArchive = root.GetArchive = root.GetArchive || {};

	// Keys of older versions. getarchive_defauflt_archive_service is a typo of Get Archive 3.x and earlier.
	const OBSOLETE_KEYS = ["getarchive_show_contextmenu_item_googlecache", "getarchive_googlecache_keyboard_shortcut", "getarchive_defauflt_archive_service"];

	// Google Cache no longer exists
	function migrateService(service){
		return service == "webcache.googleusercontent.com" ? "archive.org" : service;
	}

	// Returns the changes for storage.local: { set: {...}, remove: [...] }
	function migrate(stored){
		const source = stored && typeof stored == "object" ? stored : {};
		const set = {};
		const remove = OBSOLETE_KEYS.filter((key) => key in source);

		let service = source.getarchive_default_archive_service;
		if(service === undefined && typeof source.getarchive_defauflt_archive_service == "string"){
			service = source.getarchive_defauflt_archive_service;
		}
		if(typeof service == "string" && migrateService(service) !== source.getarchive_default_archive_service){
			set.getarchive_default_archive_service = migrateService(service);
		}

		// WebCite is hidden by default since 2026.12.2. Whoever used it (its menu item or as default archive service) keeps it.
		if(!("getarchive_show_webcitation" in source) && (source.getarchive_show_contextmenu_item_webcitation === true ||
			source.getarchive_show_actionmenu_item_webcitation === true || service == "webcitation.org")){
			set.getarchive_show_webcitation = true;
		}

		return { set, remove };
	}

	// -1, 0 or 1. "4.0.1resigned1" counts as 4.0.1.
	function compareVersions(a, b){
		const parts = (version) => String(version).split(".").map((part) => parseInt(part, 10) || 0);
		const x = parts(a), y = parts(b);
		for(let i = 0; i < Math.max(x.length, y.length); i++){
			const difference = (x[i] || 0) - (y[i] || 0);
			if(difference != 0){
				return difference < 0 ? -1 : 1;
			}
		}
		return 0;
	}

	// Changes for an update, once:
	// - from a version before 2026.12.2: everybody gets the new defaults of the shortcuts, also when other values were saved
	//   (the options page saves every preference). Only Ctrl+3, Ctrl+4 and Ctrl+5 work; Ctrl+C and the single keys are off.
	//   The single keys are new in 2026.12.2, so their defaults apply anyway. The shortcuts themselves (like CTRL+3) stay.
	// - from a version before 2026: dark icons were the default and were saved with the other preferences,
	//   they become "Follow the browser theme"
	function upgrade(stored, previousVersion){
		const source = stored && typeof stored == "object" ? stored : {};
		const set = {};
		if(previousVersion == null || compareVersions(previousVersion, "2026.12.2") >= 0){
			return set;
		}
		set.getarchive_disable_all_shortcuts = false;
		set.getarchive_enable_ctrl_c = false;
		if(compareVersions(previousVersion, "2026") < 0 && source.getarchive_icon_theme == "dark"){
			set.getarchive_icon_theme = "auto";
		}
		return set;
	}

	GetArchive.migrate = { OBSOLETE_KEYS, migrate, upgrade, compareVersions };

	if(typeof module === "object" && module.exports){
		module.exports = GetArchive.migrate;
	}
})(globalThis);
