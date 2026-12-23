import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function loadEngine() {
    const raw = readFileSync(new URL("../ui/engine.js", import.meta.url), "utf8");
    assert.ok(raw.startsWith(".pragma library"), "engine.js must start with .pragma library");
    const stripped = raw.replace(/^\s*\.pragma\s+library\s*\r?\n/, "");
    return new Function(`${stripped}\nreturn { SYSTEM_PROMPT, buildTagsRequest, parseOllamaTags, trimConversation, buildChatRequest, classifyError, errorMessage, createStreamParser, renderSafeMarkdown };`)();
}

const engine = loadEngine();

test("requests use only the expected local and Mistral addresses", () => {
    const tagsReq = engine.buildTagsRequest();
    assert.equal(tagsReq.method, "GET");
    assert.equal(tagsReq.url, "http://127.0.0.1:11434/api/tags");
    assert.deepEqual({ ...tagsReq.headers }, {});

    const localReq = engine.buildChatRequest({
        provider: "ollama",
        model: "local-model",
        apiKey: "should-not-be-sent",
        messages: [
            { role: "system", content: "ignored caller system" },
            { role: "user", content: "Hello" }
        ]
    });
    assert.equal(localReq.method, "POST");
    assert.equal(localReq.url, "http://127.0.0.1:11434/api/chat");
    assert.equal(localReq.headers.Authorization, undefined);
    const localBody = JSON.parse(localReq.body);
    assert.equal(localBody.stream, true);
    assert.equal(localBody.model, "local-model");
    assert.equal(localBody.messages[0].role, "system");
    assert.equal(localBody.messages[0].content, engine.SYSTEM_PROMPT);
    assert.equal(localBody.messages.length, 2);

    const mistralReq = engine.buildChatRequest({
        provider: "mistral",
        apiKey: "  test-key  ",
        messages: [{ role: "user", content: "Bonjour" }]
    });
    assert.equal(mistralReq.method, "POST");
    assert.equal(mistralReq.url, "https://api.mistral.ai/v1/chat/completions");
    assert.equal(mistralReq.headers.Authorization, "Bearer test-key");
    const mistralBody = JSON.parse(mistralReq.body);
    assert.equal(mistralBody.stream, true);
    assert.equal(mistralBody.model, "mistral-small-latest");
    assert.equal(mistralBody.messages[0].content, engine.SYSTEM_PROMPT);

    assert.throws(() => engine.buildChatRequest({ provider: "mistral", apiKey: "   ", messages: [] }));
    assert.throws(() => engine.buildChatRequest({ provider: "ollama", model: "", messages: [] }));
    assert.throws(() => engine.buildChatRequest({ provider: "other", messages: [] }));
});

test("system prompt states all required limits", () => {
    const prompt = engine.SYSTEM_PROMPT;
    assert.ok(prompt.includes("DionysOS"));
    assert.match(prompt, /language of the person/i);
    assert.match(prompt, /brief/i);
    assert.match(prompt, /do not know/i);
    assert.match(prompt, /never ask for a password/i);
    assert.match(prompt, /cannot run commands, open files, or read the screen/i);
});

test("parseOllamaTags reads valid lists and rejects malformed payloads", () => {
    const ok = engine.parseOllamaTags(JSON.stringify({
        models: [
            { name: "alpha" },
            { name: "alpha" },
            { name: "  beta  " },
            { name: "" },
            {}
        ]
    }));
    assert.deepEqual([...ok.models], ["alpha", "beta"]);
    assert.equal(ok.error, null);

    const empty = engine.parseOllamaTags('{"models":[]}');
    assert.deepEqual([...empty.models], []);
    assert.equal(empty.error, null);

    assert.equal(engine.parseOllamaTags("").error, "parse");
    assert.equal(engine.parseOllamaTags("not-json").error, "parse");
    assert.equal(engine.parseOllamaTags("{}").error, "parse");
});

function runStreamBytes(provider, bytes, cuts) {
    const parser = engine.createStreamParser(provider);
    const decoder = new TextDecoder("utf-8", { stream: true });
    let text = "";
    let done = false;
    let error = null;

    let start = 0;
    const points = [...cuts, bytes.length];
    for (const end of points) {
        const chunkStr = decoder.decode(bytes.subarray(start, end), { stream: true });
        const part = parser.push(chunkStr);
        text += part.text;
        done = done || part.done;
        if (part.error !== null && error === null) {
            error = part.error;
        }
        start = end;
    }

    const leftover = decoder.decode();
    if (leftover.length > 0) {
        const part = parser.push(leftover);
        text += part.text;
        done = done || part.done;
        if (part.error !== null && error === null) {
            error = part.error;
        }
    }

    const tail = parser.finish();
    text += tail.text;
    done = done || tail.done;
    if (tail.error !== null && error === null) {
        error = tail.error;
    }

    return { text, done, error };
}

test("Ollama NDJSON stream works when cut at any byte position", () => {
    const expected = "Réponse : 42 € — \"clair\"\nDeuxième ligne";
    const lines = [
        { message: { role: "assistant", content: "Réponse : " }, done: false },
        { message: { role: "assistant", content: "42 € — " }, done: false },
        { message: { role: "assistant", content: "\"clair\"\nDeuxième " }, done: false },
        { message: { role: "assistant", content: "ligne" }, done: true }
    ];
    const bytes = Buffer.from(lines.map((item) => JSON.stringify(item)).join("\n") + "\n", "utf8");

    for (let i = 1; i < bytes.length; i++) {
        const result = runStreamBytes("ollama", bytes, [i]);
        assert.equal(result.error, null, `unexpected error at split ${i}`);
        assert.equal(result.done, true, `not done at split ${i}`);
        assert.equal(result.text, expected, `mismatch at split ${i}`);
    }

    const singleByteCuts = Array.from({ length: bytes.length - 1 }, (_, idx) => idx + 1);
    const byteByByte = runStreamBytes("ollama", bytes, singleByteCuts);
    assert.equal(byteByByte.error, null);
    assert.equal(byteByByte.done, true);
    assert.equal(byteByByte.text, expected);
});

test("Mistral SSE stream works when cut at any byte position", () => {
    const expected = "Bonjour, déjà prêt — 10 € !";
    const raw = [
        ": keep-alive",
        "event: message",
        "data: " + JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }),
        "",
        "data: " + JSON.stringify({ choices: [{ delta: { content: "Bonjour, " } }] }),
        "data:" + JSON.stringify({ choices: [{ delta: { content: "déjà prêt — " } }] }),
        "data: " + JSON.stringify({ choices: [{ delta: { content: "10 € !" } }] }),
        "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }),
        "",
        "data: [DONE]",
        ""
    ].join("\r\n");
    const bytes = Buffer.from(raw, "utf8");

    for (let i = 1; i < bytes.length; i++) {
        const result = runStreamBytes("mistral", bytes, [i]);
        assert.equal(result.error, null, `unexpected error at split ${i}`);
        assert.equal(result.done, true, `not done at split ${i}`);
        assert.equal(result.text, expected, `mismatch at split ${i}`);
    }

    const singleByteCuts = Array.from({ length: bytes.length - 1 }, (_, idx) => idx + 1);
    const byteByByte = runStreamBytes("mistral", bytes, singleByteCuts);
    assert.equal(byteByByte.error, null);
    assert.equal(byteByByte.done, true);
    assert.equal(byteByByte.text, expected);
});

test("stream parsers report inline errors and bad JSON", () => {
    const ollamaErr = engine.createStreamParser("ollama");
    assert.equal(ollamaErr.push('{"error":"boom"}\n').error, "server");

    const mistralErr = engine.createStreamParser("mistral");
    assert.equal(mistralErr.push('data: {"error":{"status":429}}\n').error, "rate_limit");

    const badOllama = engine.createStreamParser("ollama");
    assert.equal(badOllama.push("{broken}\n").error, "parse");

    const badMistral = engine.createStreamParser("mistral");
    assert.equal(badMistral.push("data: {broken}\n").error, "parse");
});

test("errors map to short single sentences in English and French", () => {
    const cases = [
        [{ status: 0 }, "network"],
        [{ status: 401 }, "unauthorized"],
        [{ status: 403 }, "unauthorized"],
        [{ status: 429 }, "rate_limit"],
        [{ status: 500 }, "server"],
        [{ status: 503 }, "server"],
        [{ status: 404 }, "not_found"],
        [{ status: 400 }, "bad_request"],
        [{ aborted: true }, "stopped"],
        ["parse", "parse"],
        ["no_key", "no_key"],
        ["no_model", "no_model"],
        [{ timeout: true }, "timeout"]
    ];

    for (const [input, expectedCode] of cases) {
        assert.equal(engine.classifyError(input), expectedCode);
        for (const lang of ["en", "fr"]) {
            const msg = engine.errorMessage(input, lang);
            assert.equal(typeof msg, "string");
            assert.ok(msg.length > 0 && msg.length <= 80, `unexpected length for ${expectedCode} (${lang}): ${msg}`);
            assert.ok(!msg.includes("\n"), `error must be one sentence: ${msg}`);
            assert.ok(msg.endsWith("."), `error must end with a period: ${msg}`);
        }
    }
    assert.notEqual(engine.errorMessage({ status: 401 }, "en"), engine.errorMessage({ status: 401 }, "fr"));
});

test("trimConversation keeps recent turns within limit and keeps system messages", () => {
    assert.deepEqual([...engine.trimConversation([], 100)], []);

    const sample = [
        { role: "system", content: "sys" },
        { role: "user", content: "11111" },
        { role: "assistant", content: "22222" },
        { role: "user", content: "33333" },
        { role: "assistant", content: "44444" },
        { role: "user", content: "55555" }
    ];
    const trimmed = engine.trimConversation(sample, 10);
    assert.deepEqual(
        trimmed.map((m) => ({ role: m.role, content: m.content })),
        [
            { role: "system", content: "sys" },
            { role: "user", content: "55555" }
        ]
    );

    const exact = engine.trimConversation(sample, 15);
    assert.deepEqual(
        exact.map((m) => ({ role: m.role, content: m.content })),
        [
            { role: "system", content: "sys" },
            { role: "user", content: "33333" },
            { role: "assistant", content: "44444" },
            { role: "user", content: "55555" }
        ]
    );

    const oversized = engine.trimConversation([{ role: "user", content: "abcdefghij" }], 3);
    assert.deepEqual(
        oversized.map((m) => ({ role: m.role, content: m.content })),
        [{ role: "user", content: "abcdefghij" }]
    );
});

test("renderSafeMarkdown escapes script tags and links while keeping basic formatting", () => {
    const xss = '<script>alert("x")</script> <img src=x onerror=alert(1)>';
    const renderedXss = engine.renderSafeMarkdown(xss);
    assert.ok(!renderedXss.includes("<script"));
    assert.ok(!renderedXss.includes("</script>"));
    assert.ok(!renderedXss.includes("<img"));
    assert.ok(renderedXss.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));

    const links = [
        '<a href="https://example.com">html link</a>',
        "[md link](https://example.com)",
        "[js link](javascript:alert(1))"
    ].join("\n");
    const renderedLinks = engine.renderSafeMarkdown(links);
    assert.ok(!/<a[\s>]/i.test(renderedLinks));
    assert.ok(!renderedLinks.includes('href="'));
    assert.ok(renderedLinks.includes("&lt;a href=&quot;https://example.com&quot;&gt;html link&lt;/a&gt;"));
    assert.ok(renderedLinks.includes("[md link](https://example.com)"));
    assert.ok(renderedLinks.includes("[js link](javascript:alert(1))"));

    const md = [
        "Hello **world** and `<script>`",
        "- item **one**",
        "- item two",
        "1. first",
        "2. second",
        "```",
        "**not bold** <script>bad()</script>",
        "```"
    ].join("\n");
    const renderedMd = engine.renderSafeMarkdown(md);
    assert.ok(renderedMd.includes("<b>world</b>"));
    assert.ok(renderedMd.includes("<code style=\"font-family:monospace;\">&lt;script&gt;</code>"));
    assert.ok(renderedMd.includes("<ul><li>item <b>one</b></li><li>item two</li></ul>"));
    assert.ok(renderedMd.includes("<ol><li>first</li><li>second</li></ol>"));
    assert.ok(renderedMd.includes("<pre style=\"margin-top:4px; margin-bottom:4px; white-space:pre-wrap; font-family:monospace;\"><code>**not bold** &lt;script&gt;bad()&lt;/script&gt;</code></pre>"));

    const openFence = engine.renderSafeMarkdown("```\nline <1>");
    assert.ok(openFence.includes("<pre "));
    assert.ok(openFence.includes("line &lt;1&gt;"));

    assert.equal(engine.renderSafeMarkdown(""), "");
    assert.equal(engine.renderSafeMarkdown(null), "");
});
