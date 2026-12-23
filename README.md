<img src="https://raw.githubusercontent.com/DionysOS-EU/branding/main/icons/pythia.png" width="96" alt="">

# Pythia

**The assistant of [DionysOS](https://github.com/DionysOS-EU/DionysOS).** It answers questions, on this PC or at Mistral. You choose, and nothing leaves before.

State: first version. The window was opened on DionysOS 58. No conversation with a real model or with Mistral has been tested yet.

## What it does

- Answers from a model on this PC, served by [Ollama](https://ollama.com), or from Mistral, a French company, with your own key.
- Keeps the conversation in the open window only.
- Always shows where your messages go.

The window uses the interface pieces of DionysOS (`import DionysOS`). DionysOS does not include Ollama yet.

## Addresses contacted and when

Nothing is contacted when the window opens. No background program runs while it is closed.

- `GET http://127.0.0.1:11434/api/tags` — only after you choose "This PC" or click "Try again", to list installed local models.
- `POST http://127.0.0.1:11434/api/chat` — only when you send a message in "This PC" mode (`stream: true`).
- `POST https://api.mistral.ai/v1/chat/completions` — only when you enter your key and send a message in "Mistral" mode (`stream: true`, model `mistral-small-latest`, key sent in the `Authorization` header only).

## What it never does

- Never contacts any server before you choose a mode, and never sends anything while the window is closed.
- Never saves your Mistral key or your conversation history to disk or logs. Your key stays in memory only until you switch mode or close the window.
- Never sends your Mistral key to `127.0.0.1` or to any address other than `https://api.mistral.ai/v1/chat/completions`.
- Never runs commands, opens files, reads your screen, or sends telemetry.
- Never opens links by itself.

## Tests

`node --test tests/engine.test.mjs`

## License

EUPL-1.2
