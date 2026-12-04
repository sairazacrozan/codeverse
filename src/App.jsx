
import { useState } from "react";
import {
  ArrowUpRight,
  GitBranch,
  Network,
  Sparkles,
  Code2,
  Zap,
  ShieldCheck,
  ChevronRight,
} from "lucide-react";

function GithubIcon({ size = 21 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}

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

  const handleAnalyze = (e) => {
    e.preventDefault();

    if (!repoUrl.trim()) {
      alert("Please enter a GitHub repository URL.");
      return;
    }

    if (!repoUrl.includes("github.com")) {
      alert("Please enter a valid GitHub repository URL.");
      return;
    }

    alert("Repository input received! Analysis will be implemented next.");
  };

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

          <form className="repo-form" onSubmit={handleAnalyze}>
            <GithubIcon size={21} />
            <input
              type="url"
              placeholder="https://github.com/username/repository"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              aria-label="GitHub repository URL"
            />
            <button type="submit">
              Explore repository <ArrowUpRight size={17} />
            </button>
          </form>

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

