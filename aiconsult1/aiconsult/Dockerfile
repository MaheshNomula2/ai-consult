FROM node:22-bookworm-slim AS frontend-build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.25.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig*.json vite.config.ts vitest.config.ts ./
COPY frontend/package.json ./frontend/package.json
COPY frontend ./frontend
COPY task2-inbox ./task2-inbox
RUN pnpm install --frozen-lockfile && pnpm build

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 API_PORT=3000
COPY pyproject.toml ./
COPY api ./api
RUN pip install --no-cache-dir .
COPY --from=frontend-build /app/dist ./dist
COPY data ./data
EXPOSE 3000
CMD ["sh", "-c", "uvicorn api.app.main:app --host 0.0.0.0 --port ${PORT:-3000}"]
