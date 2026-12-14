.PHONY: setup index evaluate pages check test-api

setup:
	python -m pip install -r requirements-dev.txt
	npm ci --prefix web

index:
	python -m atlas.assets
	python -m atlas.build

evaluate:
	python -m atlas.benchmark

pages:
	python -m atlas.assets --web
	python -m atlas.export
	npm --prefix web run build

check:
	ruff check atlas tests
	ruff format --check atlas tests
	python -m pytest -q
	npm --prefix web run check
	npm --prefix web test

test-api:
	docker compose up --build -d --wait
	BASE_URL=http://127.0.0.1:$${ATLAS_PORT:-8000}/ TEST_API=1 npm --prefix web test
