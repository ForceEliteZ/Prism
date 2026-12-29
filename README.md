# Prism

Privacy-first AI browsing for Firefox: a local-first page assistant, AI tab groups, and a colorful liquid-glass theme. Telemetry is off. Prism has no servers of its own.

This is a working prototype you can run on desktop Firefox today. It is the foundation for a later Firefox fork on macOS, Windows, Android, and iOS.

## What works now

- **On-device AI** through Ollama (default), LM Studio, or any OpenAI-compatible local server. Page text stays on this computer.
- **Your cloud AI**, if you want it: sign in with OpenRouter, or paste an API key for OpenAI, Anthropic, or Gemini. Cloud requests stay off until you opt in.
- **Page assistant** in the sidebar: summarize, extract key points, explain a selection, or ask whether a page looks trustworthy. Every reply includes a receipt of what was sent.
- **AI tab sorting** into Firefox tab groups, plus close-duplicates and group-by-site.
- **Colors**: 12 palettes, custom colors, glass amount, dark/light, and optional tinting from the current site.

## Platforms

| Platform | Status |
|---|---|
| macOS, Windows, Linux | Desktop Firefox, fully supported |
| Android | Firefox for Android can load the extension, but it has no sidebar, tab groups, or window themes. The assistant opens as a toolbar popup. |
| iOS | Firefox for iOS cannot install extensions. A later iOS app would reuse Prism's AI and privacy layer on top of WebKit. |

A true Firefox fork is still the long-term plan. This extension is how you try the product without waiting on that.

## Run it

You need Firefox 139 or later and Node.js 18+. Local AI uses [Ollama](https://ollama.com); the launcher installs and starts it when it can.

The download page is in `site/`. After you unzip the package, run one command:

```bash
./prism
```

On macOS, run that from the Terminal app. Some code editors can sandbox Firefox helper processes.

On Windows:

```bat
prism.cmd
```

That single script installs dependencies, finds or downloads Firefox, starts local AI, and opens Firefox with a Prism profile: telemetry off, tracking protection on, liquid-glass chrome, and the extension loaded. The sidebar opens automatically. Settings open on first install. Prism uses its own profile folder and does not read your everyday Firefox profile.

Ollama runs only while Prism is open. The launcher starts it with Firefox and stops it when you close Prism, unless Ollama was already running before you started. Use `./prism --keep-ollama` if you want Ollama to stay up after you quit.

Useful flags: `./prism --setup` prepares everything without opening Firefox, and `./prism --no-ollama` skips local AI.

Then:

1. In the sidebar, click **Allow reading pages** the first time you ask about a page.
2. Click **Summarize**, or type a question. The pill at the top should say **On device · Ollama**.
3. Open several tabs and click **Organize with AI**.
4. Open Settings (the gear) to change colors, switch to cloud AI, or sign in to OpenRouter.

Keyboard shortcuts: `Alt+Shift+P` opens the assistant, `Alt+Shift+O` organizes tabs.

To use cloud AI, switch Settings to **My cloud AI**, check **Send my requests to this provider**, then sign in or paste a key. Until that box is checked, Prism refuses to send anything off the device, including model lists and sign-in.

## Privacy

- No telemetry, analytics, or crash reports from Prism.
- Pages are read only when you ask. Form fields and passwords are not read.
- Cloud AI is blocked in private windows by default, and never receives pages from sites on the blocklist (banks, PayPal, Gmail, Outlook).
- Emails, phone numbers, card numbers, and ID numbers are redacted before a page goes to cloud AI.
- Keys and settings stay in local extension storage. Conversations are not saved.

The `browser/` folder holds the privacy policies and profile prefs a later Firefox fork would ship with. `npm start` already applies the profile prefs.

## Develop

```bash
npm test
npm run lint
npm run build
npm run pack
```
