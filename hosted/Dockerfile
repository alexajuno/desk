FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git jq less openssh-client procps ripgrep \
 && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN npm install -g @playwright/cli@0.1.22 \
 && node "$(npm root -g)/@playwright/cli/node_modules/playwright-core/cli.js" install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://github.com/terrastruct/d2/releases/download/v0.11.0/d2-v0.11.0-linux-amd64.tar.gz | tar -xz -C /tmp \
 && install /tmp/d2-v0.11.0/bin/d2 /usr/local/bin/d2 && rm -rf /tmp/d2-v0.11.0
COPY desk.tgz /tmp/desk.tgz
RUN npm install -g /tmp/desk.tgz @anthropic-ai/claude-code && rm /tmp/desk.tgz
COPY start desk-setup browser.json /opt/desk/
RUN ln -s /opt/desk/start /usr/local/bin/desk-start && ln -s /opt/desk/desk-setup /usr/local/bin/desk-setup
USER node
WORKDIR /home/node
ENV XDG_RUNTIME_DIR=/tmp DISABLE_AUTOUPDATER=1 PLAYWRIGHT_MCP_CONFIG=/opt/desk/browser.json
CMD ["desk-start"]
