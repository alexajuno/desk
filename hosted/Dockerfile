FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git jq less openssh-client procps ripgrep \
 && rm -rf /var/lib/apt/lists/*
COPY desk.tgz /tmp/desk.tgz
RUN npm install -g /tmp/desk.tgz @anthropic-ai/claude-code && rm /tmp/desk.tgz
COPY start /usr/local/bin/desk-start
USER node
WORKDIR /home/node
ENV XDG_RUNTIME_DIR=/tmp DISABLE_AUTOUPDATER=1
CMD ["desk-start"]
