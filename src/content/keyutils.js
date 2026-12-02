(function(root){
	"use strict";

	const GetArchive = root.GetArchive = root.GetArchive || {};

	const MODIFIERS = {
		"ctrl": "ctrl", "control": "ctrl",
		"alt": "alt", "option": "alt",
		"shift": "shift",
		"cmd": "meta", "command": "meta", "meta": "meta", "os": "meta", "win": "meta", "super": "meta", "hyper": "meta"
	};

	// "CTRL+3", "Alt-L", "ctrl+shift+-", "g" => { ctrl, alt, shift, meta, key } or null when the shortcut is invalid
	function parseShortcut(shortcut){
		let text = String(shortcut || "").trim().toLowerCase();
		if(text == ""){
			return null;
		}

		let key = null;
		let rest = text;
		// A trailing "-" or "+" is the key itself, for example "ctrl+-" or "+"
		if(/(^|[+-])[+-]$/.test(text)){
			key = text.slice(-1);
			rest = text.slice(0, -1).replace(/[+-]$/, "");
		}

		let parts = rest == "" ? [] : rest.split(/[+-]/).map((part) => part.trim());
		if(key == null){
			key = parts.pop();
		}
		if(!key || parts.some((part) => !(part in MODIFIERS))){
			return null;
		}

		let result = { ctrl: false, alt: false, shift: false, meta: false, key: key };
		for(let part of parts){
			result[MODIFIERS[part]] = true;
		}
		return result;
	}

	function isSingleKey(parsed){
		return parsed != null && !parsed.ctrl && !parsed.alt && !parsed.meta;
	}

	function matchesShortcut(shortcut, event){
		let parsed = typeof shortcut == "string" ? parseShortcut(shortcut) : shortcut;
		if(parsed == null || event == null){
			return false;
		}
		if(event.ctrlKey != parsed.ctrl || event.altKey != parsed.alt || event.shiftKey != parsed.shift || event.metaKey != parsed.meta){
			return false;
		}

		let key = parsed.key;
		let eventKey = String(event.key || "").toLowerCase();
		let eventCode = String(event.code || "");
		if(eventKey == key || eventCode.toLowerCase() == key){
			return true;
		}
		// Digits by position, so they also work on AZERTY keyboards (where "3" is typed with Shift)
		if(/^[0-9]$/.test(key)){
			return eventCode == "Digit" + key || eventCode == "Numpad" + key;
		}
		// Letters by position as fallback, for modifiers that change event.key (Alt+L on macOS gives "¬")
		if(/^[a-z]$/.test(key) && (parsed.ctrl || parsed.alt || parsed.meta)){
			return eventCode == "Key" + key.toUpperCase();
		}
		return false;
	}

	// How formatShortcut() writes keys whose name has more than one capital
	const KEY_NAMES = {
		"pageup": "PageUp", "pagedown": "PageDown", "arrowup": "ArrowUp", "arrowdown": "ArrowDown", "arrowleft": "ArrowLeft", "arrowright": "ArrowRight",
		"printscreen": "PrintScreen", "scrolllock": "ScrollLock", "numlock": "NumLock", "capslock": "CapsLock", "contextmenu": "ContextMenu"
	};

	// "CTRL+3", "alt-shift-a" => "Ctrl+3", "Alt+Shift+A". An invalid shortcut is returned as it is.
	function formatShortcut(shortcut){
		let parsed = parseShortcut(shortcut);
		if(parsed == null){
			return String(shortcut || "").trim();
		}
		let parts = [];
		if(parsed.ctrl) parts.push("Ctrl");
		if(parsed.alt) parts.push("Alt");
		if(parsed.shift) parts.push("Shift");
		if(parsed.meta) parts.push("Meta");
		let key = parsed.key;
		parts.push(KEY_NAMES[key] || (key.length == 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.substring(1)));
		return parts.join("+");
	}

	// The shortcut of a keydown event, like "Ctrl+Shift+A", or null while only modifier keys are down.
	// Letters and digits by position, so a shortcut works the same on QWERTY and AZERTY (see matchesShortcut()).
	function shortcutFromEvent(event){
		let key = String(event.key || "");
		if(["Control", "Alt", "Shift", "Meta", "OS", "AltGraph", "Hyper", "Super", "Dead", "Unidentified", ""].includes(key)){
			return null;
		}
		let code = String(event.code || "");
		let match = /^(?:Digit|Numpad)(\d)$/.exec(code) || /^Key([A-Z])$/.exec(code);
		if(match){
			key = match[1];
		} else if(key == " "){
			key = "Space";
		}
		// A key "+" or "-" is fine: parseShortcut() reads a trailing + or - as the key
		let parts = [];
		if(event.ctrlKey) parts.push("ctrl");
		if(event.altKey) parts.push("alt");
		if(event.shiftKey) parts.push("shift");
		if(event.metaKey) parts.push("meta");
		parts.push(key);
		return formatShortcut(parts.join("+"));
	}

	GetArchive.keyutils = { parseShortcut, isSingleKey, matchesShortcut, formatShortcut, shortcutFromEvent };

	if(typeof module === "object" && module.exports){
		module.exports = GetArchive.keyutils;
	}
})(globalThis);
