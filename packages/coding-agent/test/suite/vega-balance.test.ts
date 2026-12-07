import { afterEach, describe, expect, it, vi } from "vitest";
import { createVegaExtension } from "../../src/extensions/vega/index.ts";
import { createHarness, createTestUiContext } from "./harness.ts";

describe("VEGA wallet footer", () => {
	let harness: Awaited<ReturnType<typeof createHarness>> | undefined;

	afterEach(() => {
		harness?.cleanup();
		harness = undefined;
		vi.restoreAllMocks();
	});

	async function start(respond: (url: string) => Response) {
		const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => respond(String(input)));
		const setStatus = vi.fn();
		harness = await createHarness({ provider: "vega", extensionFactories: [createVegaExtension()] });
		await harness.session.bindExtensions({ uiContext: createTestUiContext({ setStatus }) });
		return { fetch, setStatus };
	}

	it("displays the wallet balance in dollars using the active API key", async () => {
		const { fetch, setStatus } = await start(() => Response.json({ balance: "142.00", balanceRub: 12_000 }));
		await vi.waitFor(() => expect(setStatus).toHaveBeenCalledWith("vega", "vega $142.00"));
		expect(fetch).toHaveBeenCalledExactlyOnceWith(
			"https://api.vega.chat/api/v1/account",
			expect.objectContaining({ headers: expect.objectContaining({ authorization: "Bearer faux-key" }) }),
		);
	});

	it("uses the remaining credits when the account has no balance field", async () => {
		const { setStatus } = await start((url) =>
			url.endsWith("/credits")
				? Response.json({ data: { total_credits: 145, total_usage: 3 } })
				: Response.json({ email: "wallet@example.test" }),
		);
		await vi.waitFor(() => expect(setStatus).toHaveBeenCalledWith("vega", "vega $142.00"));
	});

	it("leaves the balance empty when the server only reports key usage", async () => {
		const { setStatus } = await start(() => Response.json({ data: { usage: 0.92, limit_remaining: null } }));
		await vi.waitFor(() => expect(setStatus).toHaveBeenCalledWith("vega", undefined));
	});
});
