# pr-commit-ai-agent

[![npm](https://img.shields.io/npm/v/pr-commit-ai-agent.svg)](https://www.npmjs.com/package/pr-commit-ai-agent)
[![CI](https://github.com/meabed/pr-commit-ai-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/meabed/pr-commit-ai-agent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

A command, `ggpr`, that reads your Git diff and writes the commit message, the branch name and the pull request. You read each text before it is used.

[![Your diff, written up for the people who review it](website/public/banner.jpg)](https://pr-commit-ai-agent.vercel.app)

**[Docs](https://pr-commit-ai-agent.vercel.app/quick-start)** · [Recordings of real runs](https://pr-commit-ai-agent.vercel.app/recordings) · [A pull request it wrote](https://github.com/meabed/pr-commit-ai-agent-demo/pull/2)

## Start

You need Node.js 22.12 or newer and Git. For pull requests you also need the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`.

```sh
npm install -g pr-commit-ai-agent

export LLM_PROVIDER=anthropic
export ANTHROPIC_API_KEY=your-key

ggpr
```

| Command | What it does |
| --- | --- |
| `ggpr` | Commits your changes with a message from the diff. With a clean working tree, it improves the last message. |
| `ggpr --pr` | Also makes a branch, pushes it, and opens or updates the pull request. |
| `ggpr --pr --draft` | The same, as a draft. |
| `ggpr --yes` | Answers yes to every question. |
| `ggpr config` | Sets the provider, the model and the keys step by step. |

See [all commands and settings](https://pr-commit-ai-agent.vercel.app/configuration).

## Models

OpenAI, Claude, Gemini, DeepSeek, and [Ollama](https://ollama.com) on your own computer. Any model of these works, and any service with an OpenAI-compatible API, such as OpenRouter or Z.ai. See [how to set them up](https://pr-commit-ai-agent.vercel.app/providers).

Your diff goes only to the provider you choose. With Ollama it stays on your computer. See [what is sent](https://pr-commit-ai-agent.vercel.app/privacy).

## Coding agents

```sh
npx skills add meabed/pr-commit-ai-agent
```

The skill tells Claude Code, Codex and other agents how to run `ggpr`, and what to check before and after. The docs are also at [llms.txt](https://pr-commit-ai-agent.vercel.app/llms.txt).

## Contributing

See [Contributing](https://pr-commit-ai-agent.vercel.app/development). Open pull requests against `develop`.

## License

[MIT](./LICENSE)
