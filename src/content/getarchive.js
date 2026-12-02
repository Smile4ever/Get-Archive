globalThis.browser = globalThis.browser || globalThis.chrome;

(function(root){
	"use strict";

	const GetArchive = root.GetArchive;
	const { PREFS, validPrefs } = GetArchive.defaults;
	const services = GetArchive.services;
	const keyutils = GetArchive.keyutils;

	const SHORTCUT_PREFS = {
		"archive.org": "getarchive_archiveorg_keyboard_shortcut",
		"archive.is": "getarchive_archiveis_keyboard_shortcut",
		"webcitation.org": "getarchive_webcitation_keyboard_shortcut"
	};
	const SINGLE_KEYS = { "3": "archive.org", "4": "archive.is", "5": "webcitation.org" };

	let prefs = validPrefs({});

	// WebCite (Ctrl+5 and the key 5) only works when it is shown (getarchive_show_webcitation)
	function isShown(service){
		return service != "webcitation.org" || prefs.getarchive_show_webcitation;
	}

	function loadPrefs(){
		return browser.storage.local.get(Object.keys(PREFS)).then((stored) => {
			prefs = validPrefs(stored);
		}).catch(() => {});
	}

	function send(message){
		return browser.runtime.sendMessage(message).catch(() => null);
	}

	function hasSelection(win){
		try {
			let selection = win.getSelection();
			return selection != null && selection.toString().length > 0;
		} catch(error){
			return false; // cross-origin frame
		}
	}

	function isTextField(element){
		if(element == null){
			return false;
		}
		let tag = element.tagName ? element.tagName.toLowerCase() : "";
		return tag == "textarea" || tag == "select" || (tag == "input" && !["button", "checkbox", "radio", "submit", "reset", "image", "file", "range", "color"].includes((element.type || "").toLowerCase()));
	}

	function isEditable(element){
		return isTextField(element) || (element != null && element.isContentEditable === true);
	}

	function hasSelectedText(element){
		try {
			return typeof element.selectionStart == "number" && element.selectionStart != element.selectionEnd;
		} catch(error){
			return false;
		}
	}

	// Copying the page URL must never replace the copy of selected text, also not in a (same-origin) frame
	function isCopySafe(){
		if(hasSelection(window)){
			return false;
		}
		for(let frame of document.querySelectorAll("frame, iframe")){
			if(frame.contentWindow && hasSelection(frame.contentWindow)){
				return false;
			}
		}
		return true;
	}

	function getBodyText(){
		return document.body ? document.body.innerText || document.body.textContent || "" : "";
	}

	// On a talk page of nl.wikipedia.org with exactly one "Dode link" section (posted by a bot), that dead link is the target
	function getTalkPageUrl(){
		if(location.hostname != "nl.wikipedia.org" || document.body == null){
			return null;
		}
		let talk = document.body.classList.contains("ns-talk") || document.querySelector("#ca-talk.selected") != null;
		if(!talk){
			return null;
		}
		let headings = document.querySelectorAll("#mw-content-text [id^='Dode_']");
		if(headings.length != 1){
			return null;
		}
		for(let link of document.querySelectorAll("#mw-content-text a.external[href]")){
			if(headings[0].compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING){
				return link.href;
			}
		}
		return null;
	}

	// Original URL of an archived page, read from the page itself (for short links like archive.is/AbCdE)
	function getOriginalUrlFromPage(){
		let url = location.href;
		if(services.isWaybackUrl(url)){
			let input = document.querySelector("#wmtbURL");
			return input && services.isHttpUrl(input.value) ? input.value : null;
		}
		if(!services.isArchiveTodayUrl(url) || document.body == null){
			return null;
		}

		let html = document.body.innerHTML;
		for(let label of ["Redirected from", "Original"]){
			let position = html.indexOf(label);
			let start = position > -1 ? html.indexOf("http", position) : -1;
			let end = start > -1 ? html.indexOf("\"", start) : -1;
			if(end > -1){
				let candidate = html.substring(start, end).replace(/&amp;/g, "&");
				if(services.isHttpUrl(candidate)){
					return candidate;
				}
			}
		}

		let input = document.querySelector("input[name='q']");
		let value = input ? input.value || input.getAttribute("value") : "";
		return value ? services.extractOriginalUrl(value) || (services.isHttpUrl(value) ? value : null) : null;
	}

	function getPageInfo(){
		return {
			invalid: services.isInvalidPage(document.title, getBodyText()),
			talkUrl: getTalkPageUrl(),
			originalUrl: getOriginalUrlFromPage()
		};
	}

	// Links in the selected text, sorted and without duplicates
	function getSelectionLinks(){
		let selection = window.getSelection();
		let links = new Set();
		let add = (anchor) => {
			let href = anchor.getAttribute("href");
			if(!href || href.startsWith("#")){
				return;
			}
			try {
				let absolute = new URL(href, document.baseURI).href;
				if(absolute.includes("://")){
					links.add(absolute);
				}
			} catch(error){
				// not a URL
			}
		};

		for(let i = 0; selection != null && i < selection.rangeCount; i++){
			let range = selection.getRangeAt(i);
			range.cloneContents().querySelectorAll("a[href]").forEach(add);
			let container = range.commonAncestorContainer;
			let element = container.nodeType == Node.ELEMENT_NODE ? container : container.parentElement;
			let anchor = element ? element.closest("a[href]") : null;
			if(anchor){
				add(anchor);
			}
		}
		return Array.from(links).sort();
	}

	// archive.today page listing the snapshots of one URL
	function getArchiveTodayListing(){
		let first = document.querySelector(".THUMBS-BLOCK a[href]");
		if(document.title == ""){
			return { state: "unknown", firstSnapshot: null };
		}
		if(!document.title.includes(":")){
			return { state: "none", firstSnapshot: null };
		}
		return first ? { state: "found", firstSnapshot: first.href } : { state: "unknown", firstSnapshot: null };
	}

	function getLongLink(){
		let element = document.querySelector("#SHARE_LONGLINK");
		if(element == null){
			return null;
		}
		let value = (element.value || element.getAttribute("value") || element.textContent || "").trim();
		return value || null;
	}

	function copyText(text){
		try {
			return navigator.clipboard.writeText(text).then(() => true, () => false);
		} catch(error){
			return Promise.resolve(false); // no navigator.clipboard on http pages
		}
	}

	function readClipboard(){
		return send({ type: "readClipboard" }).then((text) => {
			if(typeof text == "string"){
				return text;
			}
			try {
				return navigator.clipboard.readText().catch(() => null);
			} catch(error){
				return null;
			}
		});
	}

	function insertAtCursor(element, text){
		element.focus();
		if(document.execCommand("insertText", false, text)){
			return;
		}
		if(typeof element.setRangeText == "function"){
			try {
				element.setRangeText(text, element.selectionStart, element.selectionEnd, "end");
				element.dispatchEvent(new Event("input", { bubbles: true }));
			} catch(error){
				element.value += text;
			}
		}
	}

	async function paste(element, withComment){
		let text = await readClipboard();
		if(!text){
			return false;
		}
		let url = services.cleanUrl(text);
		insertAtCursor(element, withComment ? services.getPasteComment(url, location.hostname, prefs.getarchive_wiki) : url);
		return true;
	}

	// From the context menu: the text field that was right-clicked has the focus
	function pasteInFocusedField(withComment){
		let element = document.activeElement;
		while(element != null && element.shadowRoot != null && element.shadowRoot.activeElement != null){
			element = element.shadowRoot.activeElement;
		}
		return isEditable(element) ? paste(element, withComment) : false;
	}

	/// The choice of the key g: the search engines of the context menu, numbered. 1-9 or a click searches, Escape or a click
	/// elsewhere closes it. It lives in a closed shadow root, so the styles of the page don't change it.
	let picker = null;

	function searchEngineName(id){
		if(id == "auto") return browser.i18n.getMessage("search_engine_auto");
		if(id == "wiki") return prefs.getarchive_wiki;
		if(services.SEARCH_ENGINE_NAMES[id] != null) return services.SEARCH_ENGINE_NAMES[id];
		let custom = prefs.getarchive_custom_search_engines.find((engine) => engine.id == id);
		return custom != null ? custom.name : id;
	}

	function closeSearchPicker(){
		if(picker == null) return;
		document.removeEventListener("keydown", picker.onKey, true);
		document.removeEventListener("mousedown", picker.onOutside, true);
		picker.host.remove();
		picker = null;
	}

	function chooseSearchEngine(engine){
		closeSearchPicker();
		send({ type: "search", engine: engine });
	}

	function showSearchPicker(engines){
		closeSearchPicker();
		let list = engines.slice(0, 9);
		let host = document.createElement("div");
		let root = host.attachShadow({ mode: "closed" });
		let style = document.createElement("style");
		style.textContent = ":host{all:initial}" +
			".picker{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;min-width:240px;max-width:90vw;" +
			"font:14px/1.4 system-ui,sans-serif;color:#15141a;background:#fff;border:1px solid #cfcfd8;border-radius:8px;" +
			"box-shadow:0 4px 16px rgba(0,0,0,.25);padding:6px 0}" +
			".title{padding:4px 12px 6px;color:#5b5b66;font-size:12px}" +
			"button{display:flex;gap:10px;width:100%;padding:6px 12px;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}" +
			"button:hover,button:focus{background:#e8e8ee;outline:none}" +
			"kbd{min-width:1.2em;text-align:center;font:12px ui-monospace,monospace;border:1px solid #cfcfd8;border-radius:3px;padding:0 3px}" +
			"@media (prefers-color-scheme:dark){.picker{color:#fbfbfe;background:#2b2a33;border-color:#52525e}.title{color:#bfbfc9}" +
			"button:hover,button:focus{background:#3a3944}kbd{border-color:#52525e}}";
		let box = document.createElement("div");
		box.className = "picker";
		box.setAttribute("role", "menu");
		let title = document.createElement("div");
		title.className = "title";
		title.textContent = browser.i18n.getMessage("search_picker_title");
		box.appendChild(title);
		list.forEach((engine, index) => {
			let button = document.createElement("button");
			button.type = "button";
			button.setAttribute("role", "menuitem");
			let key = document.createElement("kbd");
			key.textContent = String(index + 1);
			let name = document.createElement("span");
			name.textContent = searchEngineName(engine);
			button.append(key, name);
			button.addEventListener("click", () => chooseSearchEngine(engine));
			box.appendChild(button);
		});
		root.append(style, box);

		let onKey = (event) => {
			if(event.key == "Escape"){
				event.preventDefault();
				event.stopPropagation();
				closeSearchPicker();
				return;
			}
			let number = /^[1-9]$/.test(event.key) ? parseInt(event.key, 10) : /^(?:Digit|Numpad)([1-9])$/.exec(event.code || "") ? parseInt(event.code.slice(-1), 10) : 0;
			if(number > 0 && number <= list.length && !event.ctrlKey && !event.altKey && !event.metaKey){
				event.preventDefault();
				event.stopPropagation();
				chooseSearchEngine(list[number - 1]);
			}
		};
		let onOutside = (event) => {
			if(event.composedPath()[0] !== host && !event.composedPath().includes(host)) closeSearchPicker();
		};
		picker = { host: host, onKey: onKey, onOutside: onOutside };
		document.addEventListener("keydown", onKey, true);
		document.addEventListener("mousedown", onOutside, true);
		document.documentElement.appendChild(host);
	}

	function openArchive(service){
		let url = hasSelection(window) ? services.findUrlInText(window.getSelection().toString()) : null;
		send({ type: "openArchive", service: service, url: url });
	}

	function canCopyPageUrl(event){
		if(!prefs.getarchive_enable_ctrl_c || !isCopySafe()){
			return false;
		}
		let element = event.target;
		if(element != null && element.isContentEditable){
			return false;
		}
		if(isTextField(element)){
			return !prefs.getarchive_require_focus && !hasSelectedText(element);
		}
		return true;
	}

	function onKeyDown(event){
		// While the search picker is open, its own listener handles the keys (1-9 and Escape)
		if(event.defaultPrevented || event.isComposing || prefs.getarchive_disable_all_shortcuts || picker != null){
			return;
		}

		let element = event.target;
		let noModifiers = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;

		// Insert pastes the clipboard as a clean URL, Pause pastes it as an archive reference for nl.wikipedia.org
		if(isEditable(element) && noModifiers && ((event.key == "Insert" && prefs.getarchive_key_insert) || (event.key == "Pause" && prefs.getarchive_key_pause))){
			event.preventDefault();
			paste(element, event.key == "Pause");
			return;
		}

		if(keyutils.matchesShortcut("ctrl+c", event)){
			if(canCopyPageUrl(event)){
				event.preventDefault();
				send({ type: "copyPageUrl", close: false });
			}
			return;
		}

		// Typing in a field is never interrupted
		if(isEditable(element)){
			return;
		}

		for(let service of Object.keys(SHORTCUT_PREFS)){
			let pref = SHORTCUT_PREFS[service];
			if(isShown(service) && prefs[pref + "_enabled"] && keyutils.matchesShortcut(prefs[pref], event)){
				event.preventDefault();
				openArchive(service);
				return;
			}
		}

		if(prefs.getarchive_key_linksearch && keyutils.matchesShortcut("alt+l", event)){
			event.preventDefault();
			location.href = services.buildLinkSearchUrl(prefs.getarchive_wiki, location.href);
			return;
		}

		if(!noModifiers || event.repeat || hasSelection(window)){
			return;
		}

		for(let key of Object.keys(SINGLE_KEYS)){
			if(prefs.getarchive_key_services && isShown(SINGLE_KEYS[key]) && keyutils.matchesShortcut(key, event)){
				event.preventDefault();
				send({ type: "openArchive", service: SINGLE_KEYS[key], url: null });
				return;
			}
		}

		if(prefs.getarchive_key_search && keyutils.matchesShortcut("g", event) && !location.hostname.endsWith("feedly.com")){
			event.preventDefault();
			let engines = prefs.getarchive_search_engines_menu;
			if(prefs.getarchive_key_search_choose && engines.length > 1){
				showSearchPicker(engines);
			} else {
				send({ type: "search" });
			}
		} else if(prefs.getarchive_key_close_tab && keyutils.matchesShortcut("x", event)){
			event.preventDefault();
			send({ type: "closeTab" });
		} else if(prefs.getarchive_key_copy_close && keyutils.matchesShortcut("c", event) && services.isArchiveUrl(location.href) && isCopySafe()){
			event.preventDefault();
			send({ type: "copyPageUrl", close: true });
		}
	}

	function answerMessage(message){
		switch(message && message.type){
			case "getPageInfo":
				return getPageInfo();
			case "getSelectionLinks":
				return getSelectionLinks();
			case "getArchiveTodayListing":
				return getArchiveTodayListing();
			case "getLongLink":
				return getLongLink();
			case "copy":
				return copyText(message.text);
			case "paste":
				return pasteInFocusedField(message.reference === true);
		}
		return undefined;
	}

	// Answers with sendResponse: Chrome ignores a returned Promise
	browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
		let answer = answerMessage(message);
		if(answer === undefined){
			return undefined;
		}
		Promise.resolve(answer).then(sendResponse, () => sendResponse(null));
		return true;
	});

	browser.storage.onChanged.addListener((changes, area) => {
		if(area == "local" && Object.keys(changes).some((key) => key in PREFS)){
			loadPrefs();
		}
	});

	document.addEventListener("keydown", onKeyDown, true);
	loadPrefs();
})(globalThis);
