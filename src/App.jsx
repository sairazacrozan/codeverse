
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  GitBranch,
  Network,
  Sparkles,
  Code2,
  Zap,
  ShieldCheck,
  ChevronRight,
} from "lucide-react";
import { GithubIcon } from "./components/GithubIcon";
import { RepoDashboard } from "./components/RepoDashboard";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { analyzeGitHubRepository } from "./services/githubApi";
import { parseGitHubRepoUrl } from "./utils/githubUrl";

const features = [
  {
    icon: Network,
    number: "01",
    title: "Visualize Architecture",
    description:
      "Turn complex repositories into beautiful, interactive codebase maps.",
  },
  {
    icon: GitBranch,
    number: "02",
    title: "Explore Dependencies",
    description:
      "Understand how files, functions, and modules connect with each other.",
  },
  {
    icon: Sparkles,
    number: "03",
    title: "AI Code Insights",
    description:
      "Get clear explanations of unfamiliar code and understand project structure.",
  },
];

function App() {
  const [repoUrl, setRepoUrl] = useState("");
  const [formError, setFormError] = useState("");
  const [targetRepo, setTargetRepo] = useState(null);
  const [analysisState, setAnalysisState] = useState({
    status: "idle",
    data: null,
    error: null,
  });
  const abortControllerRef = useRef(null);

  const runAnalysis = async (owner, repo) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setTargetRepo({ owner, repo });
    setAnalysisState({ status: "loading", data: null, error: null });
    window.scrollTo({ top: 0, behavior: "smooth" });

    try {
      const result = await analyzeGitHubRepository(owner, repo, {
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;
      setAnalysisState({ status: "success", data: result, error: null });
    } catch (error) {
      if (error?.name === "AbortError" || controller.signal.aborted) return;
      setAnalysisState({ status: "error", data: null, error });
    }
  };

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const handleAnalyze = (e) => {
    e.preventDefault();

    const parsed = parseGitHubRepoUrl(repoUrl);
    if (!parsed.valid) {
      setFormError(parsed.error);
      return;
    }

    setFormError("");
    setRepoUrl(parsed.normalizedUrl);
    runAnalysis(parsed.owner, parsed.repo);
  };

  const handleDashboardAnalyze = (nextUrl) => {
    const parsed = parseGitHubRepoUrl(nextUrl);
    if (!parsed.valid) {
      return parsed;
    }

    setFormError("");
    setRepoUrl(parsed.normalizedUrl);
    runAnalysis(parsed.owner, parsed.repo);
    return parsed;
  };

  const handleBackToLanding = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setTargetRepo(null);
    setAnalysisState({ status: "idle", data: null, error: null });
    setFormError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (targetRepo) {
    return (
      <main>
        <ErrorBoundary
          title="Repository Dashboard Error"
          onReset={handleBackToLanding}
        >
          <RepoDashboard
            key={`${targetRepo.owner}/${targetRepo.repo}`}
            targetRepo={targetRepo}
            status={analysisState.status}
            data={analysisState.data}
            error={analysisState.error}
            onRetry={() => runAnalysis(targetRepo.owner, targetRepo.repo)}
            onBack={handleBackToLanding}
            onAnalyzeNewUrl={handleDashboardAnalyze}
          />
        </ErrorBoundary>
      </main>
    );
  }

  return (
    <main>
      <nav className="navbar">
        <a href="#" className="brand">
          <span className="brand-icon">
            <Code2 size={21} />
          </span>
          <span>CODEVERSE<span className="brand-dot">.</span></span>
        </a>

        <div className="nav-links">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="https://github.com/sairazacrozan/codeverse" target="_blank" rel="noreferrer">
            GitHub <ArrowUpRight size={14} />
          </a>
        </div>

        <a className="nav-cta" href="#analyze">
          Get started <ChevronRight size={16} />
        </a>
      </nav>

      <section className="hero" id="analyze">
        <div className="hero-glow" />

        <div className="hero-content">
          <div className="announcement">
            <span className="status-dot" />
            YOUR CODEBASE, REIMAGINED
            <ArrowUpRight size={13} />
          </div>

          <h1>
            Explore code.
            <br />
            <span>See the bigger picture.</span>
          </h1>

          <p className="hero-description">
            Transform any GitHub repository into an interactive universe.
            Visualize architecture, discover connections, and understand
            code like never before.
          </p>

          <form
            className={`repo-form${formError ? " has-error" : ""}`}
            onSubmit={handleAnalyze}
            noValidate
          >
            <GithubIcon size={21} />
            <input
              type="text"
              placeholder="https://github.com/username/repository"
              value={repoUrl}
              onChange={(e) => {
                setRepoUrl(e.target.value);
                if (formError) setFormError("");
              }}
              aria-label="GitHub repository URL"
              aria-invalid={Boolean(formError)}
            />
            <button type="submit">
              Explore repository <ArrowUpRight size={17} />
            </button>
          </form>

          {formError && (
            <div className="form-error" role="alert">
              <AlertCircle size={15} />
              <span>{formError}</span>
            </div>
          )}

          <div className="hero-note">
            <ShieldCheck size={15} />
            Public GitHub repositories · No setup required
          </div>

          <div className="hero-stats">
            <div>
              <strong>01</strong>
              <span>Paste a repository</span>
            </div>
            <div className="stat-divider" />
            <div>
              <strong>02</strong>
              <span>Map your codebase</span>
            </div>
            <div className="stat-divider" />
            <div>
              <strong>03</strong>
              <span>Discover everything</span>
            </div>
          </div>
        </div>

        <div className="visual-orbit orbit-one" />
        <div className="visual-orbit orbit-two" />
        <div className="floating-code code-one">{"{ }"}</div>
        <div className="floating-code code-two">&lt;/&gt;</div>
        <div className="floating-code code-three">01</div>

        <div className="hero-visual">
          <div className="visual-card">
            <div className="visual-card-top">
              <div className="window-dots">
                <i /><i /><i />
              </div>
              <span>CODEVERSE / PREVIEW</span>
            </div>
            <div className="visual-center">
              <div className="visual-ring ring-outer" />
              <div className="visual-ring ring-inner" />
              <div className="visual-core">
                <Code2 size={38} />
              </div>
              <div className="node node-a"><GitBranch size={17} /></div>
              <div className="node node-b"><Network size={17} /></div>
              <div className="node node-c"><Sparkles size={17} /></div>
              <div className="node node-d"><Zap size={17} /></div>
            </div>
            <div className="visual-card-bottom">
              <span><i className="live-dot" /> SYSTEM READY</span>
              <span>INTERACTIVE CODE MAP</span>
            </div>
          </div>
        </div>
      </section>

      <section className="features-section" id="features">
        <div className="section-heading">
          <div>
            <span className="eyebrow">BUILT FOR DEVELOPERS</span>
            <h2>Understand your codebase<span>.</span></h2>
          </div>
          <p>
            Stop getting lost in thousands of lines of code.
            Start seeing how everything fits together.
          </p>
        </div>

        <div className="feature-grid">
          {features.map((feature) => {
            const Icon = feature.icon;

            return (
              <article className="feature-card" key={feature.number}>
                <div className="feature-card-top">
                  <div className="feature-icon">
                    <Icon size={22} />
                  </div>
                  <span>{feature.number}</span>
                </div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
                <div className="feature-arrow">
                  <ArrowUpRight size={18} />
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="bottom-cta" id="how-it-works">
        <div>
          <span className="eyebrow">A NEW WAY TO EXPLORE SOFTWARE</span>
          <h2>Your next repository has a universe inside.</h2>
        </div>
        <a href="#analyze">Explore with CODEVERSE <ArrowUpRight size={17} /></a>
      </section>

      <footer>
        <a href="#" className="brand">
          <span className="brand-icon"><Code2 size={18} /></span>
          CODEVERSE<span className="brand-dot">.</span>
        </a>
        <p>See beyond the code.</p>
        <span>© 2026 CODEVERSE</span>
      </footer>
    </main>
  );
}

export default App;

