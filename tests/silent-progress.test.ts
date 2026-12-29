import assert from "node:assert/strict";
import test from "node:test";
import { AssistantMessageComponent, UserMessageComponent } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { loadExtension, makeRow, restoreClocks, shutdown, text, type Harness } from "./indicator-harness.ts";

const thinking = { type: "thinking", thinking: "Private reasoning" };
const progress = { type: "text", text: "Checking the files" };
const call = { type: "toolCall", id: "call-1", name: "read", arguments: { path: "secret.txt" } };
const handoff = { role: "assistant", content: [thinking, progress, call], stopReason: "toolUse" };
const visible = (h: Harness) => h.chat.render(100).map(line => stripTerminalSequences(line).trim()).filter(Boolean);

test("silent progress keeps text as calls stream in and hides thinking, tools and notices", async () => {
	const h = await loadExtension({ mode: "silent", silentProgress: true, thinking: false }, { tui: true, idle: true });
	try {
		const assistant = new AssistantMessageComponent();
		h.chat.children = [new UserMessageComponent("Check files"), assistant];
		assistant.updateContent({ content: [thinking] } as never, true);
		assert.deepEqual(assistant.render(100), []);
		assistant.updateContent({ content: [thinking, progress] } as never, true);
		assert.deepEqual(visible(h), ["Check files", "Checking the files"]);

		const original = structuredClone(handoff);
		assistant.updateContent(handoff as never, true);
		const tool = makeRow(call.name, call.id, call.arguments, h.definitions.get(call.name));
		h.chat.children.push(tool);
		assert.deepEqual(visible(h), ["Check files", "Checking the files"], "text survives the first tool call");
		assistant.updateContent(handoff as never, false);
		tool.setExpanded(true);
		tool.updateResult({ ...text("Private output"), isError: false }, false);
		const answer = new AssistantMessageComponent({ content: [thinking, { type: "text", text: "Done" }] } as never);
		h.chat.children.push(answer);
		assert.deepEqual(visible(h), ["Check files", "Checking the files", "Done"]);

		await h.commands.get("silent")!.handler("off", {});
		const normal = visible(h).join("\n");
		for (const value of ["Private reasoning", "Checking the files", "secret.txt", "Private output", "Done"]) assert.ok(normal.includes(value), normal);
		await h.commands.get("silent")!.handler("on", {});
		assert.deepEqual(visible(h), ["Check files", "Checking the files", "Done"]);
		assert.deepEqual(handoff, original);

		assistant.updateContent({ content: [progress, call, thinking, { type: "text", text: "Still checking" }], stopReason: "length" } as never);
		assert.deepEqual(visible(h), ["Check files", "Checking the files", "Still checking", "Done"]);
		for (const content of [[call], [thinking, call], [call, { type: "text", text: "  " }]]) {
			assistant.updateContent({ content } as never);
			assert.deepEqual(assistant.render(100), [], "no blank row for a handoff without text");
		}
	} finally { shutdown(h); }
});

test("the running light follows the last visible progress message, not the prompt", async () => {
	const h = await loadExtension({ mode: "silent", silentProgress: true }, { tui: true, idle: false });
	const update = (assistant: AssistantMessageComponent, type: string, content: unknown[]) => {
		const message = { role: "assistant", content };
		h.handlers.get("message_update")!({ message, assistantMessageEvent: { type } });
		assistant.updateContent(message as never, true);
	};
	const running = async () => {
		// The animator selects its target at the end of the render pass.
		h.chat.render(100);
		await Promise.resolve();
		return visible(h).map(line => /^━+$/u.test(line) ? "[running]" : line);
	};
	try {
		h.chat.children = [new UserMessageComponent("Check files")];
		assert.deepEqual(await running(), ["Check files", "[running]"]);
		const expected = ["Check files"];
		for (const message of ["Checking the files", "Running tests"]) {
			const assistant = new AssistantMessageComponent();
			h.chat.children.push(assistant);
			const content = [thinking, { type: "text", text: message }];
			update(assistant, "text_delta", content);
			expected.push(message);
			assert.deepEqual(visible(h), expected, "the light steps aside while text streams");
			if (message === "Running tests") {
				content.push(thinking);
				update(assistant, "thinking_start", content);
				for (let frame = 0; frame < 5; frame++) {
					assert.deepEqual(await running(), [...expected, "[running]"],
						"the light stays below the latest text while thinking before its first tool call");
				}
			}
			update(assistant, "toolcall_start", [...content, call]);
			assert.deepEqual(await running(), [...expected, "[running]"]);
		}
		h.chat.children.push(new AssistantMessageComponent({ content: [thinking, call] } as never));
		assert.deepEqual(await running(), [...expected, "[running]"], "a hidden turn cannot take the light");
		h.handlers.get("agent_settled")!({});
		assert.deepEqual(visible(h), expected);
	} finally { shutdown(h); }
});

test("resumed rows follow fresh progress settings across /reload without losing the /silent override", async () => {
	const row = new AssistantMessageComponent(handoff as never, true);
	let h = await loadExtension({ silentProgress: true }, { tui: true, reason: "resume" });
	try {
		h.chat.children = [row];
		const normal = visible(h);
		assert.ok(normal.some(line => line.includes("Thinking")), "the option alone does not enable silent mode");
		await h.commands.get("silent")!.handler("on", {});
		assert.deepEqual(visible(h), ["Checking the files"], "a collapsed thinking label is hidden too");
		for (const config of [{}, { silentProgress: true }, { silentProgress: false }]) {
			h.handlers.get("session_shutdown")!({ reason: "reload" });
			h = await loadExtension(config, { tui: true, reason: "reload" });
			h.chat.children = [row];
			assert.deepEqual(visible(h), config.silentProgress ? ["Checking the files"] : []);
		}
		await h.commands.get("silent")!.handler("off", {});
		assert.deepEqual(visible(h), normal);
	} finally { shutdown(h); }
});

test.after(restoreClocks);
