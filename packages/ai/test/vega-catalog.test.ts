import { afterEach, describe, expect, it, vi } from "vitest";
import { getModelType, type RefreshModelsContext } from "../src/models.ts";
import { vegaProvider } from "../src/providers/vega.ts";
import type { ClassifierModel, ImageModel, Model } from "../src/types.ts";
import { normalizeContext } from "../src/utils/transcript.ts";

const base = {
	context_length: 200_000,
	top_provider: { context_length: 200_000, max_completion_tokens: 64_000 },
	pricing: { prompt: "0.000001", completion: "0.000002" },
};

const chatListing = [
	{
		...base,
		id: "openai/gpt-4.1-mini",
		name: "GPT-4.1 mini",
		supported_parameters: ["tools", "reasoning"],
		architecture: { modality: "text->text", input_modalities: ["text"], output_modalities: ["text"] },
	},
	{
		...base,
		id: "anthropic/claude-sonnet-4",
		supported_parameters: ["tools"],
		architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
		reasoning: { supported_efforts: ["low", "medium", "high"], default_effort: "medium" },
	},
	// The gateway reports no tool support: filtered like the upstream OpenRouter catalog.
	{
		...base,
		id: "vendor/no-tools",
		supported_parameters: ["temperature"],
		architecture: { output_modalities: ["text"] },
	},
	// Keys may serve listings that predate supported_parameters: kept.
	{ ...base, id: "vendor/legacy", architecture: { output_modalities: ["text"] } },
];

const imageListing = [
	{
		...base,
		id: "google/gemini-2.5-flash-image",
		architecture: { input_modalities: ["text"], output_modalities: ["image"] },
	},
];

const decisionListing = [
	{
		...base,
		id: "typesafe/jev-1.14",
		architecture: { input_modalities: ["text"], output_modalities: ["decisions"] },
	},
];

function stubListings(pricingRows: unknown[] = []): void {
	const pricingById = new Map<string, unknown>();
	for (const row of pricingRows) {
		const record = row as { id?: unknown };
		if (typeof record.id === "string") pricingById.set(record.id, row);
	}
	const withPricing = (items: Record<string, unknown>[]) =>
		items.map((item) => ({ ...item, vega_pricing: pricingById.get(item.id as string) ?? null }));
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = String(input);
		if (url.includes("include_pricing=1")) {
			return Response.json({ data: withPricing([...chatListing, ...imageListing, ...decisionListing]) });
		}
		if (url.includes("/pricing")) return Response.json({ data: pricingRows });
		if (url.includes("output_modalities=image")) return Response.json({ data: imageListing });
		if (url.includes("output_modalities=decisions")) return Response.json({ data: decisionListing });
		return Response.json({ data: chatListing });
	});
}

function refreshContext(): RefreshModelsContext {
	return {
		credential: { type: "api_key", key: "sk-apivega-test" },
		publish: async (publication) => {
			publication.update?.();
			return true;
		},
		allowNetwork: true,
		signal: new AbortController().signal,
		baseUrl: "https://api.vega.chat/api/v1",
	};
}

afterEach(() => vi.restoreAllMocks());

describe("vega catalog refresh", () => {
	it("caps MiniMax M4's advertised output and exposes its mandatory reasoning levels", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
			Response.json({
				data:
					String(input).includes("output_modalities=text,image,decisions") || String(input).endsWith("/models")
						? [
								{
									...base,
									id: "minimax/minimax-m4",
									top_provider: { context_length: 1_000_000, max_completion_tokens: 524_288 },
									supported_parameters: ["tools"],
								},
							]
						: [],
			}),
		);
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		expect(provider.getModels()).toEqual([
			expect.objectContaining({
				maxTokens: 262_144,
				contextWindow: 1_000_000,
				reasoning: true,
				thinkingLevelMap: expect.objectContaining({ off: null, medium: "medium" }),
			}),
		]);
	});

	it.each(["stream", "streamSimple"] as const)(
		"caps old catalog entries and explicit limits through %s",
		async (method) => {
			const provider = vegaProvider();
			const model: Model<"openai-completions"> = {
				id: "minimax/MiniMax-M4",
				name: "MiniMax M4",
				provider: "vega",
				api: "openai-completions",
				baseUrl: "https://api.vega.chat/api/v1",
				maxTokens: 524_288,
				contextWindow: 1_000_000,
				input: ["text"],
				reasoning: true,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			};
			const fetch = vi.fn<typeof globalThis.fetch>(
				async () => new Response("data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } }),
			);
			const context = normalizeContext({ messages: [{ role: "user", content: "Hi", timestamp: 0 }] });
			for (const maxTokens of [undefined, 500_000, 8_000]) {
				await provider[method](model, context, { apiKey: "test", fetch, maxTokens }).result();
			}
			const payloads = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
			expect(payloads.map((payload) => payload.max_completion_tokens)).toEqual([262_144, 262_144, 8_000]);
		},
	);

	it("builds chat, image, and classifier models from the three listings", async () => {
		stubListings();
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const models = provider.getAllModels?.() ?? [];
		expect(models.map((model) => model.id)).toEqual([
			"openai/gpt-4.1-mini",
			"anthropic/claude-sonnet-4",
			"vendor/legacy",
			"google/gemini-2.5-flash-image",
			"typesafe/jev-1.14",
		]);
	});

	it("routes anthropic models through the Anthropic Messages endpoint", async () => {
		stubListings();
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const claude = (provider.getAllModels?.() ?? []).find(
			(model): model is Model<"anthropic-messages"> => model.id === "anthropic/claude-sonnet-4",
		);
		expect(claude?.api).toBe("anthropic-messages");
		expect(claude?.baseUrl).toBe("https://api.vega.chat/api");
		expect(claude?.input).toEqual(["text", "image"]);
		// The gateway speaks OpenRouter's reasoning metadata; the effort list becomes the thinking map.
		expect(claude?.thinkingLevelMap).toEqual({
			off: "none",
			minimal: null,
			low: "low",
			medium: "medium",
			high: "high",
			xhigh: null,
			max: null,
		});
	});

	it("keeps OpenRouter semantics on chat completions models", async () => {
		stubListings();
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const gpt = (provider.getAllModels?.() ?? []).find(
			(model): model is Model<"openai-completions"> => model.id === "openai/gpt-4.1-mini",
		);
		expect(gpt?.api).toBe("openai-completions");
		expect(gpt?.baseUrl).toBe("https://api.vega.chat/api/v1");
		expect(gpt?.reasoning).toBe(true);
		expect(gpt?.compat?.thinkingFormat).toBe("openrouter");
		expect(gpt?.compat?.sessionAffinityFormat).toBe("openrouter");
	});

	it("lists image and classifier models from their listings", async () => {
		stubListings();
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const image = (provider.getAllModels?.() ?? []).find(
			(model): model is ImageModel<"openrouter-images"> => model.id === "google/gemini-2.5-flash-image",
		);
		expect(image?.type).toBe("image");
		expect(image?.api).toBe("openrouter-images");
		const classifier = (provider.getAllModels?.() ?? []).find(
			(model): model is ClassifierModel<"typesafe-system-one"> => model.id === "typesafe/jev-1.14",
		);
		expect(classifier?.type).toBe("classifier");
		expect(classifier?.api).toBe("typesafe-system-one");
	});

	it("keeps a multi-output model in the chat catalog alongside its image entry", async () => {
		const auto = {
			...base,
			id: "openrouter/auto",
			name: "Auto Router",
			supported_parameters: ["tools"],
			architecture: {
				modality: "text+image->text+image",
				input_modalities: ["text", "image"],
				output_modalities: ["text", "image"],
			},
		};
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes("output_modalities=image")) return Response.json({ data: [auto] });
			if (url.includes("output_modalities=decisions")) return Response.json({ data: [] });
			return Response.json({ data: [auto] });
		});
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const models = provider.getAllModels?.() ?? [];
		expect(models.find((model) => model.id === "openrouter/auto" && getModelType(model) === "chat")).toMatchObject({
			type: "chat",
			id: "openrouter/auto",
			input: ["text", "image"],
		});
		expect(models.find((model) => model.id === "openrouter/auto" && getModelType(model) === "image")).toMatchObject({
			type: "image",
			id: "openrouter/auto",
			output: ["text", "image"],
		});
	});

	it("merges vega_pricing RUB and USD prices from the combined catalog", async () => {
		stubListings([
			{
				id: "openai/gpt-4.1-mini",
				prompt_rub_per_1m: 90,
				completion_rub_per_1m: 180,
				input_cache_read_rub_per_1m: 9,
				input_cache_write_rub_per_1m: null,
				prompt_usd_per_1m: 1.2,
				completion_usd_per_1m: 2.4,
				input_cache_read_usd_per_1m: 0.12,
				input_cache_write_usd_per_1m: null,
			},
		]);
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const gpt = (provider.getAllModels?.() ?? []).find(
			(model): model is Model<"openai-completions"> => model.id === "openai/gpt-4.1-mini",
		);
		// /models base prices are $1/$2 per 1M; vega_pricing carries the VEGA markup.
		expect(gpt?.cost).toMatchObject({
			input: 1.2,
			output: 2.4,
			cacheRead: 0.12,
			inputRub: 90,
			outputRub: 180,
			cacheReadRub: 9,
		});
		expect(gpt?.cost.cacheWriteRub).toBeUndefined();
		// Models without a tariff keep their /models prices.
		const legacy = (provider.getAllModels?.() ?? []).find((model) => model.id === "vendor/legacy");
		expect(legacy?.cost).toMatchObject({ input: 1, output: 2 });
		expect(legacy?.cost.outputRub).toBeUndefined();
	});

	it("falls back to the separate listings and /pricing when include_pricing is unsupported", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes("include_pricing=1")) return new Response("", { status: 404 });
			if (url.includes("/pricing")) {
				return Response.json({
					data: [{ id: "openai/gpt-4.1-mini", prompt_rub_per_1m: 90, completion_rub_per_1m: 180 }],
				});
			}
			if (url.includes("output_modalities=image")) return Response.json({ data: imageListing });
			if (url.includes("output_modalities=decisions")) return Response.json({ data: decisionListing });
			return Response.json({ data: chatListing });
		});
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const gpt = (provider.getAllModels?.() ?? []).find(
			(model): model is Model<"openai-completions"> => model.id === "openai/gpt-4.1-mini",
		);
		expect(gpt?.cost).toMatchObject({ input: 1, output: 2, inputRub: 90 });
	});

	it("still lists chat models when the fallback's extra listings and /pricing fail", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes("include_pricing=1")) return new Response("", { status: 404 });
			if (url.includes("/pricing") || url.includes("output_modalities=")) return new Response("", { status: 500 });
			return Response.json({ data: chatListing });
		});
		const provider = vegaProvider();
		await provider.refreshModels?.(refreshContext());
		const models = provider.getAllModels?.() ?? [];
		expect(models.map((model) => model.id)).toEqual([
			"openai/gpt-4.1-mini",
			"anthropic/claude-sonnet-4",
			"vendor/legacy",
		]);
		expect(models[0]?.cost).toMatchObject({ input: 1, output: 2 });
	});
});
