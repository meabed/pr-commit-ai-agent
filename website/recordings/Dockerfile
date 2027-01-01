FROM node:24-bookworm-slim
RUN apt-get update -qq && apt-get install -qq -y git curl ca-certificates >/dev/null \
 && curl -fsSL -o /usr/share/keyrings/gh.gpg https://cli.github.com/packages/githubcli-archive-keyring.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/gh.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/gh.list \
 && apt-get update -qq && apt-get install -qq -y gh >/dev/null
ARG VERSION=latest
RUN npm install -g --silent pr-commit-ai-agent@$VERSION
