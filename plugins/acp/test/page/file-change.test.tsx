// The file-change card on a page stand-in (`/v1/testing/page`): a change's path is the caption, and the lines it
// removed and added are marked, whole, without the unchanged part.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { FileChange } from "../../acp/types.ts";
import { Change } from "../../ui/file-change.tsx";

const CHANGE: FileChange = {
	path: "src/app.ts",
	before: "const one = 1;\nconst two = 2;\nconst three = 3;",
	after: "const one = 1;\nconst TWO = 2;\nconst three = 3;",
};

let page: PageStandIns | undefined;

describe("Change", () => {
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("shows the path and only the lines that differ", async () => {
		page = await pageStandIns({}, context);
		page.render(<Change change={CHANGE} />);
		await waitFor(() => page?.screen.getByText("src/app.ts"));
		assert.match(page.screen.getByText("src/app.ts").textContent ?? "", /^src\/app\.ts$/);
		assert.equal(page.screen.getByText("const two = 2;").closest("del")?.tagName, "DEL");
		assert.equal(page.screen.getByText("const TWO = 2;").closest("ins")?.tagName, "INS");
		assert.equal(page.screen.queryByText("const one = 1;"), null);
		assert.equal(page.screen.queryByText("const three = 3;"), null);
	});

	it("shows a change with no lines to show", async () => {
		page = await pageStandIns({}, context);
		page.render(<Change change={{ path: "a.txt", before: "", after: "" }} />);
		await waitFor(() => page?.screen.getByText("a.txt"));
		assert.equal(page.screen.queryAllByRole("list").length, 0);
	});
});
