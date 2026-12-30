FROM oven/bun:1.5

WORKDIR /harness

COPY package.json ./
RUN bun install --no-cache

COPY src ./src

ENV SUPABASE_URL=http://host.docker.internal:54321
ENV RESULTS_DIR=/results

VOLUME ["/results"]

CMD ["bun", "run", "src/index.ts"]
