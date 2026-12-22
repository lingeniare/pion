import type { Api, Model, Provider } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthStorage } from "../../../src/core/auth-storage.ts";
import { defaultModelPerProvider } from "../../../src/core/model-resolver.ts";
import { ModelRuntime } from "../../../src/core/model-runtime.ts";
import { InteractiveMode } from "../../../src/modes/interactive/interactive-mode.ts";
import { createHarness, type Harness } from "../harness.ts";

const complete = Reflect.get(InteractiveMode.prototype, "completeProviderAuthentication") as (
	this: object,
	providerId: string,
	providerName: string,
	authType: "oauth" | "api_key",
	previousModel: Model<Api>,
) => Promise<void>;

const dynamicModel: Model<"openai-completions"> = {
	id: "dynamic",
	name: "Dynamic",
	api: "openai-completions",
	provider: "stalled-login",
	baseUrl: "https://example.test/v1",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1000,
	maxTokens: 100,
};

describe("issues #7027 and #7113 credential refresh hang", () => {
	let harness: Harness | undefined;

	afterEach(() => {
		vi.useRealTimers();
		harness?.cleanup();
		harness = undefined;
		vi.restoreAllMocks();
	});

	it("does not hold login behind an older stalled network catalog refresh", async () => {
		let markNetworkStarted: (() => void) | undefined;
		const networkStarted = new Promise<void>((resolve) => {
			markNetworkStarted = resolve;
		});
		const provider: Provider<"openai-completions"> = {
			id: "stalled-login",
			name: "Stalled Login",
			auth: {
				apiKey: {
					name: "API key",
					login: async () => ({ type: "api_key", key: "secret" }),
					check: async ({ credential }) =>
						credential?.key ? { type: "api_key", source: "stored key" } : undefined,
					resolve: async ({ credential }) => ({
						auth: { apiKey: credential?.key ?? "ambient-key" },
						source: credential?.key ? "stored key" : "ambient key",
					}),
				},
			},
			getModels: () => [dynamicModel],
			refreshModels: async ({ allowNetwork }) => {
				if (!allowNetwork) return;
				markNetworkStarted?.();
				await new Promise<void>(() => {});
			},
			stream: () => {
				throw new Error("unused");
			},
			streamSimple: () => {
				throw new Error("unused");
			},
		};
		const credentials = AuthStorage.inMemory();
		const runtime = await ModelRuntime.create({ credentials, modelsPath: null, allowModelNetwork: false });
		runtime.registerNativeProvider(provider);
		await runtime.refresh({ allowNetwork: false, providers: [provider.id] });

		const stalledRefresh = runtime.refresh({ allowNetwork: true, providers: [provider.id] });
		await networkStarted;
		await expect(
			runtime.login(provider.id, "api_key", { prompt: async () => "unused", notify: () => {} }),
		).resolves.toEqual({ type: "api_key", key: "secret" });

		expect(runtime.getAvailableSnapshot().map((model) => model.id)).toContain(dynamicModel.id);
		expect(await credentials.read(provider.id)).toEqual({ type: "api_key", key: "secret" });
		await expect(stalledRefresh).resolves.toMatchObject({ aborted: false });
	});

	it("completes interactive login before its bounded background refresh", async () => {
		harness = await createHarness();
		vi.useFakeTimers();
		const runtime = harness.session.modelRuntime;
		vi.spyOn(runtime, "refresh").mockImplementation(
			(options) =>
				new Promise((resolve) => {
					options?.signal?.addEventListener("abort", () => resolve({ aborted: true, errors: new Map() }), {
						once: true,
					});
				}),
		);
		const showWarning = vi.fn();
		const context = {
			session: harness.session,
			updateAvailableProviderCount: vi.fn(),
			footer: { invalidate: vi.fn() },
			updateEditorBorderColor: vi.fn(),
			showStatus: vi.fn(),
			showError: vi.fn(),
			showWarning,
			maybeWarnAboutAnthropicSubscriptionAuth: vi.fn(),
			ui: { requestRender: vi.fn() },
		};
		await complete.call(context, dynamicModel.provider, "Stalled Login", "api_key", harness.getModel());
		expect(runtime.refresh).toHaveBeenCalledWith({
			providers: [dynamicModel.provider],
			signal: expect.any(AbortSignal),
		});
		expect(showWarning).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(15_000);
		expect(showWarning).toHaveBeenCalledWith(
			"Saved API key for Stalled Login, but its model catalog refresh timed out; using cached models.",
		);
	});
});

describe("post-login model discovery", () => {
	let harness: Harness | undefined;
	afterEach(() => {
		vi.useRealTimers();
		harness?.cleanup();
		vi.restoreAllMocks();
	});

	async function startLogin(initialIds: string[] = [], providerId = "radius") {
		harness = await createHarness();
		vi.useFakeTimers();
		const session = harness.session;
		const model = harness.getModel();
		const unknownModel = { ...model, id: "unknown", provider: "unknown", api: "unknown" };
		const currentModel = vi.spyOn(session, "model", "get").mockReturnValue(unknownModel);
		const providerModels = (ids: string[]) => ids.map((id) => ({ ...model, provider: providerId, id }));
		const availableModels = vi
			.spyOn(session.modelRuntime, "getAvailableSnapshot")
			.mockReturnValue(providerModels(initialIds));
		if (providerId !== "radius" && providerId !== "vega") {
			session.modelRuntime.registerNativeProvider({
				...session.modelRuntime.getProvider(model.provider)!,
				id: providerId,
				getDefaultModelId: () => undefined,
				refreshModels: async () => {},
			});
		}
		let finishRefresh = (_error?: Error) => {};
		vi.spyOn(session.modelRuntime, "refresh").mockImplementation(
			(options) =>
				new Promise((resolve) => {
					finishRefresh = (error) =>
						resolve({ aborted: false, errors: new Map(error ? [[providerId, error]] : []) });
					options?.signal?.addEventListener("abort", () => resolve({ aborted: true, errors: new Map() }), {
						once: true,
					});
				}),
		);
		const setModel = vi.spyOn(session, "setModel").mockResolvedValue();
		const editor = {};
		const context = {
			session,
			editor,
			updateAvailableProviderCount: vi.fn(),
			footer: { invalidate: vi.fn() },
			updateEditorBorderColor: vi.fn(),
			showStatus: vi.fn(),
			showError: vi.fn(),
			showWarning: vi.fn(),
			maybeWarnAboutAnthropicSubscriptionAuth: vi.fn(),
			showModelSelector: vi.fn(),
			ui: { requestRender: vi.fn() },
			renderer: { getFocusedComponent: vi.fn().mockReturnValue(editor) },
		};
		await complete.call(context, providerId, providerId === "vega" ? "VEGA" : "Radius", "oauth", unknownModel);
		expect(context.showStatus).toHaveBeenCalledWith(expect.stringContaining("Credentials saved"));
		expect(context.showError).not.toHaveBeenCalled();
		expect(setModel).not.toHaveBeenCalled();

		return {
			...context,
			setModel,
			currentModel,
			async discover(ids: string[], defaultIdOrError?: string | Error) {
				availableModels.mockReturnValue(providerModels(ids));
				if (typeof defaultIdOrError === "string") {
					vi.spyOn(session.modelRuntime.getProvider(providerId)!, "getDefaultModelId").mockReturnValue(
						defaultIdOrError,
					);
				}
				finishRefresh(defaultIdOrError instanceof Error ? defaultIdOrError : undefined);
				await vi.advanceTimersByTimeAsync(0);
			},
		};
	}

	it.each([
		{ models: ["fast", "deepseek-v4.1-flash"], selected: "deepseek-v4.1-flash" },
		{ models: ["fast", "powerful"], selected: "fast" },
	])("selects $selected from the refreshed catalog $models", async ({ models, selected }) => {
		expect(defaultModelPerProvider.radius).toBe("deepseek-v4.1-flash");
		const login = await startLogin();
		await login.discover(models);
		expect(login.setModel).toHaveBeenCalledWith(expect.objectContaining({ provider: "radius", id: selected }), {
			persist: false,
		});
		expect(login.showError).not.toHaveBeenCalled();
	});

	it.each([
		{ providerId: "radius", bundled: "deepseek-v4.1-flash" },
		{ providerId: "test-gateway", bundled: "bundled" },
	])("waits for the $providerId account default even when $bundled is available", async ({ providerId, bundled }) => {
		const login = await startLogin([bundled], providerId);
		await login.discover([bundled, "team/recommended"], "team/recommended");
		expect(login.setModel).toHaveBeenCalledWith(expect.objectContaining({ id: "team/recommended" }), {
			persist: false,
		});
	});

	it("honors a saved choice before the login recommendation", async () => {
		const login = await startLogin([], "test-gateway");
		login.session.settingsManager.setDefaultModelAndProvider("test-gateway", "bundled");
		await login.discover(["team/recommended", "bundled"], "team/recommended");
		expect(login.setModel).toHaveBeenCalledWith(expect.objectContaining({ id: "bundled" }), {
			persist: false,
		});
	});

	it("restores a session model that first becomes available at login", async () => {
		const login = await startLogin([], "test-gateway");
		login.session.sessionManager.appendModelChange("test-gateway", "previous");
		login.session.settingsManager.setDefaultModelAndProvider("test-gateway", "saved");
		await login.discover(["saved", "previous", "recommended"], "recommended");
		expect(login.setModel).toHaveBeenCalledWith(expect.objectContaining({ id: "previous" }), { persist: false });
	});

	it("limits login selection to the custom gateway", async () => {
		const login = await startLogin([], "test-gateway");
		login.session.settingsManager.setDefaultModelAndProvider("another-gateway", "other");
		await login.discover(["other", "team/recommended"], "team/recommended");
		expect(login.setModel).toHaveBeenCalledWith(
			expect.objectContaining({ provider: "test-gateway", id: "team/recommended" }),
			{ persist: false },
		);
	});

	it("reports an empty catalog only after refresh", async () => {
		const login = await startLogin();
		await login.discover([]);
		expect(login.setModel).not.toHaveBeenCalled();
		expect(login.showError).toHaveBeenCalledWith(expect.stringContaining("no models are available"));
	});

	it("preserves a model selected during refresh", async () => {
		const login = await startLogin();
		login.currentModel.mockReturnValue(harness!.getModel());
		await login.discover(["fast", "deepseek-v4.1-flash"]);
		expect(login.setModel).not.toHaveBeenCalled();
		expect(login.showError).not.toHaveBeenCalled();
	});

	it("bounds refresh to 15 seconds", async () => {
		const login = await startLogin();
		await vi.advanceTimersByTimeAsync(15_000);
		expect(login.showWarning).toHaveBeenCalledWith(expect.stringContaining("timed out"));
		expect(login.showError).toHaveBeenCalledWith(expect.stringContaining("no models are available"));
		expect(login.setModel).not.toHaveBeenCalled();
	});

	it("selects the preferred VEGA model from the refreshed catalog", async () => {
		const modelId = defaultModelPerProvider.vega!;
		const login = await startLogin([modelId], "vega");
		await login.discover(["other-vega-model", modelId]);
		expect(login.setModel).toHaveBeenCalledWith(expect.objectContaining({ provider: "vega", id: modelId }), {
			persist: true,
		});
	});

	it("selects an available VEGA model when the refreshed catalog omits the old default", async () => {
		const login = await startLogin(["openrouter/free"], "vega");
		await login.discover(["anthropic/claude-opus-5.5"]);
		expect(login.setModel).toHaveBeenCalledWith(
			expect.objectContaining({ provider: "vega", id: "anthropic/claude-opus-5.5" }),
			{ persist: true },
		);
		expect(login.showError).not.toHaveBeenCalled();
	});

	it("preserves a model selected while VEGA was refreshing", async () => {
		const login = await startLogin([], "vega");
		login.currentModel.mockReturnValue(harness!.getModel());
		await login.discover(["anthropic/claude-opus-5.5"]);
		expect(login.setModel).not.toHaveBeenCalled();
	});

	it("reports a successful VEGA refresh with no available chat models", async () => {
		const login = await startLogin([], "vega");
		await login.discover([]);
		expect(login.setModel).not.toHaveBeenCalled();
		expect(login.showError).toHaveBeenCalledWith(expect.stringContaining("no models are available"));
		expect(login.showModelSelector).not.toHaveBeenCalled();
	});

	it("reports the VEGA refresh error and skips selection from the cache", async () => {
		const login = await startLogin(["openrouter/free"], "vega");
		await login.discover(["openrouter/free"], new Error("VEGA model list request failed: 403"));
		expect(login.showWarning).toHaveBeenCalledWith(expect.stringContaining("VEGA model list request failed: 403"));
		expect(login.setModel).not.toHaveBeenCalled();
		expect(login.showModelSelector).not.toHaveBeenCalled();
	});

	it("offers a retry after a VEGA refresh timeout without selecting a cached model", async () => {
		const login = await startLogin(["openrouter/free"], "vega");
		await vi.advanceTimersByTimeAsync(15_000);
		expect(login.showWarning).toHaveBeenCalledWith(expect.stringContaining("timed out. Use /model to retry."));
		expect(login.setModel).not.toHaveBeenCalled();
		expect(login.showModelSelector).not.toHaveBeenCalled();
	});
});
