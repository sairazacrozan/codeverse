# CODEVERSE

### Explore. Visualize. Understand. Build.

An AI-powered developer intelligence platform that transforms GitHub repositories into interactive visual environments, enabling developers to explore, understand, analyze, and generate code.

![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![GitHub](https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini_AI-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)

---

## Overview

Understanding unfamiliar codebases can be challenging, especially when dealing with complex repositories, interconnected dependencies, and large project structures.

**CODEVERSE** simplifies this process by combining repository analysis, interactive architecture visualization, source code exploration, and artificial intelligence into a unified developer workspace.

From exploring repository architecture to generating context-aware code, CODEVERSE provides an intelligent and immersive development experience.

---

## Features

### GitHub Repository Analyzer

- Analyze public GitHub repositories using their URLs.
- Explore repository metadata and project structure.
- Identify programming languages and dependencies.
- Retrieve repository documentation and configuration files.

### Interactive File Explorer

- Navigate repository directories and files.
- Explore hierarchical project structures.
- View source files directly within the application.
- Access file-specific dependency information.

### AST-Based Dependency Analysis

- Analyze supported source files using Abstract Syntax Trees.
- Identify import and export relationships.
- Discover connections between project modules.
- Understand internal code dependencies.

### Interactive Architecture Graph

- Visualize repository architecture as an interactive 2D graph.
- Explore relationships between files and modules.
- Inspect individual nodes and dependencies.
- Navigate using zoom, pan, and layout controls.

### 3D Code Universe

- Transform repository architecture into an immersive 3D environment.
- Explore interconnected files as interactive nodes.
- Visualize complex dependency relationships.
- Switch between 2D and 3D architecture views.

### Code Intelligence and Viewer

- Syntax-highlighted source code.
- In-file search.
- Line numbers and code copying.
- File-level dependency insights.
- Direct integration with the AI Assistant.

### AI Code Assistant

An intelligent, repository-aware assistant designed to help developers understand and work with unfamiliar codebases.

| Mode | Description |
|---|---|
| Repository Q&A | Ask questions about the selected repository. |
| Explain Code | Understand source code and its functionality. |
| Code Review | Identify potential issues and improvements. |
| Refactoring | Receive code restructuring suggestions. |
| Repo Overview | Understand project purpose, features, and architecture. |
| Code Gen | Generate new files or propose modifications to existing files. |

### AI-Powered Code Generation

- Generate new source files using natural-language prompts.
- Propose modifications to existing files.
- Retrieve relevant repository context.
- Preview generated code with syntax highlighting.
- Compare original and proposed code through before/after diffs.
- View code additions and deletions.
- Copy generated code for manual integration.
- Validate repository-relative target paths.
- Access supporting source references.

Generated code is presented as review-only proposals, ensuring developers maintain complete control over repository modifications.

---

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, JavaScript, Vite |
| Styling | CSS, Tailwind CSS |
| Architecture Visualization | React Flow, Dagre |
| 3D Visualization | WebGL |
| Backend | Python, FastAPI, Uvicorn |
| Validation | Pydantic |
| AI Integration | Google Gemini, OpenAI, Anthropic, OpenAI-compatible providers |
| Syntax Highlighting | Highlight.js |
| Repository Integration | GitHub API |
| Testing | Pytest, Node.js Test Runner |
| Version Control | Git, GitHub |

---

## System Architecture

```mermaid
flowchart TD
    A[Developer] --> B[CODEVERSE Interface]
    B --> C[GitHub Repository Analyzer]
    C --> D[GitHub API]
    C --> E[Repository File Explorer]
    C --> F[AST Dependency Engine]

    F --> G[2D Architecture Graph]
    F --> H[3D Code Universe]

    E --> I[Code Intelligence Viewer]
    I --> J[AI Assistant]

    B --> J
    J --> K[Repository Context Retrieval]
    K --> L[FastAPI Backend]

    L --> M[AI Provider Layer]
    M --> N[Gemini]
    M --> O[OpenAI]
    M --> P[Anthropic]

    L --> Q[Validated AI Response]
    Q --> R[Code Explanation and Analysis]
    Q --> S[Code Generation Preview]
    S --> T[Manual Review]
```

---

## How It Works

1. Enter a public GitHub repository URL.
2. CODEVERSE retrieves repository metadata and source files.
3. The dependency engine analyzes supported source files.
4. Repository relationships are transformed into interactive architecture graphs.
5. Developers explore source code using the file explorer and code viewer.
6. The AI Assistant retrieves relevant repository context to answer questions.
7. Users can generate new code or request modifications.
8. Generated changes are presented as review-only proposals.

---

## Getting Started

### Prerequisites

- Node.js
- npm
- Python
- Git
- API key for a supported AI provider

### 1. Clone the Repository

```bash
git clone https://github.com/sairazacrozan/codeverse.git
cd codeverse
```

### 2. Install Frontend Dependencies

```bash
npm install
```

### 3. Set Up the Backend

```bash
cd backend
python -m venv .venv
```

**Windows PowerShell**

```powershell
.\.venv\Scripts\Activate.ps1
```

**Linux / macOS**

```bash
source .venv/bin/activate
```

Install backend dependencies:

```bash
pip install -r requirements.txt
```

### 4. Configure Environment Variables

Create a `.env` file inside the backend directory using `.env.example` as the reference.

Configure the required AI provider, model, API key, and backend settings.

Never commit your `.env` file or API credentials to GitHub.

### 5. Start the Backend

From the backend directory:

```bash
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Backend URL:

```text
http://127.0.0.1:8000
```

### 6. Start the Frontend

Open another terminal in the project root:

```bash
npm run dev
```

Frontend URL:

```text
http://localhost:5173
```

---

## Project Structure

```text
codeverse/
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── schemas.py
│   │   ├── prompts.py
│   │   └── providers.py
│   ├── tests/
│   │   └── test_assistant_api.py
│   ├── .env.example
│   └── requirements.txt
│
├── src/
│   ├── components/
│   │   ├── RepoDashboard.jsx
│   │   ├── FileExplorer.jsx
│   │   ├── DependencyList.jsx
│   │   ├── ArchitectureWorkspace.jsx
│   │   ├── ArchitectureGraph.jsx
│   │   ├── GraphFileNode.jsx
│   │   ├── GraphNodeInspector.jsx
│   │   ├── CodeUniverse.jsx
│   │   ├── CodeUniverse3D.jsx
│   │   ├── UniverseNode.jsx
│   │   ├── UniverseControls.jsx
│   │   ├── CodeViewer.jsx
│   │   ├── AIAssistant.jsx
│   │   ├── MarkdownMessage.jsx
│   │   └── CodeGenerationPreview.jsx
│   │
│   ├── services/
│   │   ├── githubApi.js
│   │   ├── sourceFetcher.js
│   │   ├── fileViewerService.js
│   │   ├── aiContextService.js
│   │   ├── aiAssistantService.js
│   │   └── aiServices.test.js
│   │
│   ├── utils/
│   │   └── codeDiff.js
│   │
│   ├── App.jsx
│   └── index.css
│
├── .gitignore
├── package.json
├── vite.config.js
└── README.md
```

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Check backend health. |
| POST | `/api/assistant` | Process repository-aware AI requests. |
| POST | `/api/assistant/generate-code` | Generate review-only code proposals. |

---

## Security and Reliability

- Server-side API key management.
- Strict request and response validation.
- Repository-relative file path validation.
- Path traversal protection.
- Repository context isolation.
- Bounded AI context retrieval.
- Grounded source references.
- Structured provider error handling.
- Repository source treated as untrusted input.
- Human-reviewed code generation.
- No automatic code execution or repository modification.

---

## Testing

**Backend Tests**

```bash
cd backend
python -m pytest tests -v
```

**Frontend Tests**

```bash
node --test src/services/aiServices.test.js
```

**Lint**

```bash
npm run lint
```

**Production Build**

```bash
npm run build
```

### Verification Results

| Test | Result |
|---|---|
| Backend Tests | 16 Passed |
| Frontend Tests | 12 Passed |
| Lint | 0 Errors, 0 Warnings |
| Production Build | Successful |

---

## Author

### Saira Zac Rozan

B.Tech Student | Developer | AI/ML Enthusiast

[![GitHub](https://img.shields.io/badge/GitHub-sairazacrozan-181717?style=for-the-badge&logo=github)](https://github.com/sairazacrozan)

---

## Support

If you find CODEVERSE interesting or useful, consider giving the repository a star.

---

**CODEVERSE — A new dimension of understanding code.**