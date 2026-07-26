import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "omniroute-model-lifecycle-"));
process.env.DATA_DIR = TEST_DATA_DIR;

const core = await import("../../src/lib/db/core.ts");
const { handleChatCore } = await import("../../open-sse/handlers/chatCore.ts");

test.after(() => {
  try {
    core.getDbInstance().close();
  } catch {}
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
});

test("chatCore rejects a shutdown OpenAI model before an upstream request", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  globalThis.fetch = async () => {
    upstreamCalls += 1;
    return new Response("unexpected", { status: 200 });
  };

  try {
    const body = {
      model: "gpt-5.2-codex",
      messages: [{ role: "user", content: "hello" }],
    };
    const result = await handleChatCore({
      body: structuredClone(body),
      modelInfo: {
        provider: "openai",
        model: "gpt-5.2-codex",
        extendedContext: false,
      },
      credentials: { apiKey: "sk-test", providerSpecificData: {} },
      log: { debug() {}, info() {}, warn() {}, error() {} },
      clientRawRequest: {
        endpoint: "/v1/chat/completions",
        body: structuredClone(body),
        headers: new Headers({ accept: "application/json" }),
      },
      userAgent: "model-lifecycle-test",
    });

    assert.equal(result.success, false);
    assert.equal(result.status, 410);
    assert.equal(result.errorCode, "model_shutdown");
    assert.equal(upstreamCalls, 0);

    const responseBody = await result.response.json();
    assert.equal(responseBody.error.code, "model_shutdown");
    assert.match(responseBody.error.message, /openai\/gpt-5\.2-codex/);
    assert.match(responseBody.error.message, /openai\/gpt-5\.6-sol/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
