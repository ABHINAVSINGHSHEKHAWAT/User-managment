import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  FolderKanban,
  LogOut,
  Plus,
  Shield,
  Users,
} from "lucide-react";
import api from "./configs/api";

const blankProject = { name: "", description: "", memberIds: [] };
const blankTask = {
  title: "",
  description: "",
  projectId: "",
  assigneeId: "",
  priority: "MEDIUM",
  dueDate: "",
};

const statusLabels = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  DONE: "Done",
};

const App = () => {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("team-task-user");
    return saved ? JSON.parse(saved) : null;
  });
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "", role: "MEMBER" });
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [projectForm, setProjectForm] = useState(blankProject);
  const [taskForm, setTaskForm] = useState(blankTask);
  const [memberEmail, setMemberEmail] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const isAdmin = user?.role === "ADMIN";
  const selectedProject = projects.find((project) => project.id === selectedProjectId) || projects[0];
  const selectedProjectMembers = selectedProject?.members?.map((member) => member.user) || [];
  const allTasks = useMemo(() => projects.flatMap((project) => project.tasks || []), [projects]);

  const setSession = (payload) => {
    localStorage.setItem("team-task-token", payload.token);
    localStorage.setItem("team-task-user", JSON.stringify(payload.user));
    setUser(payload.user);
  };

  const loadData = async () => {
    if (!localStorage.getItem("team-task-token")) return;
    const [dashboardRes, projectsRes, usersRes] = await Promise.all([
      api.get("/api/dashboard"),
      api.get("/api/projects"),
      api.get("/api/users"),
    ]);
    setDashboard(dashboardRes.data);
    setProjects(projectsRes.data);
    setUsers(usersRes.data);
    setSelectedProjectId((current) => current || projectsRes.data[0]?.id || "");
  };

  useEffect(() => {
    if (user) {
      loadData().catch((error) => setMessage(error.response?.data?.message || "Could not load workspace"));
    }
  }, [user]);

  const submitAuth = async (event) => {
    event.preventDefault();
    setLoading(true);
    setMessage("");
    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const payload =
        authMode === "login"
          ? { email: authForm.email, password: authForm.password }
          : authForm;
      const { data } = await api.post(endpoint, payload);
      setSession(data);
    } catch (error) {
      setMessage(error.response?.data?.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const createProject = async (event) => {
    event.preventDefault();
    setMessage("");
    try {
      await api.post("/api/projects", projectForm);
      setProjectForm(blankProject);
      await loadData();
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not create project");
    }
  };

  const addMember = async (event) => {
    event.preventDefault();
    if (!selectedProject) return;
    setMessage("");
    try {
      await api.post(`/api/projects/${selectedProject.id}/members`, { email: memberEmail });
      setMemberEmail("");
      await loadData();
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not add member");
    }
  };

  const createTask = async (event) => {
    event.preventDefault();
    setMessage("");
    try {
      await api.post("/api/tasks", taskForm);
      setTaskForm({ ...blankTask, projectId: taskForm.projectId });
      await loadData();
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not create task");
    }
  };

  const updateTaskStatus = async (taskId, status) => {
    setMessage("");
    try {
      await api.patch(`/api/tasks/${taskId}`, { status });
      await loadData();
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not update task");
    }
  };

  const logout = () => {
    localStorage.removeItem("team-task-token");
    localStorage.removeItem("team-task-user");
    setUser(null);
    setProjects([]);
    setDashboard(null);
  };

  if (!user) {
    return (
      <main className="auth-shell">
        <section className="auth-panel">
          <div>
            <span className="brand-mark"><FolderKanban size={22} /> Team Task Manager</span>
            <h1>{authMode === "login" ? "Welcome back" : "Create your workspace account"}</h1>
            <p>
              Full-stack project, team, task, progress, dashboard, and role access in one deployable app.
            </p>
          </div>
          <form onSubmit={submitAuth} className="form-stack">
            {authMode === "signup" && (
              <>
                <label>Name<input value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} /></label>
                <label>Role<select value={authForm.role} onChange={(e) => setAuthForm({ ...authForm, role: e.target.value })}><option value="MEMBER">Member</option><option value="ADMIN">Admin</option></select></label>
              </>
            )}
            <label>Email<input type="email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} /></label>
            <label>Password<input type="password" value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} /></label>
            {message && <p className="error"><AlertCircle size={16} />{message}</p>}
            <button className="primary-button" disabled={loading}>{loading ? "Please wait..." : authMode === "login" ? "Login" : "Sign up"}</button>
          </form>
          <button className="link-button" onClick={() => setAuthMode(authMode === "login" ? "signup" : "login")}>
            {authMode === "login" ? "Need an account? Sign up" : "Already registered? Login"}
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <span className="brand-mark"><FolderKanban size={22} /> Team Task Manager</span>
        <nav>
          <a href="#dashboard"><BarChart3 size={18} /> Dashboard</a>
          <a href="#projects"><FolderKanban size={18} /> Projects</a>
          <a href="#team"><Users size={18} /> Team</a>
        </nav>
        <div className="user-card">
          <strong>{user.name}</strong>
          <span><Shield size={15} /> {user.role}</span>
          <button onClick={logout}><LogOut size={16} /> Logout</button>
        </div>
      </aside>

      <section className="content">
        <header className="page-header">
          <div>
            <p>Assignment-ready full-stack app</p>
            <h1>Projects, assignments, and progress tracking</h1>
          </div>
          <button className="refresh-button" onClick={loadData}>Refresh</button>
        </header>

        {message && <p className="banner"><AlertCircle size={16} />{message}</p>}

        <section id="dashboard" className="stats-grid">
          {[
            ["Total tasks", dashboard?.stats.total || 0],
            ["To do", dashboard?.stats.todo || 0],
            ["In progress", dashboard?.stats.inProgress || 0],
            ["Done", dashboard?.stats.done || 0],
            ["Overdue", dashboard?.stats.overdue || 0],
          ].map(([label, value]) => (
            <article className="stat-card" key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </article>
          ))}
        </section>

        <section className="work-grid">
          <div id="projects" className="panel">
            <div className="panel-title">
              <h2>Projects</h2>
              <span>{projects.length} active</span>
            </div>
            <div className="project-list">
              {projects.map((project) => (
                <button key={project.id} className={selectedProject?.id === project.id ? "project-item active" : "project-item"} onClick={() => {
                  setSelectedProjectId(project.id);
                  setTaskForm((form) => ({ ...form, projectId: project.id }));
                }}>
                  <strong>{project.name}</strong>
                  <span>{project.progress}% complete</span>
                  <progress value={project.progress} max="100" />
                </button>
              ))}
            </div>
            {isAdmin && (
              <form onSubmit={createProject} className="form-stack compact">
                <h3><Plus size={16} /> New project</h3>
                <input placeholder="Project name" value={projectForm.name} onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })} />
                <textarea placeholder="Project description" value={projectForm.description} onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })} />
                <button className="primary-button">Create project</button>
              </form>
            )}
          </div>

          <div className="panel wide">
            <div className="panel-title">
              <h2>{selectedProject?.name || "No project yet"}</h2>
              <span>{selectedProjectMembers.length} members</span>
            </div>
            {selectedProject && (
              <>
                <p className="muted">{selectedProject.description || "No description added."}</p>
                <div className="task-board">
                  {["TODO", "IN_PROGRESS", "DONE"].map((status) => (
                    <div className="task-column" key={status}>
                      <h3>{statusLabels[status]}</h3>
                      {(selectedProject.tasks || []).filter((task) => task.status === status).map((task) => (
                        <article className="task-card" key={task.id}>
                          <div>
                            <strong>{task.title}</strong>
                            <span>{task.assignee?.name} · {task.priority}</span>
                          </div>
                          <p>{task.description || "No details"}</p>
                          <footer>
                            <span>Due {new Date(task.dueDate).toLocaleDateString()}</span>
                            <select value={task.status} onChange={(e) => updateTaskStatus(task.id, e.target.value)}>
                              <option value="TODO">To do</option>
                              <option value="IN_PROGRESS">In progress</option>
                              <option value="DONE">Done</option>
                            </select>
                          </footer>
                        </article>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>

        <section className="work-grid">
          <form onSubmit={createTask} className="panel form-stack">
            <h2><CheckCircle2 size={18} /> Create task</h2>
            <input placeholder="Task title" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} />
            <textarea placeholder="Task description" value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} />
            <select value={taskForm.projectId} onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value, assigneeId: "" })}>
              <option value="">Select project</option>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <select value={taskForm.assigneeId} onChange={(e) => setTaskForm({ ...taskForm, assigneeId: e.target.value })}>
              <option value="">Assign to</option>
              {(projects.find((project) => project.id === taskForm.projectId)?.members || []).map((member) => (
                <option key={member.user.id} value={member.user.id}>{member.user.name}</option>
              ))}
            </select>
            <div className="inline-fields">
              <select value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
              </select>
              <input type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} />
            </div>
            <button className="primary-button">Add task</button>
          </form>

          <div id="team" className="panel">
            <div className="panel-title">
              <h2>Team</h2>
              <span>{users.length} users</span>
            </div>
            <div className="team-list">
              {users.map((teamUser) => (
                <div key={teamUser.id} className="team-row">
                  <span>{teamUser.name[0]}</span>
                  <div><strong>{teamUser.name}</strong><small>{teamUser.email}</small></div>
                  <em>{teamUser.role}</em>
                </div>
              ))}
            </div>
            {isAdmin && selectedProject && (
              <form onSubmit={addMember} className="form-stack compact">
                <h3><Users size={16} /> Add existing user to selected project</h3>
                <input placeholder="member@email.com" value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} />
                <button className="primary-button">Add member</button>
              </form>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-title">
            <h2>Recent tasks</h2>
            <span>{allTasks.length} total</span>
          </div>
          <div className="table">
            {allTasks.map((task) => (
              <div className="table-row" key={task.id}>
                <strong>{task.title}</strong>
                <span>{task.assignee?.name}</span>
                <span>{statusLabels[task.status]}</span>
                <span>{new Date(task.dueDate).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
};

export default App;
