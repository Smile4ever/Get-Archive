"use strict";
const path = require("path");

const ROOT = path.join(__dirname, "..");

const defaults = require("../src/core/defaults.js");
const services = require("../src/core/services.js");
const migrate = require("../src/core/migrate.js");
const keyutils = require("../src/content/keyutils.js");

module.exports = { ROOT, defaults, services, migrate, keyutils };
