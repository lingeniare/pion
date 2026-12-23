import { anthropicMessagesApi } from "../api/anthropic-messages.lazy.ts";
import { openAICompletionsApi } from "../api/openai-completions.lazy.ts";
import { openrouterImagesApi } from "../api/openrouter-images.lazy.ts";
import { typesafeSystemOneApi } from "../api/typesafe-system-one.lazy.ts";
import { envApiKeyAuth, lazyOAuth } from "../auth/helpers.ts";
import { loadVegaOAuth } from "../auth/oauth/load.ts";
import { createProvider, type Provider, type RefreshModelsContext } from "../models.ts";
import type { Api, ClassifierModel, ImageModel, Model, ModelCost, ProviderStreams, StreamOptions } from "../types.ts";
import {
	getOpenRouterThinkingLevelMap,
	type OpenRouterModel,
	type OpenRouterReasoningMetadata,
	openRouterCost,
} from "./openrouter-api.ts";

const VEGA_BASE_URL = "https://api.vega.chat/api/v1";
const VEGA_MODELS_TIMEOUT_MS = 15_000;
const VEGA_PRICING_PAGE_SIZE = 200;
const VEGA_MODELS_QUERY = "?include_pricing=1&output_modalities=text,image,decisions";
const MINIMAX_M4_MAX_TOKENS = 262_144;

function isMiniMaxM4(id: string): boolean {
	return /^(?:~?minimax\/)?minimax-m4(?::|$)/i.test(id);
}

function withVegaOutputLimit<T extends StreamOptions>(model: Model<Api>, options: T | undefined): T | undefined {
	if (!isMiniMaxM4(model.id)) return options;
	// Cached catalogs and caller overrides can still carry the gateway's higher advertised limit.
	const maxTokens = Math.min(options?.maxTokens ?? model.maxTokens, MINIMAX_M4_MAX_TOKENS);
	return options?.maxTokens === maxTokens ? options : ({ ...options, maxTokens } as T);
}

function vegaCompletions(): ProviderStreams {
	const streams = openAICompletionsApi();
	return {
		...streams,
		stream: (model, context, options) => streams.stream(model, context, withVegaOutputLimit(model, options)),
		streamSimple: (model, context, options) =>
			streams.streamSimple(model, context, withVegaOutputLimit(model, options)),
	};
}

/** VEGA is an OpenRouter-compatible gateway, so `/models` uses the OpenRouter shape. */
type VegaModelListItem = OpenRouterModel & {
	name?: string;
	supported_parameters?: string[];
	architecture?: { modality?: string; input_modalities?: string[]; output_modalities?: string[] };
	reasoning?: OpenRouterReasoningMetadata;
	/** VEGA client tariff from `include_pricing=1`; `null` when the model has no local tariff. */
	vega_pricing?: unknown;
};

type VegaChatModel = Model<"openai-completions"> | Model<"anthropic-messages">;
type VegaCatalogModel = VegaChatModel | ImageModel<"openrouter-images"> | ClassifierModel<"typesafe-system-one">;

/** VEGA prices embedded as `vega_pricing` in `GET /models?include_pricing=1`, with markup, in RUB and USD. */
interface VegaPricingRow {
	prompt_rub_per_1m?: unknown;
	completion_rub_per_1m?: unknown;
	image_rub_per_1m?: unknown;
	input_cache_read_rub_per_1m?: unknown;
	input_cache_write_rub_per_1m?: unknown;
	prompt_usd_per_1m?: unknown;
	completion_usd_per_1m?: unknown;
	image_usd_per_1m?: unknown;
	input_cache_read_usd_per_1m?: unknown;
	input_cache_write_usd_per_1m?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/**
 * Keep chat models that can output text: VEGA app keys already restrict the
 * listing to text-capable models, and the same rule is applied client-side so
 * plain dashboard keys also surface text-capable models only. A model that can
 * output both text and images (such as `openrouter/auto`) stays in both the chat
 * and image catalogs.
 */
function isVegaTextModel(model: VegaModelListItem): boolean {
	const output = model.architecture?.output_modalities;
	if (Array.isArray(output) && output.length > 0) return output.includes("text");
	const modality = model.architecture?.modality;
	if (typeof modality === "string" && modality.includes("->")) {
		const outputModalities = modality.split("->").pop()?.split("+");
		return outputModalities?.includes("text") ?? false;
	}
	return true;
}

/**
 * Tool calling is required for a coding agent: when the listing reports
 * `supported_parameters`, entries without "tools" are skipped like the upstream
 * OpenRouter catalog does. A missing field keeps the model — VEGA keys may serve a
 * whitelist that predates the parameter.
 */
function isVegaToolModel(model: VegaModelListItem): boolean {
	const params = model.supported_parameters;
	return !Array.isArray(params) || params.includes("tools");
}

function modalities(values: string[] | undefined): ("text" | "image")[] {
	return Array.from(
		new Set((values ?? []).filter((value): value is "text" | "image" => value === "text" || value === "image")),
	);
}

function vegaModelInput(architecture: VegaModelListItem["architecture"]): ("text" | "image")[] {
	const input = new Set(modalities(architecture?.input_modalities));
	if (input.size === 0) {
		input.add("text");
		if (architecture?.modality?.split("->")[0]?.includes("image")) input.add("image");
	}
	return [...input];
}

/** `anthropic/` ids go through VEGA's Anthropic Messages endpoint, like OpenRouter's. */
function isVegaAnthropicModel(model: VegaModelListItem): boolean {
	return /^~?anthropic\//.test(model.id) && !model.id.endsWith(":batch");
}

function vegaSharedFields(model: VegaModelListItem) {
	const isM4 = isMiniMaxM4(model.id);
	// M4 always reasons. The gateway can omit the effort metadata, which otherwise leaves the backend's max effort in use.
	const thinkingLevelMap = getOpenRouterThinkingLevelMap(
		isM4
			? { supported_efforts: ["low", "medium", "high", "xhigh", "max"], ...model.reasoning, mandatory: true }
			: model.reasoning,
	);
	const maxTokens = model.top_provider?.max_completion_tokens || 4096;
	return {
		id: model.id,
		name: model.name ?? model.id,
		provider: "vega",
		reasoning: isM4 || (model.supported_parameters?.includes("reasoning") ?? false),
		input: vegaModelInput(model.architecture),
		cost: openRouterCost(model.pricing),
		contextWindow: model.top_provider?.context_length || model.context_length || 4096,
		maxTokens: isM4 ? Math.min(maxTokens, MINIMAX_M4_MAX_TOKENS) : maxTokens,
		...(thinkingLevelMap ? { thinkingLevelMap } : {}),
	};
}

function toVegaCompletionsModel(model: VegaModelListItem, baseUrl: string): Model<"openai-completions"> {
	return {
		type: "chat",
		...vegaSharedFields(model),
		api: "openai-completions",
		baseUrl,
		compat: {
			thinkingFormat: "openrouter",
			sendSessionAffinityHeaders: true,
			sessionAffinityFormat: "openrouter",
			supportsDeveloperRole: model.id.startsWith("anthropic/") || model.id.startsWith("openai/"),
		},
	};
}

/**
 * The Anthropic SDK appends `/v1/messages` to the base URL, so the Anthropic
 * endpoint of an OpenRouter-compatible gateway is its base without the `/v1`
 * (`https://api.vega.chat/api` for the default endpoint).
 */
function vegaAnthropicBaseUrl(baseUrl: string): string {
	return baseUrl.replace(/\/v1\/?$/, "") || baseUrl;
}

function toVegaAnthropicModel(model: VegaModelListItem, baseUrl: string): Model<"anthropic-messages"> {
	return {
		type: "chat",
		...vegaSharedFields(model),
		api: "anthropic-messages",
		baseUrl: vegaAnthropicBaseUrl(baseUrl),
		compat: {
			sendSessionAffinityHeaders: true,
			sessionAffinityFormat: "openrouter",
		},
	};
}

function toVegaImageModel(model: VegaModelListItem, baseUrl: string): ImageModel<"openrouter-images"> {
	const input = modalities(model.architecture?.input_modalities);
	return {
		type: "image",
		id: model.id,
		name: model.name ?? model.id,
		api: "openrouter-images",
		provider: "vega",
		baseUrl,
		input: input.length > 0 ? input : ["text"],
		output: modalities(model.architecture?.output_modalities),
		cost: openRouterCost(model.pricing),
	};
}

function toVegaClassifierModel(model: VegaModelListItem, baseUrl: string): ClassifierModel<"typesafe-system-one"> {
	return {
		type: "classifier",
		id: model.id,
		name: model.name ?? model.id,
		api: "typesafe-system-one",
		provider: "vega",
		baseUrl,
		input: modalities(model.architecture?.input_modalities),
		cost: openRouterCost(model.pricing),
		contextWindow: model.top_provider?.context_length || model.context_length || 4096,
		// OpenRouter-compatible gateways answer TypeSafe `assets` with 200 but drop the images.
		compat: { imageInput: "state-image-urls", sendImageOptInHeader: false },
	};
}

async function fetchVegaModelList(
	baseUrl: string,
	key: string,
	signal: AbortSignal,
	query: string,
): Promise<unknown[]> {
	const response = await fetch(`${baseUrl}/models${query}`, {
		headers: { accept: "application/json", authorization: `Bearer ${key}` },
		signal,
	});
	if (!response.ok) throw new Error(`VEGA model list request failed: ${response.status}`);
	const body = asRecord(await response.json());
	if (!Array.isArray(body?.data)) throw new Error("Invalid VEGA model list response");
	return body.data;
}

function vegaPrice(value: unknown): number | undefined {
	const price = typeof value === "string" ? Number(value) : value;
	return typeof price === "number" && Number.isFinite(price) && price >= 0 ? price : undefined;
}

/**
 * Merge a `vega_pricing` row into a catalog cost. USD fields replace the `/models`
 * rates (they carry the VEGA markup); RUB fields are display-only. A missing
 * field keeps the `/models` value, so a partial row never zeroes a price.
 */
function withVegaPricing(cost: ModelCost, row: VegaPricingRow): ModelCost {
	const inputUsd = vegaPrice(row.prompt_usd_per_1m);
	const outputUsd = vegaPrice(row.completion_usd_per_1m);
	const imageUsd = vegaPrice(row.image_usd_per_1m);
	const cacheReadUsd = vegaPrice(row.input_cache_read_usd_per_1m);
	const cacheWriteUsd = vegaPrice(row.input_cache_write_usd_per_1m);
	const inputRub = vegaPrice(row.prompt_rub_per_1m);
	const outputRub = vegaPrice(row.completion_rub_per_1m);
	const imageRub = vegaPrice(row.image_rub_per_1m);
	const cacheReadRub = vegaPrice(row.input_cache_read_rub_per_1m);
	const cacheWriteRub = vegaPrice(row.input_cache_write_rub_per_1m);
	if (
		inputUsd === undefined &&
		outputUsd === undefined &&
		imageUsd === undefined &&
		cacheReadUsd === undefined &&
		cacheWriteUsd === undefined &&
		inputRub === undefined &&
		outputRub === undefined &&
		imageRub === undefined &&
		cacheReadRub === undefined &&
		cacheWriteRub === undefined
	) {
		return cost;
	}
	return {
		...cost,
		...(inputUsd !== undefined ? { input: inputUsd } : {}),
		...(outputUsd !== undefined ? { output: outputUsd } : {}),
		...(cacheReadUsd !== undefined ? { cacheRead: cacheReadUsd } : {}),
		...(cacheWriteUsd !== undefined ? { cacheWrite: cacheWriteUsd } : {}),
		...(imageUsd !== undefined ? { imageOutput: imageUsd } : {}),
		...(inputRub !== undefined ? { inputRub } : {}),
		...(outputRub !== undefined ? { outputRub } : {}),
		...(cacheReadRub !== undefined ? { cacheReadRub } : {}),
		...(cacheWriteRub !== undefined ? { cacheWriteRub } : {}),
		...(imageRub !== undefined ? { imageOutputRub: imageRub } : {}),
	};
}

/**
 * Legacy fallback: fetch every `GET /pricing` page for keys/gateways whose
 * `/models` ignores `include_pricing`. Best-effort: failure keeps `/models` prices.
 */
async function fetchVegaPricing(
	baseUrl: string,
	key: string,
	signal: AbortSignal,
): Promise<Map<string, VegaPricingRow>> {
	const pricing = new Map<string, VegaPricingRow>();
	try {
		for (let page = 1; ; page++) {
			const response = await fetch(`${baseUrl}/pricing?limit=${VEGA_PRICING_PAGE_SIZE}&page=${page}`, {
				headers: { accept: "application/json", authorization: `Bearer ${key}` },
				signal,
			});
			if (!response.ok) return new Map();
			const body = asRecord(await response.json());
			const rows = body?.data;
			if (!Array.isArray(rows)) return new Map();
			for (const entry of rows) {
				const row = asRecord(entry);
				if (row && typeof row.id === "string") pricing.set(row.id, row as VegaPricingRow);
			}
			if (rows.length < VEGA_PRICING_PAGE_SIZE) return pricing;
		}
	} catch {
		return new Map();
	}
}

function applyVegaPricing<T extends VegaCatalogModel>(models: T[], pricing: Map<string, VegaPricingRow>): T[] {
	if (pricing.size === 0) return models;
	return models.map((model) => {
		const row = pricing.get(model.id);
		return row ? ({ ...model, cost: withVegaPricing(model.cost, row) } as T) : model;
	});
}

/**
 * Fetch the key's models and client prices in one request:
 * `GET /models?include_pricing=1&output_modalities=text,image,decisions`.
 * VEGA restricts the response to the key's app scope (empty app list = every
 * text+image model) and embeds `vega_pricing` in each row. If a gateway
 * predates `include_pricing`, fall back to the three listings plus `GET /pricing`.
 */
async function fetchVegaModels(context: RefreshModelsContext): Promise<readonly VegaCatalogModel[]> {
	const key = context.credential?.type === "oauth" ? context.credential.access : context.credential?.key;
	if (!key) throw new Error("VEGA model list requires a credential");
	const baseUrl = (context.baseUrl ?? VEGA_BASE_URL).replace(/\/+$/, "");
	const signal = AbortSignal.any([context.signal, AbortSignal.timeout(VEGA_MODELS_TIMEOUT_MS)]);

	const combined = await fetchVegaModelList(baseUrl, key, signal, VEGA_MODELS_QUERY).catch(() => undefined);
	let listed: unknown[];
	let imageListed: unknown[];
	let decisionListed: unknown[];
	let pricing = new Map<string, VegaPricingRow>();
	if (combined) {
		listed = [];
		imageListed = [];
		decisionListed = [];
		for (const entry of combined) {
			const item = entry as VegaModelListItem;
			if (typeof item.id !== "string") continue;
			const output = item.architecture?.output_modalities ?? [];
			if (output.length === 0 || output.includes("text")) listed.push(entry);
			if (output.includes("image")) imageListed.push(entry);
			if (output.includes("decisions")) decisionListed.push(entry);
			const row = asRecord(item.vega_pricing);
			if (row) pricing.set(item.id, row as VegaPricingRow);
		}
	} else {
		const [chatRows, imageRows, decisionRows, priceRows] = await Promise.all([
			fetchVegaModelList(baseUrl, key, signal, ""),
			fetchVegaModelList(baseUrl, key, signal, "?output_modalities=image").catch(() => []),
			fetchVegaModelList(baseUrl, key, signal, "?output_modalities=decisions").catch(() => []),
			fetchVegaPricing(baseUrl, key, signal),
		]);
		listed = chatRows;
		imageListed = imageRows;
		decisionListed = decisionRows;
		pricing = priceRows;
	}

	const images: ImageModel<"openrouter-images">[] = [];
	for (const entry of imageListed) {
		const item = entry as VegaModelListItem;
		if (typeof item.id !== "string" || images.some((existing) => existing.id === item.id)) continue;
		const output = modalities(item.architecture?.output_modalities);
		if (!output.includes("image")) continue;
		images.push(toVegaImageModel(item, baseUrl));
	}

	const classifiers: ClassifierModel<"typesafe-system-one">[] = [];
	for (const entry of decisionListed) {
		const item = entry as VegaModelListItem;
		if (typeof item.id !== "string" || classifiers.some((existing) => existing.id === item.id)) continue;
		if (!item.architecture?.output_modalities?.includes("decisions")) continue;
		classifiers.push(toVegaClassifierModel(item, baseUrl));
	}

	const chat = listed.flatMap((entry: unknown): VegaChatModel[] => {
		const item = entry as VegaModelListItem;
		if (typeof item.id !== "string" || !isVegaTextModel(item) || !isVegaToolModel(item)) return [];
		return [isVegaAnthropicModel(item) ? toVegaAnthropicModel(item, baseUrl) : toVegaCompletionsModel(item, baseUrl)];
	});
	return applyVegaPricing([...chat, ...images, ...classifiers], pricing);
}

/** VEGA gateway provider with a persisted, dynamically refreshed model catalog. */
export function vegaProvider(): Provider<"anthropic-messages" | "openai-completions"> {
	return createProvider<"anthropic-messages" | "openai-completions">({
		id: "vega",
		name: "VEGA",
		baseUrl: VEGA_BASE_URL,
		auth: {
			apiKey: envApiKeyAuth("VEGA API key", ["VEGA_API_KEY"]),
			oauth: lazyOAuth({ name: "VEGA", loginLabel: "Sign in with VEGA", load: loadVegaOAuth }),
		},
		models: [],
		fetchModels: fetchVegaModels,
		api: {
			"anthropic-messages": anthropicMessagesApi(),
			"openai-completions": vegaCompletions(),
		},
		images: { "openrouter-images": openrouterImagesApi() },
		// VEGA serves TypeSafe's System One protocol at /api/v1/systemone like OpenRouter.
		classifiers: { "typesafe-system-one": typesafeSystemOneApi() },
	});
}
