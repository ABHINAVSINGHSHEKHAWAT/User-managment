import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import cors from "cors";

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = process.env.PORT || 5000;
const TOKEN_SECRET = process.env.TOKEN_SECRET || "change-this-secret-before-deploying";
const rawDatabaseUrl = process.env.DATABASE_URL || "file:./dev.db";
const databasePath = rawDatabaseUrl.replace(/^file:/, "");
const resolvedDatabasePath = path.isAbsolute(databasePath)
  ? databasePath
  : path.resolve(__dirname, databasePath);

fs.mkdirSync(path.dirname(resolvedDatabasePath), { recursive: true });
const db = new DatabaseSync(resolvedDatabasePath);
db.exec("PRAGMA foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('ADMIN', 'MEMBER')) DEFAULT 'MEMBER',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    progress INTEGER NOT NULL DEFAULT 0,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS project_members (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, project_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('TODO', 'IN_PROGRESS', 'DONE')) DEFAULT 'TODO',
    priority TEXT NOT NULL CHECK(priority IN ('LOW', 'MEDIUM', 'HIGH')) DEFAULT 'MEDIUM',
    due_date TEXT NOT NULL,
    project_id TEXT NOT NULL,
    assignee_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY(assignee_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

app.use(express.json());
app.use(cors({ origin: process.env.CLIENT_URL || "*" }));

const id = () => crypto.randomUUID();
const required = (value) => typeof value === "string" && value.trim().length > 0;
const normalizeEmail = (email) => email.trim().toLowerCase();
const sendError = (res, status, message) => res.status(status).json({ message });

const mapUser = (row) =>
  row && {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };

const mapTask = (row) =>
  row && {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueDate: row.due_date,
    projectId: row.project_id,
    assigneeId: row.assignee_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    assignee: row.assignee_name
      ? { id: row.assignee_id, name: row.assignee_name, email: row.assignee_email, role: row.assignee_role }
      : undefined,
    project: row.project_name ? { id: row.project_id, name: row.project_name } : undefined,
  };

const mapProject = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  progress: row.progress,
  ownerId: row.owner_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  owner: row.owner_name
    ? { id: row.owner_id, name: row.owner_name, email: row.owner_email, role: row.owner_role }
    : undefined,
});

const hashPassword = (password, salt = crypto.randomBytes(16).toString("hex")) => {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
};

const verifyPassword = (password, passwordHash) => {
  const [salt, storedHash] = passwordHash.split(":");
  const hash = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(storedHash, "hex");
  return stored.length === hash.length && crypto.timingSafeEqual(stored, hash);
};

const signToken = (payload) => {
  const body = Buffer.from(
    JSON.stringify({ id: payload.id, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 })
  ).toString("base64url");
  const signature = crypto.createHmac("sha256", TOKEN_SECRET).update(body).digest("base64url");
  return `${body}.${signature}`;
};

const readToken = (token) => {
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = crypto.createHmac("sha256", TOKEN_SECRET).update(body).digest("base64url");
  if (expected.length !== signature.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) {
    return null;
  }
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  return payload.exp > Date.now() ? payload : null;
};

const auth = (req, res, next) => {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return sendError(res, 401, "Authentication required");
  const payload = readToken(token);
  if (!payload) return sendError(res, 401, "Invalid or expired session");
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(payload.id);
  if (!user) return sendError(res, 401, "User no longer exists");
  req.user = user;
  next();
};

const adminOnly = (req, res, next) => {
  if (req.user.role !== "ADMIN") return sendError(res, 403, "Admin access required");
  next();
};

const getProjectsForUser = (user) => {
  const rows =
    user.role === "ADMIN"
      ? db
          .prepare(
            `SELECT p.*, u.name owner_name, u.email owner_email, u.role owner_role
             FROM projects p JOIN users u ON u.id = p.owner_id
             ORDER BY p.created_at DESC`
          )
          .all()
      : db
          .prepare(
            `SELECT DISTINCT p.*, u.name owner_name, u.email owner_email, u.role owner_role
             FROM projects p
             JOIN users u ON u.id = p.owner_id
             JOIN project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = ? OR p.owner_id = ?
             ORDER BY p.created_at DESC`
          )
          .all(user.id, user.id);

  return rows.map((row) => {
    const project = mapProject(row);
    project.members = db
      .prepare(
        `SELECT pm.id, users.id user_id, users.name, users.email, users.role
         FROM project_members pm JOIN users ON users.id = pm.user_id
         WHERE pm.project_id = ? ORDER BY users.name`
      )
      .all(project.id)
      .map((member) => ({
        id: member.id,
        user: { id: member.user_id, name: member.name, email: member.email, role: member.role },
      }));
    project.tasks = db
      .prepare(
        `SELECT t.*, u.name assignee_name, u.email assignee_email, u.role assignee_role
         FROM tasks t JOIN users u ON u.id = t.assignee_id
         WHERE t.project_id = ? ORDER BY t.due_date`
      )
      .all(project.id)
      .map(mapTask);
    return project;
  });
};

const recalculateProjectProgress = (projectId) => {
  const stats = db
    .prepare("SELECT COUNT(*) total, SUM(CASE WHEN status = 'DONE' THEN 1 ELSE 0 END) done FROM tasks WHERE project_id = ?")
    .get(projectId);
  const progress = stats.total ? Math.round((stats.done / stats.total) * 100) : 0;
  db.prepare("UPDATE projects SET progress = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(progress, projectId);
};

app.get("/api/health", (req, res) => res.json({ message: "Team Task Manager API is live" }));

app.post("/api/auth/signup", (req, res) => {
  const { name, email, password, role = "MEMBER" } = req.body;
  if (!required(name) || !required(email) || !required(password)) return sendError(res, 400, "Name, email and password are required");
  if (password.length < 6) return sendError(res, 400, "Password must be at least 6 characters");
  if (!["ADMIN", "MEMBER"].includes(role)) return sendError(res, 400, "Invalid role");

  const normalizedEmail = normalizeEmail(email);
  if (db.prepare("SELECT id FROM users WHERE email = ?").get(normalizedEmail)) {
    return sendError(res, 409, "Email is already registered");
  }

  const userId = id();
  const userCount = db.prepare("SELECT COUNT(*) count FROM users").get().count;
  db.prepare("INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)").run(
    userId,
    name.trim(),
    normalizedEmail,
    hashPassword(password),
    userCount === 0 ? "ADMIN" : role
  );
  const user = mapUser(db.prepare("SELECT * FROM users WHERE id = ?").get(userId));
  res.status(201).json({ user, token: signToken(user) });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body;
  if (!required(email) || !required(password)) return sendError(res, 400, "Email and password are required");
  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(normalizeEmail(email));
  if (!row || !verifyPassword(password, row.password_hash)) return sendError(res, 401, "Invalid email or password");
  const user = mapUser(row);
  res.json({ user, token: signToken(user) });
});

app.get("/api/me", auth, (req, res) => res.json({ user: mapUser(req.user) }));

app.get("/api/users", auth, (req, res) => {
  const users = db.prepare("SELECT * FROM users ORDER BY role, name").all().map(mapUser);
  res.json(users);
});

app.get("/api/dashboard", auth, (req, res) => {
  const rows =
    req.user.role === "ADMIN"
      ? db
          .prepare(
            `SELECT t.*, u.name assignee_name, u.email assignee_email, u.role assignee_role, p.name project_name
             FROM tasks t JOIN users u ON u.id = t.assignee_id JOIN projects p ON p.id = t.project_id
             ORDER BY t.due_date`
          )
          .all()
      : db
          .prepare(
            `SELECT t.*, u.name assignee_name, u.email assignee_email, u.role assignee_role, p.name project_name
             FROM tasks t JOIN users u ON u.id = t.assignee_id JOIN projects p ON p.id = t.project_id
             WHERE t.assignee_id = ? ORDER BY t.due_date`
          )
          .all(req.user.id);
  const tasks = rows.map(mapTask);
  const now = new Date();
  res.json({
    stats: {
      total: tasks.length,
      todo: tasks.filter((task) => task.status === "TODO").length,
      inProgress: tasks.filter((task) => task.status === "IN_PROGRESS").length,
      done: tasks.filter((task) => task.status === "DONE").length,
      overdue: tasks.filter((task) => task.status !== "DONE" && new Date(task.dueDate) < now).length,
    },
    tasks: tasks.slice(0, 8),
    projects: getProjectsForUser(req.user),
  });
});

app.get("/api/projects", auth, (req, res) => res.json(getProjectsForUser(req.user)));

app.post("/api/projects", auth, adminOnly, (req, res) => {
  const { name, description = "" } = req.body;
  if (!required(name)) return sendError(res, 400, "Project name is required");
  const projectId = id();
  db.prepare("INSERT INTO projects (id, name, description, owner_id) VALUES (?, ?, ?, ?)").run(
    projectId,
    name.trim(),
    description.trim(),
    req.user.id
  );
  db.prepare("INSERT OR IGNORE INTO project_members (id, user_id, project_id) VALUES (?, ?, ?)").run(id(), req.user.id, projectId);
  res.status(201).json(getProjectsForUser(req.user).find((project) => project.id === projectId));
});

app.post("/api/projects/:projectId/members", auth, adminOnly, (req, res) => {
  const { email } = req.body;
  if (!required(email)) return sendError(res, 400, "Member email is required");
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(normalizeEmail(email));
  if (!user) return sendError(res, 404, "No user found with that email");
  if (!db.prepare("SELECT id FROM projects WHERE id = ?").get(req.params.projectId)) {
    return sendError(res, 404, "Project not found");
  }
  db.prepare("INSERT OR IGNORE INTO project_members (id, user_id, project_id) VALUES (?, ?, ?)").run(id(), user.id, req.params.projectId);
  res.status(201).json({ user: mapUser(user) });
});

app.post("/api/tasks", auth, (req, res) => {
  const { title, description = "", projectId, assigneeId, priority = "MEDIUM", dueDate } = req.body;
  if (!required(title) || !required(projectId) || !required(assigneeId) || !required(dueDate)) {
    return sendError(res, 400, "Title, project, assignee and due date are required");
  }
  if (!["LOW", "MEDIUM", "HIGH"].includes(priority)) return sendError(res, 400, "Invalid priority");

  const canAccess =
    req.user.role === "ADMIN" ||
    db.prepare("SELECT id FROM project_members WHERE project_id = ? AND user_id = ?").get(projectId, req.user.id);
  if (!canAccess) return sendError(res, 404, "Project not found");
  if (!db.prepare("SELECT id FROM project_members WHERE project_id = ? AND user_id = ?").get(projectId, assigneeId)) {
    return sendError(res, 400, "Assignee must be a project member");
  }

  const taskId = id();
  db.prepare(
    "INSERT INTO tasks (id, title, description, project_id, assignee_id, priority, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(taskId, title.trim(), description.trim(), projectId, assigneeId, priority, new Date(dueDate).toISOString());
  recalculateProjectProgress(projectId);
  const task = db
    .prepare(
      `SELECT t.*, u.name assignee_name, u.email assignee_email, u.role assignee_role, p.name project_name
       FROM tasks t JOIN users u ON u.id = t.assignee_id JOIN projects p ON p.id = t.project_id WHERE t.id = ?`
    )
    .get(taskId);
  res.status(201).json(mapTask(task));
});

app.patch("/api/tasks/:taskId", auth, (req, res) => {
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(req.params.taskId);
  if (!task) return sendError(res, 404, "Task not found");
  if (req.user.role !== "ADMIN" && task.assignee_id !== req.user.id) {
    return sendError(res, 403, "Only admins or the assignee can update this task");
  }
  if (req.body.status && !["TODO", "IN_PROGRESS", "DONE"].includes(req.body.status)) {
    return sendError(res, 400, "Invalid status");
  }

  db.prepare(
    `UPDATE tasks SET
      title = ?,
      description = ?,
      status = ?,
      priority = ?,
      due_date = ?,
      assignee_id = ?,
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(
    req.user.role === "ADMIN" && req.body.title ? req.body.title.trim() : task.title,
    req.user.role === "ADMIN" && req.body.description !== undefined ? req.body.description.trim() : task.description,
    req.body.status || task.status,
    req.user.role === "ADMIN" && req.body.priority ? req.body.priority : task.priority,
    req.user.role === "ADMIN" && req.body.dueDate ? new Date(req.body.dueDate).toISOString() : task.due_date,
    req.user.role === "ADMIN" && req.body.assigneeId ? req.body.assigneeId : task.assignee_id,
    task.id
  );
  recalculateProjectProgress(task.project_id);
  res.json(mapTask(db.prepare("SELECT * FROM tasks WHERE id = ?").get(task.id)));
});

app.delete("/api/tasks/:taskId", auth, adminOnly, (req, res) => {
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(req.params.taskId);
  if (!task) return sendError(res, 404, "Task not found");
  db.prepare("DELETE FROM tasks WHERE id = ?").run(req.params.taskId);
  recalculateProjectProgress(task.project_id);
  res.status(204).end();
});

const clientDist = path.resolve(__dirname, "../client/dist");
app.use(express.static(clientDist));
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(clientDist, "index.html"));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: "Something went wrong" });
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
