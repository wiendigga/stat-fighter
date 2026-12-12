'use strict';
// The one global of the app. index.html loads this file first; every other file adds its own part.
// In Node nothing is global: files are required, and this one is not needed.
//   engine   numerical functions shared by methods (src/engine/)
//   modules  methods that have their own folder (src/methods/<id>/)
globalThis.StatFighter = { engine: {}, modules: {} };
