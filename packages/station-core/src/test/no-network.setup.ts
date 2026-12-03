// Vitest setup: no test may reach the network (ai-dj-tts Req 12.7).
// Provider HTTP tests inject their own fake fetch and never use the global one.
globalThis.fetch = (() => {
  throw new Error("Network access is disabled in tests. Inject a fake fetch instead.");
}) as typeof fetch;
