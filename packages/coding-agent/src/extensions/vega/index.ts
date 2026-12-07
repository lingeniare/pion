/**
 * The VEGA balance status: shows the API key's wallet balance in the footer
 * while a VEGA model is selected. Refreshes on session start, model switch, and
 * after each agent turn, so the number tracks spending during a session.
 */

import type { ExtensionContext, ExtensionFactory } from "../../core/extensions/types.ts";

const VEGA_API_URL = "https://api.vega.chat/api/v1";
const VEGA_STATUS_KEY = "vega";
const VEGA_REQUEST_TIMEOUT_MS = 5_000;
const VEGA_MIN_REFRESH_INTERVAL_MS = 10_000;

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

async function fetchVegaBalance(apiKey: string, signal: AbortSignal): Promise<string | undefined> {
	const request = { headers: { accept: "application/json", authorization: `Bearer ${apiKey}` }, signal };
	const account = await fetch(`${VEGA_API_URL}/account`, request);
	if (account.status === 401 || account.status === 403) return undefined;
	if (account.ok) {
		const balance = asRecord(await account.json())?.balance;
		const dollars = typeof balance === "string" && balance.trim() ? Number(balance) : balance;
		if (typeof dollars === "number" && Number.isFinite(dollars)) return `vega $${dollars.toFixed(2)}`;
	}
	const credits = await fetch(`${VEGA_API_URL}/credits`, request);
	if (!credits.ok) return undefined;
	const data = asRecord(asRecord(await credits.json())?.data);
	const total = data?.total_credits;
	const used = data?.total_usage;
	if (typeof total !== "number" || typeof used !== "number") return undefined;
	const remaining = total - used;
	return Number.isFinite(remaining) ? `vega $${remaining.toFixed(2)}` : undefined;
}

export function createVegaExtension(): ExtensionFactory {
	return (pi) => {
		let lastRefresh = 0;
		let pending: AbortController | undefined;

		const refresh = (ctx: ExtensionContext, force: boolean): void => {
			if (!ctx.hasUI || ctx.model?.provider !== "vega") {
				pending?.abort();
				pending = undefined;
				ctx.ui.setStatus(VEGA_STATUS_KEY, undefined);
				return;
			}
			if (!force && Date.now() - lastRefresh < VEGA_MIN_REFRESH_INTERVAL_MS) return;
			lastRefresh = Date.now();
			pending?.abort();
			pending = new AbortController();
			const timeout = AbortSignal.timeout(VEGA_REQUEST_TIMEOUT_MS);
			const signal = AbortSignal.any(ctx.signal ? [pending.signal, timeout, ctx.signal] : [pending.signal, timeout]);
			void ctx.modelRegistry
				.getApiKeyForProvider("vega")
				.then((apiKey) => (apiKey ? fetchVegaBalance(apiKey, signal) : undefined))
				.catch(() => undefined)
				.then((text) => {
					if (!signal.aborted) ctx.ui.setStatus(VEGA_STATUS_KEY, text);
				});
		};

		pi.on("session_start", (_event, ctx) => refresh(ctx, true));
		pi.on("model_select", (_event, ctx) => refresh(ctx, true));
		pi.on("agent_end", (_event, ctx) => refresh(ctx, false));
	};
}

export default createVegaExtension();
