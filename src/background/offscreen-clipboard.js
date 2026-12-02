// Chrome only: the service worker has no clipboard. An offscreen document (offscreen.html) copies and reads it.
(function(root){
	"use strict";

	const GetArchive = root.GetArchive = root.GetArchive || {};

	let queue = Promise.resolve();

	// Requests run one after another: each one opens the offscreen document and closes it again
	function request(message){
		// Without the permission "offscreen" (the repository loaded in Chrome without a build) the page copies
		if(chrome.offscreen == null) return Promise.resolve(null);
		let next = queue.then(async () => {
			try {
				await chrome.offscreen.createDocument({
					url: "offscreen.html",
					reasons: ["CLIPBOARD"],
					justification: "Copy the URL of an archived page, and read the clipboard to paste a URL in a text field"
				});
			} catch(error){
				// It is still open, for example when the service worker stopped during a request
			}
			try {
				return await chrome.runtime.sendMessage(Object.assign({ target: "offscreen" }, message));
			} finally {
				await Promise.resolve(chrome.offscreen.closeDocument()).catch(() => {});
			}
		});
		queue = next.catch(() => {});
		return next.catch(() => null);
	}

	GetArchive.offscreenClipboard = {
		copy: (text) => request({ type: "copy", text: text }).then((answer) => answer === true),
		paste: () => request({ type: "paste" }).then((text) => typeof text == "string" ? text : null)
	};
})(globalThis);
