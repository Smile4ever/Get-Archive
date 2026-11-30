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

		return { set, remove };
	}

	// Changes for an update from a version before 2026 (version 4.0.0 and earlier):
	// - those versions used the shortcuts when getarchive_disable_all_shortcuts was not saved, keep that
	// - dark icons were the default and were saved with the other preferences, they become "Follow the browser theme" once
	function upgrade(stored, previousVersion){
		const source = stored && typeof stored == "object" ? stored : {};
		const set = {};
		const major = parseInt(String(previousVersion || ""), 10);
		if(!(major < 2026)){
			return set;
		}
		if(!("getarchive_disable_all_shortcuts" in source)){
			set.getarchive_disable_all_shortcuts = false;
		}
		if(source.getarchive_icon_theme == "dark"){
			set.getarchive_icon_theme = "auto";
		}
		return set;
	}

	GetArchive.migrate = { OBSOLETE_KEYS, migrate, upgrade };

	if(typeof module === "object" && module.exports){
		module.exports = GetArchive.migrate;
	}
})(globalThis);
