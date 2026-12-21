import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CONFIG, mergeConfig } from "../extensions/compact-tools-config.ts";

test("silent intermediate text is opt-in and merges independently of the mode", (t) => {
	assert.equal(DEFAULT_CONFIG.silentProgress, false);
	const global = mergeConfig(DEFAULT_CONFIG, { silentProgress: true }, "global");
	assert.equal(global.mode, "normal");
	const project = mergeConfig(global, { mode: "silent" }, "project");
	assert.equal(project.silentProgress, true);
	assert.equal(mergeConfig(project, { silentProgress: false }, "project").silentProgress, false);
	const warning = t.mock.method(console, "error", () => {});
	assert.equal(mergeConfig(project, { silentProgress: "false" }, "project").silentProgress, true);
	assert.match(warning.mock.calls[0]!.arguments[0], /silentProgress must be true or false/);
});

test("native UI switches default to upstream behavior and merge independently", () => {
	assert.equal(DEFAULT_CONFIG.thinking, true);
	assert.equal(DEFAULT_CONFIG.working, true);
	const global = mergeConfig(DEFAULT_CONFIG, { thinking: false, working: false }, "global");
	assert.equal(global.thinking, false);
	assert.equal(global.working, false);
	const project = mergeConfig(global, { working: true }, "project");
	assert.equal(project.thinking, false);
	assert.equal(project.working, true);
	assert.deepEqual(mergeConfig(project, {}, "project"), project);
});

test("invalid native UI switches warn and preserve previous booleans", (t) => {
	const warning = t.mock.method(console, "error", () => {});
	const base = mergeConfig(DEFAULT_CONFIG, { thinking: false, working: false }, "global");
	for (const invalid of [null, "false", 0, [], {}]) {
		const result = mergeConfig(base, { thinking: invalid, working: invalid }, "project");
		assert.equal(result.thinking, false);
		assert.equal(result.working, false);
	}
	assert.equal(warning.mock.calls.length, 10);
});
