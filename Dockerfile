FROM node:22-slim AS frontend
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN VITE_API=true npm run build

FROM python:3.13-slim AS resources
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY sources.json ./
COPY atlas/__init__.py atlas/assets.py ./atlas/
RUN python -m atlas.assets

FROM resources AS archive
COPY atlas/encode.py atlas/build.py atlas/corrections.json ./atlas/
RUN ATLAS_THREADS=2 python -m atlas.build

FROM archive AS server
COPY atlas/ ./atlas/
COPY evaluation/ ./evaluation/
COPY --from=frontend /web/dist ./web/dist/
USER 10001
EXPOSE 8000
CMD ["uvicorn", "atlas.api:app", "--host", "0.0.0.0", "--port", "8000"]
