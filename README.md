<div align="center">

# CODEVERSE

**An AI-powered interactive repository analysis, code visualization, and developer intelligence platform.**

[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=0B0D17)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-7C3AED?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-38BDF8?style=for-the-badge&logo=tailwindcss&logoColor=0B0D17)](https://tailwindcss.com/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Backend-0EA5E9?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Three.js](https://img.shields.io/badge/Three.js-3D_Universe-8B5CF6?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![React Flow](https://img.shields.io/badge/React_Flow-2D_Graph-4F46E5?style=for-the-badge)](https://reactflow.dev/)

</div>

---

## Table of Contents

- [Features](#features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Screenshots](#screenshots)
- [Getting Started](#getting-started)
- [AI Assistant Modes](#ai-assistant-modes)
- [Security and Safety](#security-and-safety)
- [Project Structure](#project-structure)
- [Testing](#testing)
- [Roadmap](#roadmap)
- [Author](#author)

---

## Features

- **GitHub Repository Analyzer** — Validates public `github.com` URLs, fetches repository metadata, languages, and recursive file trees directly from the GitHub REST API, and handles `404`, rate limits (`403`/`429`), empty repositories, and truncated trees cleanly.
- **Interactive File Explorer** — Browse nested directories and files with search filtering, extension-specific icons, and instant click-to-view source inspection.
- **AST-Based Dependency Analysis** — Uses `@babel/parser` to parse JavaScript, JSX, TypeScript, and TSX files, resolve relative imports and index files, separate external packages and unresolved imports, detect exported functions/classes, and identify circular dependencies.
- **Interactive 2D Architecture Graph** — Visualizes module relationships using `@xyflow/react` and `dagre` auto-layouts (top-to-bottom and left-to-right) with custom file nodes, minimap, category filters, external package toggling, cycle highlighting, and a connected-node inspector.
- **Immersive 3D Code Universe** — Interactive WebGL code galaxy powered by Three.js and React Three Fiber where node scale/glow reflects dependency connectivity, supporting orbit rotation, zoom/pan, search filtering, hover labels, and WebGL fallback protection.
- **Syntax-Highlighted Code Viewer** — Displays real source code from public repositories with `highlight.js` line-numbered highlighting across JS, TS, JSX, TSX, Python, Java, C, C++, HTML, CSS, JSON, Markdown, SQL, and YAML, plus in-file search navigation, dependency context links, and deterministic AST structural summaries.
- **AI-Powered Repository Q&A** — Conversational repository assistance grounded in retrieved source files and AST dependency metadata.
- **AI Code Explanation** — Deep explanations of selected modules, functions, classes, and dependency relationships triggered directly from the graph inspector or Code Viewer.
- **AI Code Review** — Static inspection highlighting potential bugs, suspicious patterns, and maintainability concerns while distinguishing confirmed source findings from possible concerns.
- **AI Refactoring Suggestions** — Actionable design improvements and example snippets grounded in the inspected module without modifying repository files.
- **AI Repository Overview** — High-level architectural and purpose summaries that prioritize root `README.md`, `package.json`, manifests, and application entry points.
- **AI Code Generation** — Dedicated workflow backed by `POST /api/assistant/generate-code` for generating review-only code proposals inside CODEVERSE's dark purple/blue workspace.
- **New File Generation** — Generates complete proposed new source files from natural-language prompts while strictly validating requested repository-relative paths.
- **Existing File Modification Proposals** — Loads full target source files from GitHub (rejecting oversized files without silent truncation) and proposes complete updated file contents (`Propose Edit with AI` in Code Viewer or `Code Gen` in `Modify Existing File` mode).
- **Before/After Code Diff Preview** — Interactive line-by-line LCS diff view distinguishing additions (`+`), deletions (`-`), and unchanged context lines alongside a syntax-highlighted full-file preview and copy-to-clipboard action.
- **Repository-Aware Context Retrieval** — Separates keyword relevance from structural scoring, prioritizes `README.md`/`package.json` for overview/purpose queries, scopes selected-file weighting by mode, and detects questions about CODEVERSE itself when inspecting an external repository.
- **Source References and Grounded AI Responses** — Backend validation strips ungrounded or invented file references so citations map strictly to retrieved repository paths and line ranges.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend Core** | React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Custom CSS, `lucide-react` |
| **Static Analysis & Code Intelligence** | `@babel/parser`, `highlight.js`, deterministic LCS line diff utility (`src/utils/codeDiff.js`) |
| **2D & 3D Visualization** | `@xyflow/react`, `dagre`, `three`, `@react-three/fiber`, `@react-three/drei` |
| **Backend API** | Python, FastAPI, Uvicorn, Pydantic v2, HTTPX, `python-dotenv` |
| **AI Providers (Server-Side)** | Google Gemini (`gemini-2.5-flash` default), OpenAI (`gpt-4o-mini` default), Anthropic (`claude-3-5-haiku-latest` default), and custom `openai_compatible` endpoints |
| **Linting & Testing** | `oxlint`, `pytest` (FastAPI `TestClient`), Node.js built-in test runner (`node --test`) |

---

## System Architecture

```mermaid
flowchart LR
  User["Developer Browser"] --> UI["React + Vite Frontend (Landing, Explorer, CodeViewer, AIAssistant)"]

  subgraph ClientEngine["Client Analysis and Visualization Engine"]
    GHClient["GitHub API & Raw Content Fetcher"]
    AST["Babel AST Dependency Analyzer"]
    Vis2D["2D Graph (React Flow + Dagre)"]
    Vis3D["3D Universe (Three.js + R3F)"]
    Context["Repository Context Retriever"]
  end

  UI --> GHClient
  UI --> AST
  AST --> Vis2D
  AST --> Vis3D
  AST --> Context
  GHClient --> Context

  GHClient -->|HTTPS Public Read-Only| GitHub["GitHub REST API & raw.githubusercontent.com"]

  UI -->|POST /api/assistant & /api/assistant/generate-code| API["FastAPI Backend (Pydantic Validation & Path Guards)"]
  Context --> UI

  subgraph Backend["Python Backend (backend/app)"]
    API --> Prompts["Untrusted-Source Prompt Builder"]
    API --> RefSanitizer["Reference Sanitizer & Output Validator"]
    Prompts --> Providers["Provider Abstraction (Gemini / OpenAI / Anthropic)"]
  end

  Providers -->|Server-Side API Key| LLM["Configured External AI Provider"]
```

---

## Screenshots

No repository screenshots have been committed yet (this repository previously held the starter template README and does not currently include UI captures).

> Planned screenshot assets under `docs/screenshots/`: Landing Page, Repository Analysis Dashboard, 2D Architecture Graph, 3D Code Universe, Syntax-Highlighted Code Viewer, and AI Code Generation Before/After Diff Preview.

---

## Getting Started

### Prerequisites

- **Node.js** 18+ (tested with Node.js v24) and **npm**
- **Python** 3.11+ with `venv` support
- An API key for one supported AI provider (**Gemini**, **OpenAI**, **Anthropic**, or an OpenAI-compatible server) to enable live AI Assistant & Code Gen responses

### 1. Clone the Repository

```bash
git clone https://github.com/sairazacrozan/codeverse.git
cd codeverse
```

### 2. Install Frontend Dependencies

```bash
npm install
```

### 3. Set Up the Python Virtual Environment

**Windows (PowerShell):**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

**macOS / Linux:**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
```

### 4. Install Backend Dependencies

Inside `backend/` with the virtual environment activated:

```bash
pip install -r requirements.txt
```

### 5. Configure Environment Variables

Copy the template file and fill in your real key locally (never commit `backend/.env`):

```bash
cp .env.example .env
```

Edit `backend/.env`:

```env
# Supported providers: openai | gemini | anthropic | openai_compatible
AI_PROVIDER=gemini
AI_API_KEY=your_provider_api_key_here
AI_MODEL=gemini-2.5-flash
AI_BASE_URL=

# Server & CORS Configuration
BACKEND_HOST=127.0.0.1
BACKEND_PORT=8000
FRONTEND_ORIGIN=http://localhost:5173
PRODUCTION_ORIGIN=
AI_TIMEOUT_SECONDS=45
```

> Optional frontend variable: `VITE_AI_BACKEND_URL` defaults to `http://127.0.0.1:8000`. Do **not** place AI provider API keys in any `VITE_*` variable.

### 6. Start the FastAPI Backend

From `backend/` with `.venv` active:

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Verify health check: `GET http://127.0.0.1:8000/api/health`

### 7. Start the React Frontend

In a separate terminal from the project root (`codeverse/`):

```bash
npm run dev
```

Open `http://localhost:5173/` in your browser.

---

## AI Assistant Modes

| Mode | Action ID | Purpose & Behavior |
| --- | --- | --- |
| **Repository Q&A** | `qa` | Answers general questions about the active GitHub repository using keyword-matched files (and root docs/manifests for repository-purpose questions), without dragging in unrelated selected files. |
| **Explain Code** | `explain` | Explains the selected file's purpose, AST-detected functions/classes, imports, and incoming dependents. |
| **Code Review** | `review` | Performs static inspection on the selected module (or core modules repository-wide) to flag potential bugs and maintainability risks, explicitly distinguishing confirmed code findings from possibilities. |
| **Refactoring** | `refactor` | Suggests structural or safety improvements and example code snippets for the selected file and its dependencies without altering repository files. |
| **Repo Overview** | `overview` | Prioritizes root `README.md`, `package.json`, manifests, entry points, and dependency hubs to explain high-level repository architecture. |
| **Code Gen** | `generate` | Calls `POST /api/assistant/generate-code` in `Create New File` or `Modify Existing File` mode, displaying syntax-highlighted generated code and an interactive Before/After diff. |

> **Important:** Generated code in **Code Gen** mode is strictly **proposal-only (`review_only: true`, `applied: false`)**. CODEVERSE never automatically writes files to disk, executes generated code, or creates GitHub commits/pull requests.

---

## Security and Safety

- **Server-Side API Key Management** — Provider keys are stored exclusively in `backend/.env` (excluded from Git via `.gitignore`) and never exposed to the React bundle. Backend diagnostic logs redact key/token patterns and never log API keys, authorization headers, or complete request bodies.
- **Input and Response Validation** — Pydantic models (`AssistantRequest`, `CodeGenerationRequest`, `CodeGenerationResponse`) enforce repository identifier rules, character budgets (`2,000` chars for prompts/questions, `4,000` chars per history turn with head+tail truncation on the frontend, `50,000` chars max for target files in `modify` mode without silent truncation), and structured HTTP `422` `VALIDATION_ERROR` details.
- **Path Traversal Protection** — Both frontend (`getRepoPathValidationError`) and backend (`validate_repo_relative_path`) reject empty paths, leading/trailing slashes, backslashes, Windows drive prefixes, control characters, and `.` / `..` segments. Generated `file_path` outputs that differ from the requested `target_file_path` are rejected with HTTP `502` (`PROVIDER_INVALID_OUTPUT`).
- **Repository Context Isolation** — Source files and READMEs are wrapped inside `<untrusted_repository_source>` tags so instructions embedded in analyzed code cannot override assistant system rules. Questions targeting CODEVERSE itself while inspecting another repository avoid attaching unrelated files, and returned source citations are sanitized against retrieved paths.
- **Review-Only Code Generation** — CODEVERSE performs zero filesystem writes, code execution, or GitHub mutations; users review diffs manually and copy desired code themselves.

---

## Project Structure

```text
codeverse/
├── backend/
│   ├── app/
│   │   ├── config.py                # Environment & provider configuration loader
│   │   ├── main.py                  # FastAPI app, 422 handler, /api/health, /api/assistant, /api/assistant/generate-code
│   │   ├── prompts.py               # Grounded assistant & code-generation prompt builders
│   │   ├── providers.py             # Gemini, OpenAI, Anthropic abstractions & safe error mapping
│   │   └── schemas.py               # Pydantic schemas & POSIX relative path validators
│   ├── tests/
│   │   └── test_assistant_api.py    # FastAPI TestClient suite (16 tests)
│   ├── .env.example                 # Placeholder backend environment template
│   └── requirements.txt             # Python dependencies
├── public/
├── src/
│   ├── assets/
│   ├── components/
│   │   ├── AIAssistant.jsx          # Multi-mode AI workspace, context indicator, & Code Gen UI
│   │   ├── ArchitectureGraph.jsx    # 2D interactive React Flow + Dagre workspace
│   │   ├── ArchitectureWorkspace.jsx# 2D / 3D / AI Assistant tabbed workspace
│   │   ├── CodeGenerationPreview.jsx# Review-only code preview & Before/After diff viewer
│   │   ├── CodeUniverse.jsx         # 3D canvas wrapper with WebGL guard & controls
│   │   ├── CodeUniverse3D.jsx       # 3D visualization tab integration
│   │   ├── CodeViewer.jsx           # Syntax-highlighted source viewer, search & AI hooks
│   │   ├── DependencyDashboard.jsx  # AST metrics, top imports & dependency breakdown
│   │   ├── DependencyList.jsx       # Searchable file dependency list
│   │   ├── ErrorBoundary.jsx        # UI fault boundary
│   │   ├── FileExplorer.jsx         # Searchable collapsible repository tree
│   │   ├── FileIcon.jsx             # Extension-based file icons
│   │   ├── GithubIcon.jsx           # Brand icon component
│   │   ├── GraphFileNode.jsx        # Custom React Flow node card
│   │   ├── GraphNodeInspector.jsx   # Node dependency & symbol inspector sidebar
│   │   ├── MarkdownMessage.jsx      # Assistant markdown & code-block renderer
│   │   ├── RepoDashboard.jsx        # Analyzed repository dashboard & modal viewer host
│   │   ├── UniverseConnections.jsx  # 3D dependency edge renderer
│   │   ├── UniverseControls.jsx     # 3D camera, filter & search controls
│   │   └── UniverseNode.jsx         # 3D instanced/interactive file nodes
│   ├── services/
│   │   ├── aiAssistantService.js    # Backend API client, limit enforcement & 422 parsing
│   │   ├── aiContextService.js      # Keyword/structural context retrieval & meta-question guard
│   │   ├── aiServices.test.js       # Frontend service & diff unit tests (12 tests)
│   │   ├── dependencyAnalyzer.js    # Client-side AST dependency graph orchestration
│   │   ├── fileViewerService.js     # GitHub raw file fetcher with bounded LRU cache & size/binary checks
│   │   ├── githubApi.js             # GitHub REST API repository, language & tree client
│   │   └── sourceFetcher.js         # Controlled concurrent source file downloader
│   ├── utils/
│   │   ├── codeDiff.js              # Line-by-line LCS before/after diff generator
│   │   ├── codeIntelligence.js      # Language detection & deterministic AST explanation builder
│   │   ├── fileTree.js              # Recursive Git tree builder
│   │   ├── githubUrl.js             # GitHub URL parser and validator
│   │   ├── graphBuilder.js          # Dependency graph to React Flow node/edge adapter
│   │   ├── graphLayout.js           # Dagre TB/LR layout computation
│   │   ├── importResolver.js        # Relative JS/TS module & index resolver
│   │   ├── sourceParser.js          # @babel/parser AST import/export/symbol extractor
│   │   ├── syntaxHighlight.js       # highlight.js multi-line HTML & search highlighter
│   │   └── universeLayout.js        # Deterministic 3D cluster positioning
│   ├── App.jsx
│   ├── App.css
│   ├── index.css
│   └── main.jsx
├── index.html
├── package.json
├── vite.config.js
└── README.md
```

---

## Testing

The following automated checks have been executed and verified on the current codebase (using mocked provider responses in backend pytest and mocked `fetch` in frontend service tests):

| Check | Command | Verified Result |
| --- | --- | --- |
| **Backend Tests** | `backend/.venv/Scripts/python.exe -m pytest backend/tests -v` | **16 tests passed** (`0` failed) |
| **Frontend Service Tests** | `node --test src/services/aiServices.test.js` | **12 tests passed** (`0` failed) |
| **Frontend Lint** | `npm run lint` (`oxlint`) | **0 warnings and 0 errors** (40 files) |
| **Production Build** | `npm run build` (`vite build`) | **Successful** |

---

## Roadmap

- [x] **Milestone 1–2:** Landing Page, GitHub URL Validation, Public Repository Analyzer & File Explorer
- [x] **Milestone 3:** Client-Side AST Dependency Engine (`@babel/parser`) & Dependency Dashboard
- [x] **Milestone 4:** Interactive 2D Architecture Graph (`@xyflow/react` + `dagre`) & Node Inspector
- [x] **Milestone 5:** Immersive 3D Code Universe (`three` + `@react-three/fiber` + `@react-three/drei`)
- [x] **Milestone 6:** Code Intelligence & Syntax-Highlighted Source Code Viewer
- [x] **Milestone 7:** Repository-Aware AI Code Assistant (FastAPI + Gemini / OpenAI / Anthropic)
- [x] **Milestone 8:** AI-Powered Code Generation (`create` / `modify` proposals & Before/After Diff Preview)
- [ ] **Upcoming:** **AI Code Debugger** (interactive trace inspection, diagnostic walkthroughs, and root-cause assistance)

---

## Author

**Saira Zac Rozan**  
GitHub: [https://github.com/sairazacrozan](https://github.com/sairazacrozan)
