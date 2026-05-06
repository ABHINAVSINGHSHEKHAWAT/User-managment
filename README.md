# Team Task Manager

A simpler full-stack project management assignment app without Clerk, Inngest, Neon, webhooks, or email services.

## Features

- Signup and login with password hashing
- Admin and Member roles
- Admin project creation and team membership management
- Task creation, assignment, priority, due dates, and status tracking
- Dashboard totals for all tasks, status counts, and overdue work
- REST API with SQL relationships and validation
- SQLite database for a lightweight SQL setup

## Local Setup

```bash
npm --prefix server install
npm --prefix client install
npm --prefix server start
```

In a second terminal:

```bash
npm --prefix client run dev
```

Open `http://localhost:5173`.

The first registered user is automatically made an Admin.

## Railway Deployment

Deploy the repository root on Railway.

Set these variables:

```bash
DATABASE_URL=file:./dev.db
TOKEN_SECRET=use-a-long-random-secret
CLIENT_URL=https://your-railway-app.up.railway.app
VITE_API_URL=https://your-railway-app.up.railway.app
```

Railway will run the root `build` script, build the React app, then serve both the REST API and frontend from the Express server. The SQLite tables are created automatically on server startup.
