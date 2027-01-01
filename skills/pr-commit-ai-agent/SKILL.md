---
name: pr-commit-ai-agent
description: Commit changes and open or update GitHub pull requests with the ggpr command (npm package pr-commit-ai-agent). Use when the user asks for ggpr or pr-commit-ai-agent by name, or when the repository's instructions say that commits or pull requests are made with it.
---

# pr-commit-ai-agent

`ggpr` reads the Git diff, asks a model for the text, and makes the commit, the branch and the pull request.

## Before you run it

1. Run `git status --short`. `ggpr` commits everything in this list and sends it to the model. Stop and ask the user if the list has secrets, or files that do not belong to the task.
2. Run `git rev-parse --abbrev-ref '@{u}'`. If the branch has no upstream, `ggpr` asks for the target branch, also with `--yes`, and you cannot answer. Ask the user for the target, then set it: `git branch --set-upstream-to=origin/main`.
3. For a pull request, run `gh auth status`.

## Run it

| Task | Command |
| --- | --- |
| Commit the changes | `ggpr --yes` |
| Improve the message of the last commit, with a clean working tree | `ggpr --yes` |
| Commit, and open or update the pull request | `ggpr --pr --yes` |
| The same, as a draft | `ggpr --pr --draft --yes` |

- Always pass `--yes`. Without it, the command waits for the keyboard.
- `ggpr --yes` rewrites the last commit when its message can be better and it is not in the target branch yet. If that commit is already pushed to a shared branch, ask first.
- Use `--pr` only when the user asked for a pull request. It pushes.
- Do not set or print API keys. If the key is missing, ask the user to run `ggpr config`.

## Check the result

A failed run ends with exit code 1 and prints the reason. After a successful one, look at Git:

1. `git log -1 --stat` shows the new commit. Compare its message with the diff, and correct a claim that the diff does not support.
2. `gh pr view --json url,title,body` shows the pull request. Give the user the URL.

Full documentation: https://pr-commit-ai-agent.vercel.app/llms.txt
