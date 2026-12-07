# Relyk Chains: one compiled binary on a slim base. The first stage builds it from source; the image itself holds only
# the binary. Air-gapped? Build the binary on a connected machine (bun run build), or build this image there and carry
# it across with docker save / docker load (see docs/HOSTING.md, Run it in Docker).
# Pinned by digest so a rebuild gets the same bases; update both together.
FROM oven/bun:1.4@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /src
COPY package.json bun.lock tsconfig.json ./
COPY web/package.json web/bun.lock web/
RUN bun install --frozen-lockfile
COPY server server
COPY shared shared
COPY scripts scripts
COPY web web
# BuildKit sets TARGETARCH; the classic builder (e.g. colima without buildx) leaves it empty, so fall back to this
# stage's own architecture, which is the image's when nothing is cross-built.
ARG TARGETARCH
RUN arch="${TARGETARCH:-$(uname -m)}"; case "$arch" in arm64|aarch64) arch=arm64;; *) arch=x64;; esac \
 && bun scripts/build.ts "linux-$arch" \
 && cp dist/relyk-chains-linux-* /relyk-chains

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
COPY --from=build /relyk-chains /usr/local/bin/relyk-chains

# PLANNER_* keeps its name from before the rename so existing setups still work.
ENV PLANNER_HOST=0.0.0.0 \
    PLANNER_PORT=8080 \
    PLANNER_DATA=/data

RUN mkdir /data && chown 10001:0 /data && chmod 770 /data
VOLUME ["/data"]
EXPOSE 8080
USER 10001

# bash's /dev/tcp, so the image needs no curl or wget.
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/$PLANNER_PORT && printf 'GET /api/health HTTP/1.1\\r\\nHost: localhost\\r\\nConnection: close\\r\\n\\r\\n' >&3 && head -n1 <&3 | grep -q ' 200 '"]

CMD ["relyk-chains"]
