<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/t3x-wordmark-dark.svg" />
    <img src=".github/assets/t3x-wordmark-light.svg" alt="T3X" width="240" />
  </picture>
</h1>

<p align="center">
  <strong>If it keeps changing, use T3X.</strong><br />
  <sub>The change engine for everything you and your AI work on. From book notes to Kubernetes.<br />Say it “tex”, like “text” without the last “t”.</sub>
</p>

<p align="center">
  <a href="https://www.t3x.dev">Website</a> &middot;
  <a href="https://docs.t3x.dev">Docs</a> &middot;
  <a href="#run-it-on-your-computer">Run it locally</a> &middot;
  <a href="docs/developers.md">For developers</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-3a3e46" alt="Apache 2.0 license" /></a>
  <img src="https://img.shields.io/badge/alpha-v1.15.0%20public-3a3e46" alt="public alpha v1.15.0" />
</p>

## Everything important changes

Plans change. Notes grow. Settings move. Now AI changes all of them, faster than
anyone can check.

Most tools save the latest version. **T3X manages the change itself.** Say what
should be different, in your own words. See exactly what would change. Approve
it. T3X remembers what changed, why, and who agreed.

**Say what should change. Stay in control of what does.**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/t3x-how-it-works-dark.svg" />
    <img src=".github/assets/t3x-how-it-works-light.svg" alt="Any idea becomes one clear change, and then shared truth that keeps evolving." width="960" />
  </picture>
</p>

## When to use T3X

| When you are... | T3X gives you... |
|:--|:--|
| Reading a novel or doing research | Notes and summaries that grow with you, not a pile of chats |
| Talking something through as a group | One agreed version of what was decided, and why |
| Planning a launch, a product or a trip | A plan everyone trusts, with every change explained |
| Building AI assistants | Instructions you can improve, compare and undo |
| Working with JSON or YAML | Exact edits that are checked before they count |
| Running Docker Compose or Kubernetes | Infrastructure changes you can read, check and approve *(Compose is partial, Kubernetes is next)* |

One simple rule: **if it has to stay right while it changes, it belongs in T3X.**

## Why T3X

- **You decide.** Nothing becomes final until someone approves it.
- **Only the change changes.** Everything else stays exactly as it was.
- **Your rules apply.** T3X points out what is missing or does not fit.
- **Nothing is forgotten.** Look back at any change, understand it, and undo it.
- **People and AI work the same way.** Every suggestion gets the same review.

Here is a trip plan in T3X. You tell Claude you want one more night. T3X shows the
three values that change and the exact words behind them. You decide on each one.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/t3x-review-dark.png" />
    <img src=".github/assets/t3x-review-light.png" alt="A trip plan in T3X. Three values change, with the exact words behind the change and a choice to approve each one." width="960" />
  </picture>
</p>

## Our vision

AI will write most of the world's plans, knowledge and infrastructure. People
should still decide what becomes true.

We are building the place where that happens: one engine that takes any idea,
from a person or an AI, and turns it into a change everyone can trust. The same
way for a page of notes and for the systems a company runs on.

## Run it on your computer

T3X is open source and runs locally, with your data in a folder on your own
machine. You need [Node.js](https://nodejs.org) 20 or newer and
[pnpm](https://pnpm.io/installation) 10 or newer.

**1. Get T3X**

```bash
git clone https://github.com/t3x-dev/t3x-core.git
cd t3x-core
pnpm install
```

**2. Start it** in two terminals, both inside the `t3x-core` folder

```bash
pnpm dev:api
```

```bash
pnpm dev:webui
```

**3. Open [localhost:3000](http://localhost:3000)**, choose **New project**, and
make your first change. No account or database setup is needed.

**To chat with AI**, run `cp .env.example .env`, add your OpenAI or Anthropic key
to the new `.env` file, and restart `pnpm dev:api`. Everything else works without
a key.

This setup has no login, so keep it on your own machine. For Docker, using the
engines in your own code, and what is supported today, see the
[developer page](docs/developers.md).

## Learn more

- Visit [t3x.dev](https://www.t3x.dev).
- Read the [documentation](https://docs.t3x.dev).

T3X is in public alpha. Docker Compose support is partial today, and Kubernetes
support is not available yet. This README describes [**T3X v1.15.0**](https://github.com/t3x-dev/t3x-core/releases/tag/t3x-v1.15.0).
Earlier releases are discontinued.

[Limitations](docs/limitations.md) ·
[Security](SECURITY.md) ·
[Contributing](CONTRIBUTING.md) ·
[Apache License 2.0](./LICENSE)
