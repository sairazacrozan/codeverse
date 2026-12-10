import test from "node:test";
import assert from "node:assert/strict";
import {
  AssistantServiceError,
  extractExplicitTargetPathFromPrompt,
  getRepoPathValidationError,
  MAX_CONTEXT_REASON_CHARS,
  MAX_HISTORY_TURN_CHARS,
  MAX_PRIMARY_LANGUAGE_CHARS,
  MAX_QUESTION_CHARS,
  MAX_REPO_DESCRIPTION_CHARS,
  MAX_TARGET_CODE_CHARS,
  parseBackendErrorResponse,
  prepareHistoryForRequest,
  requestCodeGeneration,
  sendAssistantRequest,
} from "./aiAssistantService.js";
import { computeLineDiff } from "../utils/codeDiff.js";
import {
  detectCodeverseMetaQuestion,
  retrieveRepositoryContext,
  selectContextCandidates,
} from "./aiContextService.js";

const ZUSTAND_REPO = {
  owner: "pmndrs",
  name: "zustand",
  fullName: "pmndrs/zustand",
  defaultBranch: "main",
  description: "Bear necessities for state management in React",
  primaryLanguage: "TypeScript",
};

const ZUSTAND_TREE = [
  { path: "package.json", type: "blob", size: 1200 },
  { path: "README.md", type: "blob", size: 4200 },
  { path: "src/vanilla.ts", type: "blob", size: 3200 },
  { path: "src/react.ts", type: "blob", size: 2800 },
  { path: "src/middleware/persist.ts", type: "blob", size: 5100 },
  { path: "tests/basic.test.tsx", type: "blob", size: 3900 },
];

const ZUSTAND_DEPS = {
  nodes: [
    {
      path: "src/vanilla.ts",
      incomingCount: 5,
      outgoingCount: 0,
      imports: [],
      incomingFrom: [{ source: "src/react.ts" }],
    },
    {
      path: "src/react.ts",
      incomingCount: 2,
      outgoingCount: 1,
      imports: [{ classification: "internal", resolvedPath: "src/vanilla.ts" }],
      incomingFrom: [],
    },
    {
      path: "src/middleware/persist.ts",
      incomingCount: 1,
      outgoingCount: 1,
      imports: [{ classification: "internal", resolvedPath: "src/vanilla.ts" }],
      incomingFrom: [],
    },
  ],
};

test("parseBackendErrorResponse extracts structured and FastAPI array 422 details", () => {
  const structured = parseBackendErrorResponse(422, {
    code: "VALIDATION_ERROR",
    detail: "Request validation failed (history.1.content: String should have at most 4000 characters).",
    errors: [
      {
        field: "history.1.content",
        message: "String should have at most 4000 characters",
        type: "string_too_long",
      },
    ],
  });
  assert.equal(structured.code, "VALIDATION_ERROR");
  assert.match(structured.detail, /history\.1\.content/);
  assert.equal(structured.validationErrors.length, 1);

  const rawFastApi = parseBackendErrorResponse(422, {
    detail: [
      {
        loc: ["body", "question"],
        msg: "String should have at most 2000 characters",
        type: "string_too_long",
      },
    ],
  });
  assert.equal(rawFastApi.code, "VALIDATION_ERROR");
  assert.match(rawFastApi.detail, /question: String should have at most 2000 characters/);
  assert.equal(rawFastApi.validationErrors[0].field, "question");
});

test("prepareHistoryForRequest truncates oversized turns while preserving opening and recent context", () => {
  const head = "HEADER_START: Refactoring overview for store creator.";
  const middle = "m".repeat(5000);
  const tail = "RECENT_TAIL: Keep createStore signature compatible with middleware.";
  const history = prepareHistoryForRequest([
    { role: "user", content: "   " },
    { role: "assistant", content: `${head}\n${middle}\n${tail}` },
  ]);

  assert.equal(history.length, 1);
  assert.ok(history[0].content.length <= MAX_HISTORY_TURN_CHARS);
  assert.match(history[0].content, /HEADER_START/);
  assert.match(history[0].content, /RECENT_TAIL/);
});

test("sendAssistantRequest rejects oversized questions locally and clamps metadata/reasons", async () => {
  await assert.rejects(
    () =>
      sendAssistantRequest({
        repository: ZUSTAND_REPO,
        action: "qa",
        question: "x".repeat(MAX_QUESTION_CHARS + 1),
      }),
    (err) => err instanceof AssistantServiceError && err.code === "VALIDATION_ERROR"
  );

  let capturedBody = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        answer: "ok",
        references: [],
        action: "qa",
        provider: "gemini",
        model: "gemini-2.5-flash",
        retrieved_files: [],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  try {
    await sendAssistantRequest({
      repository: {
        ...ZUSTAND_REPO,
        description: "d".repeat(MAX_REPO_DESCRIPTION_CHARS + 200),
        primaryLanguage: "L".repeat(MAX_PRIMARY_LANGUAGE_CHARS + 40),
      },
      action: "qa",
      question: "Where is persist implemented?",
      contextFiles: [
        {
          path: "src/middleware/persist.ts",
          language: "TypeScript",
          start_line: 1,
          end_line: 10,
          content: "export const persist = () => {};",
          reason: "r".repeat(MAX_CONTEXT_REASON_CHARS + 100),
        },
      ],
      history: [{ role: "assistant", content: "h".repeat(MAX_HISTORY_TURN_CHARS + 500) }],
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.ok(capturedBody);
  assert.ok(capturedBody.repository.description.length <= MAX_REPO_DESCRIPTION_CHARS);
  assert.ok(capturedBody.repository.primary_language.length <= MAX_PRIMARY_LANGUAGE_CHARS);
  assert.ok(capturedBody.context_files[0].reason.length <= MAX_CONTEXT_REASON_CHARS);
  assert.ok(capturedBody.history[0].content.length <= MAX_HISTORY_TURN_CHARS);
});

test("unrelated questions do not retrieve previously selected src/vanilla.ts", () => {
  const metaResult = selectContextCandidates({
    repo: ZUSTAND_REPO,
    treeItems: ZUSTAND_TREE,
    dependencyResult: ZUSTAND_DEPS,
    question: "Diagnose HTTP 422 backend validation error in schemas.py",
    selectedFile: "src/vanilla.ts",
    action: "qa",
  });

  assert.equal(metaResult.meta.isCodeverseMetaQuestion, true);
  assert.equal(metaResult.meta.usedSelectedFile, false);
  assert.equal(metaResult.candidates.length, 0);

  const offTopicResult = selectContextCandidates({
    repo: ZUSTAND_REPO,
    treeItems: ZUSTAND_TREE,
    dependencyResult: ZUSTAND_DEPS,
    question: "Why does PostgreSQL vacuum lock tables?",
    selectedFile: "src/vanilla.ts",
    action: "qa",
  });

  assert.equal(offTopicResult.meta.usedSelectedFile, false);
  assert.equal(offTopicResult.candidates.length, 0);
});

test("explain, review, and refactor actions prioritize the selected file and its neighbors", () => {
  for (const action of ["explain", "review", "refactor"]) {
    const result = selectContextCandidates({
      repo: ZUSTAND_REPO,
      treeItems: ZUSTAND_TREE,
      dependencyResult: ZUSTAND_DEPS,
      question:
        action === "explain"
          ? "Explain the selected file."
          : action === "review"
            ? "Find potential bugs in this module."
            : "Suggest a cleaner refactoring.",
      selectedFile: "src/vanilla.ts",
      action,
    });

    assert.equal(result.meta.usedSelectedFile, true);
    assert.equal(result.candidates[0].path, "src/vanilla.ts");
    assert.ok(result.candidates.some((c) => c.path === "src/react.ts"));
  }
});

test("detectCodeverseMetaQuestion distinguishes CODEVERSE questions from actual Codeverse repo", () => {
  assert.equal(
    detectCodeverseMetaQuestion({
      question: "Why did CODEVERSE return HTTP 422?",
      repo: ZUSTAND_REPO,
      keywordMatchCount: 0,
    }),
    true
  );

  assert.equal(
    detectCodeverseMetaQuestion({
      question: "Why did CODEVERSE return HTTP 422?",
      repo: { owner: "user", name: "codeverse", fullName: "user/codeverse" },
      keywordMatchCount: 0,
    }),
    false
  );
});

test("overview mode prioritizes root README.md, package.json, and entry points even with selected file and hubs", () => {
  const crowdedTree = [
    { path: "examples/demo/package.json", type: "blob", size: 400 },
    { path: "packages/sub/README.md", type: "blob", size: 500 },
    { path: "src/vanilla.ts", type: "blob", size: 3200 },
    { path: "src/index.ts", type: "blob", size: 900 },
    { path: "src/hub1.ts", type: "blob", size: 1200 },
    { path: "src/hub2.ts", type: "blob", size: 1200 },
    { path: "src/hub3.ts", type: "blob", size: 1200 },
    { path: "src/hub4.ts", type: "blob", size: 1200 },
    { path: "src/hub5.ts", type: "blob", size: 1200 },
    { path: "src/hub6.ts", type: "blob", size: 1200 },
    { path: "src/hub7.ts", type: "blob", size: 1200 },
    { path: "src/hub8.ts", type: "blob", size: 1200 },
    { path: "README.md", type: "blob", size: 4200 },
    { path: "package.json", type: "blob", size: 1200 },
  ];
  const crowdedDeps = {
    nodes: [
      { path: "src/vanilla.ts", incomingCount: 25, outgoingCount: 0, imports: [], incomingFrom: [] },
      ...Array.from({ length: 8 }, (_, idx) => ({
        path: `src/hub${idx + 1}.ts`,
        incomingCount: 20,
        outgoingCount: 5,
        imports: [],
        incomingFrom: [],
      })),
    ],
  };

  const overviewResult = selectContextCandidates({
    repo: ZUSTAND_REPO,
    treeItems: crowdedTree,
    dependencyResult: crowdedDeps,
    question: "Explain the purpose of this repository.",
    selectedFile: "src/vanilla.ts",
    action: "overview",
  });

  const paths = overviewResult.candidates.map((c) => c.path);
  assert.equal(paths[0], "README.md");
  assert.equal(paths[1], "package.json");
  assert.ok(paths.includes("src/index.ts"));
  assert.ok(paths.length <= 8);
});

test("purpose question in default qa mode retrieves README.md and package.json without relying on keywords", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/README.md")) {
      return new Response("# Zustand\nA small fast state-management solution.", { status: 200 });
    }
    if (urlStr.endsWith("/package.json")) {
      return new Response('{"name":"zustand","version":"5.0.0"}', { status: 200 });
    }
    return new Response("// source file", { status: 200 });
  };

  try {
    const result = await retrieveRepositoryContext({
      repo: ZUSTAND_REPO,
      treeItems: ZUSTAND_TREE,
      dependencyResult: ZUSTAND_DEPS,
      question: "Explain the purpose of this repository.",
      selectedFile: "src/vanilla.ts",
      action: "qa",
    });

    const retrievedPaths = result.contextFiles.map((f) => f.path);
    assert.ok(retrievedPaths.includes("README.md"));
    assert.ok(retrievedPaths.includes("package.json"));
    assert.equal(retrievedPaths[0], "README.md");
    assert.equal(retrievedPaths[1], "package.json");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("requestCodeGeneration validates paths, rejects oversized files, and returns review-only proposals", async () => {
  for (const badPath of ["../evil.ts", "/etc/passwd", "src\\bad.ts", "C:\\x.ts", "src//a.ts"]) {
    assert.ok(getRepoPathValidationError(badPath));
    await assert.rejects(
      () =>
        requestCodeGeneration({
          repository: ZUSTAND_REPO,
          mode: "create",
          prompt: "Create helper file",
          targetFilePath: badPath,
        }),
      (err) => err instanceof AssistantServiceError && err.code === "INVALID_FILE_PATH"
    );
  }

  await assert.rejects(
    () =>
      requestCodeGeneration({
        repository: ZUSTAND_REPO,
        mode: "modify",
        prompt: "Update file",
        targetFilePath: "src/vanilla.ts",
        originalCode: "a".repeat(MAX_TARGET_CODE_CHARS + 1),
      }),
    (err) => err instanceof AssistantServiceError && err.code === "OVERSIZED_TARGET_FILE"
  );

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        mode: "modify",
        file_path: "src/vanilla.ts",
        original_code: "export const a = 1;\n",
        proposed_code: "export const a = 2;\n",
        explanation: "Updates constant value.",
        references: [],
        provider: "gemini",
        model: "gemini-2.5-flash",
        retrieved_files: [],
        review_only: true,
        applied: false,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  try {
    const res = await requestCodeGeneration({
      repository: ZUSTAND_REPO,
      mode: "modify",
      prompt: "Change a to 2",
      targetFilePath: "src/vanilla.ts",
      originalCode: "export const a = 1;\n",
    });
    assert.equal(res.review_only, true);
    assert.equal(res.applied, false);
    assert.equal(res.file_path, "src/vanilla.ts");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("requestCodeGeneration rejects unexpected response paths or provider errors", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        mode: "create",
        file_path: "src/unexpected.ts",
        original_code: "",
        proposed_code: "export const x = 1;\n",
        explanation: "Wrong file path",
        references: [],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  try {
    await assert.rejects(
      () =>
        requestCodeGeneration({
          repository: ZUSTAND_REPO,
          mode: "create",
          prompt: "Create logger",
          targetFilePath: "src/middleware/logger.ts",
        }),
      (err) => err instanceof AssistantServiceError && err.code === "PROVIDER_INVALID_OUTPUT"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("computeLineDiff produces readable added, removed, and unchanged lines", () => {
  const diff = computeLineDiff(
    "const a = 1;\nconst b = 2;\nconst c = 3;\n",
    "const a = 1;\nconst b = 20;\nconst c = 3;\nconst d = 4;\n"
  );
  assert.equal(diff.stats.unchanged, 2);
  assert.equal(diff.stats.removed, 1);
  assert.equal(diff.stats.added, 2);
  assert.ok(diff.lines.some((l) => l.type === "removed" && l.text === "const b = 2;"));
  assert.ok(diff.lines.some((l) => l.type === "added" && l.text === "const b = 20;"));
  assert.ok(diff.lines.some((l) => l.type === "added" && l.text === "const d = 4;"));
});

test("rejects examples/demo prefix mismatch for src/components/Button.jsx and preserves explicit examples paths", async () => {
  assert.equal(
    extractExplicitTargetPathFromPrompt("Create src/components/Button.jsx with props"),
    "src/components/Button.jsx"
  );
  assert.equal(
    extractExplicitTargetPathFromPrompt("Create examples/demo/src/components/Button.jsx"),
    "examples/demo/src/components/Button.jsx"
  );

  let lastSentBody = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    lastSentBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        mode: "create",
        file_path: "examples/demo/src/components/Button.jsx",
        original_code: "",
        proposed_code: "export function Button() { return null; }\n",
        explanation: "Button component.",
        references: [],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  try {
    // Rejects when src/components/Button.jsx was requested via targetFilePath
    await assert.rejects(
      () =>
        requestCodeGeneration({
          repository: ZUSTAND_REPO,
          mode: "create",
          prompt: "Create a button component.",
          targetFilePath: "src/components/Button.jsx",
        }),
      (err) => err instanceof AssistantServiceError && err.code === "PROVIDER_INVALID_OUTPUT"
    );
    assert.equal(lastSentBody.target_file_path, "src/components/Button.jsx");

    // Rejects when src/components/Button.jsx was specified only inside prompt text
    await assert.rejects(
      () =>
        requestCodeGeneration({
          repository: ZUSTAND_REPO,
          mode: "create",
          prompt: "Create src/components/Button.jsx with primary variant.",
          targetFilePath: null,
        }),
      (err) => err instanceof AssistantServiceError && err.code === "PROVIDER_INVALID_OUTPUT"
    );
    assert.equal(lastSentBody.target_file_path, "src/components/Button.jsx");

    // Preserves examples/demo/src/components/Button.jsx when explicitly requested
    const okResult = await requestCodeGeneration({
      repository: ZUSTAND_REPO,
      mode: "create",
      prompt: "Create demo button component.",
      targetFilePath: "examples/demo/src/components/Button.jsx",
    });
    assert.equal(okResult.file_path, "examples/demo/src/components/Button.jsx");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
