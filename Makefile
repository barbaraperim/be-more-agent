.PHONY: install dev dev-mock diag pi-deploy test-gemini backend frontend test lint format build start map interior babi-interior uba-taverna peru-restaurant unesp-library worldmap cooking wakeword status logs restart update rollback kiosk-on kiosk-off maintenance-on maintenance-off

PY := backend/.venv/bin/python

install: ## Create the backend venv and install all dependencies
	cd backend && python3 -m venv .venv && .venv/bin/pip install -e ".[dev,gemini,voice]"
	cd frontend && npm install

wakeword: ## Download the "Hey BMO" wake word models (openWakeWord; Hey Jarvis as fallback) and the Silero VAD
	./scripts/fetch-wakeword-models.sh

dev: ## Run backend + frontend with live reload (http://localhost:5173)
	./scripts/dev.sh

dev-mock: ## Like dev, but with the offline mock AI and speech-to-text (no key, no internet)
	BMO_LLM_PROVIDER=mock BMO_STT_PROVIDER=mock ./scripts/dev.sh

backend: ## Run only the backend (auto-reload)
	cd backend && .venv/bin/uvicorn app.main:app --reload

frontend: ## Run only the frontend dev server
	cd frontend && npm run dev

test: ## Run all tests
	cd backend && .venv/bin/pytest
	cd frontend && npm test

test-gemini: ## Optional live test against the real Gemini API (needs GEMINI_API_KEY; uses 1-2 requests)
	cd backend && set -a && { [ ! -f ../.env ] || . ../.env; } && set +a && BMO_TEST_GEMINI=1 .venv/bin/pytest tests/test_assistant_gemini.py -k live -v

lint: ## Lint, format-check and type-check everything
	cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check .
	cd frontend && npm run lint && npm run format:check && npm run typecheck

format: ## Auto-format everything
	cd backend && .venv/bin/ruff format . && .venv/bin/ruff check --fix .
	cd frontend && npm run format

build: ## Build the frontend for production (served by the backend; on the Pi use make update, which also writes the build manifest)
	cd frontend && npm run build

start: build ## Production-style single process (http://localhost:8000)
	cd backend && BMO_ENV=production .venv/bin/python -m app

diag: ## Device diagnostics (is this Raspberry Pi ready to be BMO?)
	cd backend && .venv/bin/python -m app.device.diagnostics

pi-deploy: ## Build the screen and copy BMO to a Pi that is not a git clone (PI=user@host; first time: ARGS=--install). A git clone: git pull there, then make update
	./scripts/pi/deploy.sh $(ARGS)

# --- On the Raspberry Pi (scripts/pi/bmo.sh; docs/production.md) ------------------------

status: ## [Pi] Backend, health, kiosk, code and last deployments
	./scripts/pi/bmo.sh status

logs: ## [Pi] Follow the backend's logs (make logs ARGS=kiosk for the kiosk's)
	./scripts/pi/bmo.sh logs -f $(ARGS)

restart: ## [Pi] Restart the backend and wait until it answers
	./scripts/pi/bmo.sh restart

update: ## [Pi] After you updated the code (git pull): rebuild, migrate, restart (no git, no sudo)
	./scripts/pi/bmo.sh update

rollback: ## [Pi] Back to the previous deployment (asks first)
	./scripts/pi/bmo.sh rollback $(ARGS)

kiosk-on: ## [Pi] Chromium full screen on BMO's display
	./scripts/pi/bmo.sh kiosk on

kiosk-off: ## [Pi] Close the kiosk: the desktop shows (stays off after a reboot)
	./scripts/pi/bmo.sh kiosk off

maintenance-on: ## [Pi] "Em manutenção" on the screen; the backend may stop freely
	./scripts/pi/bmo.sh maintenance on

maintenance-off: ## [Pi] Back to BMO on the screen
	./scripts/pi/bmo.sh maintenance off

map: ## Regenerate the overworld tileset + Tiled map (refuses to overwrite hand edits; needs Pillow)
	python3 frontend/game-design/generator/build_overworld.py

worldmap: ## Regenerate the world map art and discovery sounds from the exported overworld (safe to re-run)
	python3 frontend/game-design/generator/build_worldmap.py

interior: ## Regenerate Luís's apartment (tiles, Tiled map, effect sprites; refuses to overwrite hand edits)
	python3 frontend/game-design/generator/build_interior.py

babi-interior: ## Regenerate Princess Babi's apartment (tiles, Tiled map, effect sprites and sounds; refuses to overwrite hand edits)
	python3 frontend/game-design/generator/build_babi_interior.py

uba-taverna: ## Regenerate the UBA Taverna (tiles, Tiled map, patrons, lights, effects and sounds; refuses to overwrite hand edits)
	python3 frontend/game-design/generator/build_uba_taverna.py

peru-restaurant: ## Regenerate the Peruvian restaurant (tiles, Tiled map, cast, lights, dishes, effects and sounds; refuses to overwrite hand edits)
	python3 frontend/game-design/generator/build_peru_restaurant.py

unesp-library: ## Regenerate the UNESP library and its dungeon (tiles, both Tiled maps, cast, lights, effects and sounds; refuses to overwrite hand edits)
	python3 frontend/game-design/generator/build_unesp_library.py

cooking: ## Regenerate the cooking minigame art and sounds (counters, utensils, ingredients, board cuts; safe to re-run)
	python3 frontend/game-design/generator/cooking_fx.py
