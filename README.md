# 💼 TrackrJob

**Your job search, organized.**

TrackrJob is a modern job application management platform designed to help students, job seekers, and professionals organize, track, and manage their career opportunities in one place.

🔗 **Live Demo:** [TrackrJob](https://trackr-job.vercel.app/)

## ✨ Features

- **Kanban Dashboard** — Manage applications using an interactive drag-and-drop board.
- **Application Tracking** — Track opportunities across Wishlist, Applied, Interviewing, Offer, and Rejected stages.
- **Job Exploration** — Discover and explore available job opportunities.
- **Resume Manager** — Upload, preview, download, rename, and manage multiple resumes.
- **Resume Association** — Attach specific resumes to individual job applications.
- **Application Analytics** — Monitor job application statistics and progress.
- **Global Search** — Quickly find job applications.
- **Secure Authentication** — User registration, login, and password recovery using Supabase.
- **Cloud Storage** — Secure resume storage and persistent application data.
- **Modern UI** — Clean, minimal, and responsive interface.

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| React.js | Frontend development |
| Vite | Build tool |
| Tailwind CSS | UI styling |
| JavaScript | Application logic |
| Supabase | Backend and authentication |
| PostgreSQL | Database |
| Supabase Storage | Resume storage |
| Vercel | Deployment |
| Git & GitHub | Version control |

## 🏗️ System Architecture

```text
User
  │
  ▼
React + Vite Frontend
  │
  ▼
Supabase Backend
  ├── Authentication
  ├── PostgreSQL Database
  └── Resume Storage
```

## 🚀 Getting Started

### 1. Clone the repository

```bash
git clone <repository-url>
cd TrackrJob
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the root directory:

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

Configure the required database tables, Row Level Security policies, and private resume storage bucket in Supabase.

### 4. Start the application

```bash
npm run dev
```

Open `http://localhost:5173` in your browser.

### 5. Build for production

```bash
npm run build
```

## 🔐 Security

- Supabase Authentication
- Row Level Security (RLS)
- Private resume storage
- User-specific application data
- Environment-based configuration

## 🔮 Future Enhancements

- AI-powered resume matching
- Personalized job recommendations
- Interview preparation dashboard
- Application calendar
- Automated follow-up reminders
- AI cover letter generator
- Advanced career analytics
- AI mock interviews

## 🎯 Project Objective

TrackrJob aims to simplify the job search process by replacing scattered spreadsheets, notes, and manual tracking with a centralized and intuitive career management platform.

## 👩‍💻 Developer

**Saira Zac Rozan**

B.Tech Student | Developer | Tech Enthusiast

---

⭐ If you find this project useful, consider giving it a star!

**Track smarter. Apply better. Grow faster.**