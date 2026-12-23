.pragma library

var OLLAMA_BASE_URL = "http://127.0.0.1:11434";
var OLLAMA_TAGS_URL = OLLAMA_BASE_URL + "/api/tags";
var OLLAMA_CHAT_URL = OLLAMA_BASE_URL + "/api/chat";
var MISTRAL_CHAT_URL = "https://api.mistral.ai/v1/chat/completions";
var MISTRAL_MODEL = "mistral-small-latest";
var MAX_HISTORY_CHARS = 12000;

var SYSTEM_PROMPT = "You are a text-only assistant inside DionysOS. Answer in the language of the person. Be brief. Say clearly when you do not know. Never ask for a password or a secret key. You cannot run commands, open files, or read the screen; never claim that you did.";

var ERROR_TEXTS = {
    en: {
        stopped: "Answer stopped.",
        unauthorized: "Your key was not accepted.",
        rate_limit: "Too many requests. Try again in a moment.",
        server: "The service has a problem right now.",
        not_found: "The model or address was not found.",
        network: "Could not reach the service.",
        bad_request: "The request was not accepted.",
        parse: "The answer could not be read.",
        no_key: "Enter your Mistral key first.",
        no_model: "No model is available on this PC.",
        timeout: "The service did not answer in time.",
        unknown: "Something went wrong. Try again."
    },
    fr: {
        stopped: "Réponse arrêtée.",
        unauthorized: "Votre clé a été refusée.",
        rate_limit: "Trop de demandes. Réessayez dans un instant.",
        server: "Le service a un problème pour le moment.",
        not_found: "Le modèle ou l'adresse est introuvable.",
        network: "Impossible de joindre le service.",
        bad_request: "La demande a été refusée.",
        parse: "La réponse n'a pas pu être lue.",
        no_key: "Saisissez d'abord votre clé Mistral.",
        no_model: "Aucun modèle n'est disponible sur ce PC.",
        timeout: "Le service n'a pas répondu à temps.",
        unknown: "Une erreur s'est produite. Réessayez."
    }
};

function normalizeLang(lang) {
    return typeof lang === "string" && lang.toLowerCase().indexOf("fr") === 0 ? "fr" : "en";
}

function buildTagsRequest() {
    return {
        method: "GET",
        url: OLLAMA_TAGS_URL,
        headers: {}
    };
}

function parseOllamaTags(rawText) {
    if (typeof rawText !== "string" || rawText.trim().length === 0) {
        return { models: [], error: "parse" };
    }
    var data;
    try {
        data = JSON.parse(rawText);
    } catch (e) {
        return { models: [], error: "parse" };
    }
    if (!data || typeof data !== "object" || !Array.isArray(data.models)) {
        return { models: [], error: "parse" };
    }
    var seen = Object.create(null);
    var models = [];
    for (var i = 0; i < data.models.length; i++) {
        var entry = data.models[i];
        var name = entry && typeof entry.name === "string" ? entry.name.trim() : "";
        if (name.length > 0 && !seen[name]) {
            seen[name] = true;
            models.push(name);
        }
    }
    return { models: models, error: null };
}

function trimConversation(messages, maxChars) {
    var limit = typeof maxChars === "number" && maxChars >= 0 ? maxChars : MAX_HISTORY_CHARS;
    if (!Array.isArray(messages) || messages.length === 0) {
        return [];
    }

    var systemMessages = [];
    var turns = [];
    for (var i = 0; i < messages.length; i++) {
        var msg = messages[i];
        if (!msg || typeof msg !== "object") {
            continue;
        }
        var role = msg.role;
        var content = typeof msg.content === "string" ? msg.content : "";
        if (content.length === 0) {
            continue;
        }
        if (role === "system") {
            systemMessages.push({ role: "system", content: content });
        } else if (role === "user" || role === "assistant") {
            turns.push({ role: role, content: content });
        }
    }

    if (turns.length === 0) {
        return systemMessages;
    }

    var kept = [];
    var total = 0;
    for (var j = turns.length - 1; j >= 0; j--) {
        var turn = turns[j];
        var cost = turn.content.length;
        if (kept.length > 0 && total + cost > limit) {
            break;
        }
        kept.push(turn);
        total += cost;
    }
    kept.reverse();

    // Avoid starting a trimmed history with an orphaned assistant reply.
    while (kept.length > 1 && kept[0].role === "assistant") {
        kept.shift();
    }

    return systemMessages.concat(kept);
}

function buildChatRequest(options) {
    if (!options || typeof options !== "object") {
        throw new Error("Missing request options");
    }
    var provider = options.provider;
    var rawMessages = Array.isArray(options.messages) ? options.messages : [];
    var conversation = [];
    for (var i = 0; i < rawMessages.length; i++) {
        var msg = rawMessages[i];
        if (msg && msg.role !== "system") {
            conversation.push(msg);
        }
    }
    var trimmed = trimConversation(conversation, options.maxChars);
    var fullMessages = [{ role: "system", content: SYSTEM_PROMPT }].concat(trimmed);

    if (provider === "ollama") {
        var model = typeof options.model === "string" ? options.model.trim() : "";
        if (model.length === 0) {
            throw new Error("Missing local model name");
        }
        return {
            method: "POST",
            url: OLLAMA_CHAT_URL,
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model: model,
                messages: fullMessages,
                stream: true
            })
        };
    }

    if (provider === "mistral") {
        var key = typeof options.apiKey === "string" ? options.apiKey.trim() : "";
        if (key.length === 0) {
            throw new Error("Missing Mistral key");
        }
        return {
            method: "POST",
            url: MISTRAL_CHAT_URL,
            headers: {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + key
            },
            body: JSON.stringify({
                model: MISTRAL_MODEL,
                messages: fullMessages,
                stream: true
            })
        };
    }

    throw new Error("Unknown provider");
}

function hasErrorText(code) {
    return Object.prototype.hasOwnProperty.call(ERROR_TEXTS.en, code);
}

function classifyError(info) {
    if (typeof info === "string") {
        return hasErrorText(info) ? info : "unknown";
    }
    if (!info || typeof info !== "object") {
        return "unknown";
    }
    if (info.aborted === true || info.code === "stopped") {
        return "stopped";
    }
    if (typeof info.code === "string" && hasErrorText(info.code)) {
        return info.code;
    }
    if (info.timeout === true) {
        return "timeout";
    }
    var status = typeof info.status === "number" ? info.status : NaN;
    if (status === 0) {
        return "network";
    }
    if (status === 401 || status === 403) {
        return "unauthorized";
    }
    if (status === 429) {
        return "rate_limit";
    }
    if (status === 404) {
        return "not_found";
    }
    if (status >= 500 && status <= 599) {
        return "server";
    }
    if (status >= 400 && status < 500) {
        return "bad_request";
    }
    return "unknown";
}

function errorMessage(info, lang) {
    var table = ERROR_TEXTS[normalizeLang(lang)];
    var code = classifyError(info);
    return table[code] || table.unknown;
}

function errorCodeFromObject(errObj) {
    if (errObj && typeof errObj === "object") {
        var rawStatus = typeof errObj.status === "number" ? errObj.status
            : (typeof errObj.code === "number" ? errObj.code : NaN);
        if (rawStatus >= 400 && rawStatus <= 599) {
            return classifyError({ status: rawStatus });
        }
    }
    return "server";
}

function createStreamParser(provider) {
    if (provider !== "ollama" && provider !== "mistral") {
        throw new Error("Unknown provider");
    }

    var buffer = "";
    var finished = false;

    function handleLine(rawLine, result) {
        var line = rawLine.length > 0 && rawLine.charAt(rawLine.length - 1) === "\r"
            ? rawLine.slice(0, -1)
            : rawLine;

        if (line.length === 0 || finished) {
            return;
        }

        var payload = "";
        if (provider === "ollama") {
            payload = line.trim();
            if (payload.length === 0) {
                return;
            }
        } else {
            // Ignore SSE comments and metadata fields (event, id, retry).
            if (line.charAt(0) === ":" || line.indexOf("data:") !== 0) {
                return;
            }
            payload = line.slice(5).trim();
            if (payload.length === 0) {
                return;
            }
            if (payload === "[DONE]") {
                result.done = true;
                finished = true;
                return;
            }
        }

        var obj;
        try {
            obj = JSON.parse(payload);
        } catch (e) {
            result.error = "parse";
            finished = true;
            return;
        }

        if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
            result.error = "parse";
            finished = true;
            return;
        }

        if (obj.error !== undefined && obj.error !== null) {
            result.error = errorCodeFromObject(obj.error);
            finished = true;
            return;
        }

        if (provider === "ollama") {
            if (obj.message && typeof obj.message.content === "string") {
                result.text += obj.message.content;
            }
            if (obj.done === true) {
                result.done = true;
                finished = true;
            }
        } else {
            if (Array.isArray(obj.choices) && obj.choices.length > 0) {
                var first = obj.choices[0];
                if (first && first.delta && typeof first.delta.content === "string") {
                    result.text += first.delta.content;
                }
            }
        }
    }

    return {
        push: function(chunk) {
            var result = { text: "", done: false, error: null };
            if (finished || typeof chunk !== "string" || chunk.length === 0) {
                return result;
            }
            buffer += chunk;
            var newlineIndex = buffer.indexOf("\n");
            while (newlineIndex !== -1 && !finished) {
                var line = buffer.slice(0, newlineIndex);
                buffer = buffer.slice(newlineIndex + 1);
                handleLine(line, result);
                newlineIndex = buffer.indexOf("\n");
            }
            return result;
        },
        finish: function() {
            var result = { text: "", done: false, error: null };
            if (!finished && buffer.length > 0) {
                var tail = buffer;
                buffer = "";
                handleLine(tail, result);
            } else {
                buffer = "";
            }
            if (!result.error) {
                result.done = true;
            }
            finished = true;
            return result;
        }
    };
}

function escapeHtml(text) {
    if (typeof text !== "string" || text.length === 0) {
        return "";
    }
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatInlineMarkdown(escapedLine) {
    var out = "";
    var pos = 0;
    while (pos < escapedLine.length) {
        var openTick = escapedLine.indexOf("`", pos);
        if (openTick === -1) {
            out += escapedLine.slice(pos).replace(/\*\*((?:(?!\*\*).)+?)\*\*/g, "<b>$1</b>");
            break;
        }
        var closeTick = escapedLine.indexOf("`", openTick + 1);
        if (closeTick === -1) {
            out += escapedLine.slice(pos).replace(/\*\*((?:(?!\*\*).)+?)\*\*/g, "<b>$1</b>");
            break;
        }
        var before = escapedLine.slice(pos, openTick);
        out += before.replace(/\*\*((?:(?!\*\*).)+?)\*\*/g, "<b>$1</b>");
        var code = escapedLine.slice(openTick + 1, closeTick);
        out += "<code style=\"font-family:monospace;\">" + code + "</code>";
        pos = closeTick + 1;
    }
    return out;
}

// Escape all HTML first and never emit anchor tags so model text cannot inject markup or open links.
function renderSafeMarkdown(text) {
    if (typeof text !== "string" || text.length === 0) {
        return "";
    }
    var lines = escapeHtml(text).split(/\r?\n/);
    var out = [];
    var paraLines = [];
    var listItems = [];
    var listType = null;
    var codeLines = [];
    var inCodeBlock = false;

    function flushParagraph() {
        if (paraLines.length > 0) {
            out.push("<p style=\"margin-top:0; margin-bottom:4px;\">" + paraLines.join("<br/>") + "</p>");
            paraLines = [];
        }
    }

    function flushList() {
        if (listItems.length > 0 && listType !== null) {
            out.push("<" + listType + ">" + listItems.join("") + "</" + listType + ">");
            listItems = [];
            listType = null;
        }
    }

    function flushCodeBlock() {
        out.push("<pre style=\"margin-top:4px; margin-bottom:4px; white-space:pre-wrap; font-family:monospace;\"><code>"
            + codeLines.join("\n") + "</code></pre>");
        codeLines = [];
    }

    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (line.trim().indexOf("```") === 0) {
            if (!inCodeBlock) {
                flushParagraph();
                flushList();
                inCodeBlock = true;
                codeLines = [];
            } else {
                flushCodeBlock();
                inCodeBlock = false;
            }
            continue;
        }
        if (inCodeBlock) {
            codeLines.push(line);
            continue;
        }
        if (line.trim().length === 0) {
            flushParagraph();
            flushList();
            continue;
        }
        var ulMatch = line.match(/^\s*[-*]\s+(.+)$/);
        if (ulMatch) {
            flushParagraph();
            if (listType !== "ul") {
                flushList();
                listType = "ul";
            }
            listItems.push("<li>" + formatInlineMarkdown(ulMatch[1]) + "</li>");
            continue;
        }
        var olMatch = line.match(/^\s*\d+\.\s+(.+)$/);
        if (olMatch) {
            flushParagraph();
            if (listType !== "ol") {
                flushList();
                listType = "ol";
            }
            listItems.push("<li>" + formatInlineMarkdown(olMatch[1]) + "</li>");
            continue;
        }
        flushList();
        paraLines.push(formatInlineMarkdown(line));
    }

    if (inCodeBlock) {
        flushCodeBlock();
    }
    flushParagraph();
    flushList();
    return out.join("");
}
