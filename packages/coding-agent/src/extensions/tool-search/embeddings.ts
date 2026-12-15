/**
 * Hybrid ranking for `tool_search`: reciprocal-rank fusion of pi-codemode's BM25 order with embeddings from the
 * OpenRouter-compatible `/embeddings` endpoint on the VEGA or OpenRouter credential. Semantic
 * matches surface tools whose descriptions do not share words with the query.
 *
 * Disabled with `PION_TOOL_SEARCH_EMBEDDINGS=off`. The embedding model is
 * `PION_TOOL_SEARCH_EMBEDDING_MODEL` (default `openai/text-embedding-3-small`). Any failure
 * falls back to plain BM25 (`searchCatalog`), so a missing or broken embeddings endpoint only
 * loses the semantic half.
 */

import { resolveSchemaRef } from "@earendil-works/pi-codemode/declarations";
import { type DiscoveryCatalog, type DiscoveryTool, searchCatalog } from "@earendil-works/pi-codemode/discovery";
import type { ExtensionToolContext } from "../../core/extensions/types.ts";

const EMBEDDING_PROVIDERS = [
	{ provider: "vega", baseUrl: "https://api.vega.chat/api/v1" },
	{ provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" },
] as const;
const DEFAULT_EMBEDDING_MODEL = "openai/text-embedding-3-small";
const EMBEDDING_TIMEOUT_MS = 15_000;
const EMBEDDING_BATCH_SIZE = 128;
const EMBEDDING_DOC_MAX_CHARS = 2_000;
const EMBEDDING_CACHE_MAX = 4_096;
const RERANK_TIMEOUT_MS = 15_000;
/** How many fused candidates the rerank endpoint reorders; its cost is per document. */
const RERANK_CANDIDATES = 20;
/** Reciprocal rank fusion constant: a top-1 result contributes ~1/61 of a rank point. */
const RRF_K = 60;

interface EmbeddingProvider {
	baseUrl: string;
	apiKey: string;
}

interface EmbeddingResponse {
	data?: Array<{ embedding?: number[] }>;
}

interface RerankResponse {
	results?: Array<{ index?: number; relevance_score?: number }>;
}

/** POST /rerank reorders documents for the query; indexes refer to the documents array. */
async function rerankDocuments(
	provider: EmbeddingProvider,
	model: string,
	query: string,
	documents: readonly string[],
): Promise<number[]> {
	const response = await fetch(`${provider.baseUrl}/rerank`, {
		method: "POST",
		headers: { "content-type": "application/json", authorization: `Bearer ${provider.apiKey}` },
		body: JSON.stringify({ model, query, documents: [...documents] }),
		signal: AbortSignal.timeout(RERANK_TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`Rerank request failed: HTTP ${response.status}`);
	const body = (await response.json()) as RerankResponse;
	const results = body.results ?? [];
	const order = new Array<number>(documents.length).fill(Number.MAX_SAFE_INTEGER);
	for (const [position, result] of results.entries()) {
		if (typeof result.index === "number" && result.index >= 0 && result.index < documents.length) {
			order[result.index] = position;
		}
	}
	return order;
}

/** Document vectors are cached across queries; the tool catalog changes rarely within a session. */
const vectorCache = new Map<string, number[]>();

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Schema descriptions and property names, recursively, following local `$ref`s into `root`. */
function schemaText(schema: unknown, root: unknown, parts: string[], seen: Set<unknown>): void {
	if (!isObject(schema)) return;
	if (typeof schema.$ref === "string") {
		const target = resolveSchemaRef(schema.$ref, root);
		if (isObject(target) && !seen.has(target)) {
			seen.add(target);
			schemaText(target, root, parts, seen);
		}
	}
	if (typeof schema.description === "string") parts.push(schema.description);
	if (isObject(schema.properties)) {
		for (const [name, property] of Object.entries(schema.properties)) {
			parts.push(name);
			schemaText(property, root, parts, seen);
		}
	}
	schemaText(schema.items, root, parts, seen);
	for (const key of ["anyOf", "oneOf", "allOf"]) {
		const variants = schema[key];
		if (Array.isArray(variants)) for (const variant of variants) schemaText(variant, root, parts, seen);
	}
}

/** Embedding text of a tool: its name, description, and parameter names and descriptions. */
function docText(tool: DiscoveryTool): string {
	const parts = [tool.description ?? ""];
	schemaText(tool.inputSchema, tool.inputSchema, parts, new Set([tool.inputSchema]));
	return `${tool.name} ${parts.filter((part) => part.trim() !== "").join(" ")}`.slice(0, EMBEDDING_DOC_MAX_CHARS);
}

function cosine(a: readonly number[], b: readonly number[]): number {
	let dot = 0;
	let normA = 0;
	let normB = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		normA += a[i] * a[i];
		normB += b[i] * b[i];
	}
	return normA > 0 && normB > 0 ? dot / Math.sqrt(normA * normB) : 0;
}

async function embedBatch(provider: EmbeddingProvider, model: string, texts: string[]): Promise<number[][]> {
	const vectors: number[][] = [];
	for (let offset = 0; offset < texts.length; offset += EMBEDDING_BATCH_SIZE) {
		const batch = texts.slice(offset, offset + EMBEDDING_BATCH_SIZE);
		const response = await fetch(`${provider.baseUrl}/embeddings`, {
			method: "POST",
			headers: { "content-type": "application/json", authorization: `Bearer ${provider.apiKey}` },
			body: JSON.stringify({ model, input: batch }),
			signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
		});
		if (!response.ok) throw new Error(`Embeddings request failed: HTTP ${response.status}`);
		const body = (await response.json()) as EmbeddingResponse;
		const batchVectors = body.data?.map((entry) => entry.embedding ?? []);
		if (!batchVectors || batchVectors.length !== batch.length || batchVectors.some((v) => v.length === 0)) {
			throw new Error("Embeddings response is missing vectors");
		}
		vectors.push(...batchVectors);
	}
	return vectors;
}

async function resolveEmbeddingProvider(ctx: ExtensionToolContext): Promise<EmbeddingProvider | undefined> {
	for (const { provider, baseUrl } of EMBEDDING_PROVIDERS) {
		const apiKey = await ctx.modelRegistry.getApiKeyForProvider(provider);
		if (apiKey) return { baseUrl, apiKey };
	}
	return undefined;
}

/** Lowercase with characters invalid in script identifiers as `_`, so `dev-radius` matches `dev_radius`. */
function normalizeName(name: string): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9_$]/g, "_");
}

/** Whether the whole query is the tool's name: its full name or a suffix after a `__` separator. */
function isExactNameQuery(query: string, name: string): boolean {
	const normalized = normalizeName(name);
	const exactQuery = normalizeName(query);
	return normalized === exactQuery || normalized.endsWith(`__${exactQuery}`);
}

/**
 * Fuse BM25 ranks with embedding-similarity ranks (reciprocal rank fusion, k=60). Exact
 * tool-name queries keep the BM25 behavior and return that tool first without embedding calls.
 */
async function hybridRank(
	catalog: DiscoveryCatalog,
	query: string,
	limit: number,
	provider: EmbeddingProvider,
	model: string,
): Promise<DiscoveryTool[]> {
	const bm25 = searchCatalog(catalog, query, catalog.tools.length);
	const exact = bm25.find((tool) => isExactNameQuery(query, tool.name));
	if (exact) return bm25.slice(0, limit);

	const texts = catalog.tools.map(docText);
	const missing = new Map<number, string>();
	const vectors: (number[] | undefined)[] = texts.map((text, index) => {
		const cached = vectorCache.get(text);
		if (!cached) missing.set(index, text);
		return cached;
	});
	const pendingIndexes = [...missing.keys()];
	let queryVector: number[];
	if (pendingIndexes.length > 0) {
		const fresh = await embedBatch(provider, model, [query, ...pendingIndexes.map((i) => missing.get(i) ?? "")]);
		queryVector = fresh[0]!;
		pendingIndexes.forEach((docIndex, i) => {
			const vector = fresh[i + 1]!;
			if (vectorCache.size >= EMBEDDING_CACHE_MAX) vectorCache.clear();
			vectorCache.set(texts[docIndex]!, vector);
			vectors[docIndex] = vector;
		});
	} else {
		queryVector = (await embedBatch(provider, model, [query]))[0]!;
	}
	const similarities = catalog.tools.map((tool, index) => ({
		tool,
		similarity: vectors[index] ? cosine(queryVector, vectors[index] as number[]) : 0,
	}));
	const embeddingRank = new Map(
		[...similarities]
			.sort((a, b) => b.similarity - a.similarity)
			.map((entry, rank) => [entry.tool.name, rank] as const),
	);
	const bm25Rank = new Map(bm25.map((tool, rank) => [tool.name, rank] as const));
	return catalog.tools
		.map((tool) => ({
			tool,
			score:
				1 / (RRF_K + (bm25Rank.get(tool.name) ?? catalog.tools.length)) +
				1 / (RRF_K + (embeddingRank.get(tool.name) ?? catalog.tools.length)),
		}))
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((entry) => entry.tool);
}

/**
 * Rank a catalog for `tool_search`. Hybrid when a credential resolves and embeddings are not
 * disabled; otherwise plain BM25 (`searchCatalog`). Any embedding error falls back to BM25.
 */
export async function rankToolSearchHybrid(
	ctx: ExtensionToolContext,
	catalog: DiscoveryCatalog,
	query: string,
	limit: number,
): Promise<DiscoveryTool[]> {
	const bm25Only = (): DiscoveryTool[] => searchCatalog(catalog, query, limit);
	if (process.env.PION_TOOL_SEARCH_EMBEDDINGS === "off" || catalog.tools.length === 0) return bm25Only();
	try {
		const provider = await resolveEmbeddingProvider(ctx);
		if (!provider) return bm25Only();
		const fused = await hybridRank(
			catalog,
			query,
			limit,
			provider,
			process.env.PION_TOOL_SEARCH_EMBEDDING_MODEL ?? DEFAULT_EMBEDDING_MODEL,
		);
		// Optional rerank pass (PION_TOOL_SEARCH_RERANK_MODEL): the /rerank endpoint
		// reorders the fused candidates, and its order is fused with theirs.
		const rerankModel = process.env.PION_TOOL_SEARCH_RERANK_MODEL;
		if (!rerankModel || fused.length <= 1) return fused;
		const candidates = fused.slice(0, RERANK_CANDIDATES);
		const textByName = new Map(catalog.tools.map((tool) => [tool.name, docText(tool)]));
		const order = await rerankDocuments(
			provider,
			rerankModel,
			query,
			candidates.map((tool) => textByName.get(tool.name) ?? tool.name),
		);
		return candidates
			.map((tool, fusedRank) => ({
				tool,
				score: 1 / (RRF_K + fusedRank) + 1 / (RRF_K + order[fusedRank]),
			}))
			.sort((a, b) => b.score - a.score)
			.map((entry) => entry.tool);
	} catch {
		return bm25Only();
	}
}
