FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400

# ssh-keygen verifies the operator-signed account-erase requests (TC_MCP_ERASE_OPERATOR_KEY).
RUN apk add --no-cache openssh-keygen

ARG TINYCLOUD_MCP_VERSION=latest
RUN npm install --global "@tinycloud/mcp@${TINYCLOUD_MCP_VERSION}" \
  && command -v tinycloud-mcp-http

ENV NODE_ENV=production
ENV TC_MCP_STATE_DIR=/var/lib/tinycloud-mcp
RUN mkdir -p "$TC_MCP_STATE_DIR" && chown node:node "$TC_MCP_STATE_DIR"

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/healthz || exit 1
CMD ["tinycloud-mcp-http"]
