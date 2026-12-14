FROM oven/bun:canary-debian AS builder

WORKDIR /app

COPY . .

RUN bun install --frozen-lockfile

# selflare only creates bindings for the names in wrangler.toml [vars], so the
# runtime-only ones have to be declared here for workerd to pass them through.
# They are left out of wrangler.toml itself because on Cloudflare they are
# secrets, and a var of the same name would collide with them.
RUN sed -i '/^\[vars\]/a CONFIG=""\nTARGETS=""\nGITHUB_WEBHOOK_SECRET=""\nAWAIT_ERRORS=false\nHIDE_DETAILS_BODY=false' wrangler.toml

RUN bun run docker:build

FROM jacoblincool/workerd:latest

COPY --from=builder /app/worker.capnp ./worker.capnp

EXPOSE 8080/tcp
CMD ["serve", "--experimental", "--binary", "worker.capnp"]
