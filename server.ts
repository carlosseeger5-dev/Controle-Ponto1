import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import fs from "fs";

const DB_PATH = "ponto.db";
let db: Database.Database;

const initSql = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    role TEXT DEFAULT 'user'
  );

  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    date TEXT,
    entry_time TEXT,
    exit_time TEXT,
    overtime_minutes INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS adjustments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    date TEXT,
    minutes INTEGER,
    description TEXT
  );

  CREATE TABLE IF NOT EXISTS user_config (
    user_id INTEGER PRIMARY KEY,
    total_bank_minutes INTEGER DEFAULT 0
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_logs_user_date ON logs(user_id, date);
`;

try {
  db = new Database(DB_PATH);
  db.exec(initSql);
} catch (error: any) {
  if (error.code === 'SQLITE_CORRUPT') {
    console.error("Database corrupted. Recreating...");
    if (db) db.close();
    fs.renameSync(DB_PATH, `${DB_PATH}.corrupted.${Date.now()}`);
    db = new Database(DB_PATH);
    db.exec(initSql);
  } else {
    throw error;
  }
}

const JWT_SECRET = process.env.JWT_SECRET || "super-secret-key";

// Migrations: Add user_id if missing (for existing databases)
try {
  const logColumns = db.prepare("PRAGMA table_info(logs)").all() as any[];
  if (!logColumns.find(c => c.name === 'user_id')) {
    db.exec("ALTER TABLE logs ADD COLUMN user_id INTEGER");
    db.exec("UPDATE logs SET user_id = 1 WHERE user_id IS NULL");
  }
  
  const adjColumns = db.prepare("PRAGMA table_info(adjustments)").all() as any[];
  if (!adjColumns.find(c => c.name === 'user_id')) {
    db.exec("ALTER TABLE adjustments ADD COLUMN user_id INTEGER");
    db.exec("UPDATE adjustments SET user_id = 1 WHERE user_id IS NULL");
  }

  // Ensure unique constraint exists (SQLite doesn't support ADD CONSTRAINT well, so we handle it in logic or recreate)
  // For simplicity, we'll rely on the logic check we added in log-day
} catch (e) {
  console.error("Migration error:", e);
}

// Create default admin if not exists
const adminExists = db.prepare("SELECT * FROM users WHERE username = 'admin'").get();
if (!adminExists) {
  const hashedPassword = bcrypt.hashSync("T1@sulc1438*", 10);
  db.prepare("INSERT INTO users (username, password, role) VALUES (?, ?, ?)").run('admin', hashedPassword, 'admin');
}

// Middleware to verify JWT
const authenticateToken = (req: any, res: any, next: any) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.sendStatus(401);

  jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
};

// Middleware for Admin only
const isAdmin = (req: any, res: any, next: any) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: "Acesso negado" });
  next();
};

async function startServer() {
  const app = express();
  app.use(express.json());
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  // Health Check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", database: "connected" });
  });

  // Auth Routes
  app.post("/api/auth/login", (req, res) => {
    const { username, password } = req.body;
    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username) as any;

    if (!user || !bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ error: "Usuário ou senha inválidos" });
    }

    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, username: user.username, role: user.role } });
  });

  app.post("/api/auth/change-password", authenticateToken, (req: any, res) => {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.id;

    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as any;
    if (!user || !bcrypt.compareSync(currentPassword, user.password)) {
      return res.status(401).json({ error: "Senha atual incorreta" });
    }

    const hashedNewPassword = bcrypt.hashSync(newPassword, 10);
    db.prepare("UPDATE users SET password = ? WHERE id = ?").run(hashedNewPassword, userId);
    res.json({ success: true });
  });

  // User Management (Admin only)
  app.get("/api/admin/users", authenticateToken, isAdmin, (req: any, res) => {
    const users = db.prepare("SELECT id, username, role FROM users").all();
    res.json(users);
  });

  app.post("/api/admin/users", authenticateToken, isAdmin, (req: any, res) => {
    const { username, password, role } = req.body;
    const hashedPassword = bcrypt.hashSync(password, 10);
    try {
      db.prepare("INSERT INTO users (username, password, role) VALUES (?, ?, ?)").run(username, hashedPassword, role || 'user');
      res.json({ success: true });
    } catch (e) {
      res.status(400).json({ error: "Usuário já existe" });
    }
  });

  app.delete("/api/admin/users/:id", authenticateToken, isAdmin, (req: any, res) => {
    const id = req.params.id;
    if (parseInt(id) === req.user.id) return res.status(400).json({ error: "Não é possível excluir a si mesmo" });
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
    db.prepare("DELETE FROM logs WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM adjustments WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM user_config WHERE user_id = ?").run(id);
    res.json({ success: true });
  });

  app.put("/api/admin/users/:id/password", authenticateToken, isAdmin, (req: any, res) => {
    const { id } = req.params;
    const { newPassword } = req.body;
    const hashedPassword = bcrypt.hashSync(newPassword, 10);
    db.prepare("UPDATE users SET password = ? WHERE id = ?").run(hashedPassword, id);
    res.json({ success: true });
  });

  app.post("/api/admin/recalculate-bank/:id", authenticateToken, isAdmin, (req: any, res) => {
    const { id } = req.params;
    const logs = db.prepare("SELECT SUM(overtime_minutes) as total FROM logs WHERE user_id = ?").get(id) as any;
    const adjs = db.prepare("SELECT SUM(minutes) as total FROM adjustments WHERE user_id = ?").get(id) as any;
    const total = (logs?.total || 0) + (adjs?.total || 0);
    
    db.prepare("INSERT OR REPLACE INTO user_config (user_id, total_bank_minutes) VALUES (?, ?)").run(id, total);
    res.json({ success: true, total });
  });

  // Protected API Routes
  app.get("/api/status", authenticateToken, (req: any, res) => {
    const { month, year } = req.query;
    const userId = req.user.id;
    const today = new Date().toISOString().split('T')[0];
    
    const todayRow = db.prepare("SELECT * FROM logs WHERE user_id = ? AND date = ?").get(userId, today) as any;
    
    let config = db.prepare("SELECT total_bank_minutes FROM user_config WHERE user_id = ?").get(userId) as any;
    if (!config) {
      // If config is missing, calculate initial bank from all logs and adjustments
      const logs = db.prepare("SELECT SUM(overtime_minutes) as total FROM logs WHERE user_id = ?").get(userId) as any;
      const adjs = db.prepare("SELECT SUM(minutes) as total FROM adjustments WHERE user_id = ?").get(userId) as any;
      const total = (logs?.total || 0) + (adjs?.total || 0);
      
      db.prepare("INSERT INTO user_config (user_id, total_bank_minutes) VALUES (?, ?)").run(userId, total);
      config = { total_bank_minutes: total };
    }
    
    let monthBankMinutes = 0;
    if (month && year) {
      const monthStr = `${year}-${String(month).padStart(2, '0')}%`;
      const monthLogs = db.prepare("SELECT SUM(overtime_minutes) as total FROM logs WHERE user_id = ? AND date LIKE ?").get(userId, monthStr) as any;
      const monthAdjustments = db.prepare("SELECT SUM(minutes) as total FROM adjustments WHERE user_id = ? AND date LIKE ?").get(userId, monthStr) as any;
      
      monthBankMinutes = (monthLogs?.total || 0) + (monthAdjustments?.total || 0);
    }
    
    res.json({ 
      today: todayRow || { date: today, entry_time: null, exit_time: null },
      totalBankMinutes: config.total_bank_minutes,
      monthBankMinutes
    });
  });

  app.post("/api/recalculate-my-bank", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const logs = db.prepare("SELECT SUM(overtime_minutes) as total FROM logs WHERE user_id = ?").get(userId) as any;
    const adjs = db.prepare("SELECT SUM(minutes) as total FROM adjustments WHERE user_id = ?").get(userId) as any;
    const total = (logs?.total || 0) + (adjs?.total || 0);
    
    db.prepare("INSERT OR REPLACE INTO user_config (user_id, total_bank_minutes) VALUES (?, ?)").run(userId, total);
    res.json({ success: true, total });
  });

  app.post("/api/clock", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const today = new Date().toISOString().split('T')[0];
    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0].substring(0, 5);

    // Ensure user config exists
    const config = db.prepare("SELECT * FROM user_config WHERE user_id = ?").get(userId);
    if (!config) {
      db.prepare("INSERT INTO user_config (user_id, total_bank_minutes) VALUES (?, 0)").run(userId);
    }

    const existing = db.prepare("SELECT * FROM logs WHERE user_id = ? AND date = ?").get(userId, today) as any;

    if (!existing) {
      db.prepare("INSERT INTO logs (user_id, date, entry_time) VALUES (?, ?, ?)").run(userId, today, timeStr);
      return res.json({ success: true, type: 'entry', time: timeStr });
    } else if (!existing.exit_time) {
      const entryTime = existing.entry_time;
      const exitTime = timeStr;
      
      let overtime = 0;
      const [eH, eM] = entryTime.split(':').map(Number);
      const [xH, xM] = exitTime.split(':').map(Number);
      
      if (!isNaN(eH) && !isNaN(eM) && !isNaN(xH) && !isNaN(xM)) {
        const entryTotalMinutes = eH * 60 + eM;
        const exitTotalMinutes = xH * 60 + xM;
        const startLimit = 8 * 60;
        const endLimit = 18 * 60;
        overtime = (startLimit - entryTotalMinutes) + (exitTotalMinutes - endLimit);
      }

      db.prepare("UPDATE logs SET exit_time = ?, overtime_minutes = ? WHERE user_id = ? AND date = ?")
        .run(exitTime, overtime, userId, today);
        
      db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes + ? WHERE user_id = ?")
        .run(overtime, userId);

      return res.json({ success: true, type: 'exit', time: exitTime, overtime });
    } else {
      return res.status(400).json({ error: "Ponto já fechado hoje" });
    }
  });

  app.get("/api/history", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const { month, year } = req.query;
    let logs, adjustments;
    
    if (month && year) {
      const monthStr = `${year}-${String(month).padStart(2, '0')}%`;
      logs = db.prepare("SELECT * FROM logs WHERE user_id = ? AND date LIKE ? ORDER BY date DESC").all(userId, monthStr);
      adjustments = db.prepare("SELECT * FROM adjustments WHERE user_id = ? AND date LIKE ? ORDER BY id DESC").all(userId, monthStr);
    } else {
      logs = db.prepare("SELECT * FROM logs WHERE user_id = ? ORDER BY date DESC LIMIT 30").all(userId);
      adjustments = db.prepare("SELECT * FROM adjustments WHERE user_id = ? ORDER BY id DESC LIMIT 20").all(userId);
    }
    res.json({ logs, adjustments });
  });

  app.post("/api/log-day", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const { date, entry_time, exit_time } = req.body;
    
    if (!date || !entry_time || !exit_time) {
      return res.status(400).json({ error: "Preencha todos os campos (Data, Entrada e Saída)" });
    }

    // Ensure user config exists
    const config = db.prepare("SELECT * FROM user_config WHERE user_id = ?").get(userId);
    if (!config) {
      db.prepare("INSERT INTO user_config (user_id, total_bank_minutes) VALUES (?, 0)").run(userId);
    }
    
    const [eH, eM] = entry_time.split(':').map(Number);
    const [xH, xM] = exit_time.split(':').map(Number);
    
    if (isNaN(eH) || isNaN(eM) || isNaN(xH) || isNaN(xM)) {
      return res.status(400).json({ error: "Horário inválido. Use o formato HH:MM." });
    }

    const entryTotalMinutes = eH * 60 + eM;
    const exitTotalMinutes = xH * 60 + xM;
    const startLimit = 8 * 60;
    const endLimit = 18 * 60;
    
    // Saldo = (Início oficial - Entrada real) + (Saída real - Fim oficial)
    const overtime = (startLimit - entryTotalMinutes) + (exitTotalMinutes - endLimit);

    try {
      // Busca registro existente para este usuário específico nesta data
      const existing = db.prepare("SELECT id, overtime_minutes FROM logs WHERE user_id = ? AND date = ?").get(userId, date) as any;
      
      if (existing) {
        // Se já existe, atualiza o registro e ajusta o banco de horas do usuário
        db.prepare("UPDATE logs SET entry_time = ?, exit_time = ?, overtime_minutes = ? WHERE id = ? AND user_id = ?")
          .run(entry_time, exit_time, overtime, existing.id, userId);
        
        db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes - ? + ? WHERE user_id = ?")
          .run(existing.overtime_minutes || 0, overtime, userId);
          
        return res.json({ success: true, updated: true });
      }

      // Se não existe, cria um novo vinculado ao usuário
      db.prepare("INSERT INTO logs (user_id, date, entry_time, exit_time, overtime_minutes) VALUES (?, ?, ?, ?, ?)")
        .run(userId, date, entry_time, exit_time, overtime);
      
      db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes + ? WHERE user_id = ?")
        .run(overtime, userId);
        
      res.json({ success: true });
    } catch (e: any) {
      console.error("Erro no log-day:", e);
      if (e.message.includes("UNIQUE constraint failed")) {
        res.status(400).json({ error: "Já existe um registro para esta data." });
      } else {
        res.status(500).json({ error: "Erro interno ao salvar: " + e.message });
      }
    }
  });

  app.post("/api/adjust", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const { minutes, description, date } = req.body;
    const targetDate = date || new Date().toISOString().split('T')[0];
    
    // Ensure user config exists
    const config = db.prepare("SELECT * FROM user_config WHERE user_id = ?").get(userId);
    if (!config) {
      db.prepare("INSERT INTO user_config (user_id, total_bank_minutes) VALUES (?, 0)").run(userId);
    }
    
    db.prepare("INSERT INTO adjustments (user_id, date, minutes, description) VALUES (?, ?, ?, ?)")
      .run(userId, targetDate, minutes, description);
      
    db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes + ? WHERE user_id = ?")
      .run(minutes, userId);
      
    res.json({ success: true });
  });

  app.delete("/api/logs/:id", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const id = parseInt(req.params.id);
    const log = db.prepare("SELECT overtime_minutes FROM logs WHERE id = ? AND user_id = ?").get(id, userId) as any;
    if (log) {
      db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes - ? WHERE user_id = ?")
        .run(log.overtime_minutes, userId);
      db.prepare("DELETE FROM logs WHERE id = ? AND user_id = ?").run(id, userId);
    }
    res.json({ success: true });
  });

  app.delete("/api/adjustments/:id", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const id = parseInt(req.params.id);
    const adj = db.prepare("SELECT minutes FROM adjustments WHERE id = ? AND user_id = ?").get(id, userId) as any;
    if (adj) {
      db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes - ? WHERE user_id = ?")
        .run(adj.minutes, userId);
      db.prepare("DELETE FROM adjustments WHERE id = ? AND user_id = ?").run(id, userId);
    }
    res.json({ success: true });
  });

  app.put("/api/logs/:id", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const { id } = req.params;
    const { entry_time, exit_time, date } = req.body;
    
    const oldLog = db.prepare("SELECT overtime_minutes FROM logs WHERE id = ? AND user_id = ?").get(id, userId) as any;
    if (!oldLog) return res.status(404).json({ error: "Registro não encontrado" });

    const [eH, eM] = entry_time.split(':').map(Number);
    const [xH, xM] = exit_time.split(':').map(Number);
    
    if (isNaN(eH) || isNaN(eM) || isNaN(xH) || isNaN(xM)) {
      return res.status(400).json({ error: "Horário inválido. Use o formato HH:MM." });
    }

    const entryTotalMinutes = eH * 60 + eM;
    const exitTotalMinutes = xH * 60 + xM;
    const startLimit = 8 * 60;
    const endLimit = 18 * 60;
    
    const overtime = (startLimit - entryTotalMinutes) + (exitTotalMinutes - endLimit);

    try {
      db.prepare("UPDATE logs SET date = ?, entry_time = ?, exit_time = ?, overtime_minutes = ? WHERE id = ? AND user_id = ?")
        .run(date, entry_time, exit_time, overtime, id, userId);
      
      db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes - ? + ? WHERE user_id = ?")
        .run(oldLog.overtime_minutes || 0, overtime, userId);
        
      res.json({ success: true });
    } catch (e) {
      res.status(400).json({ error: "Data já registrada ou erro ao atualizar" });
    }
  });

  app.put("/api/adjustments/:id", authenticateToken, (req: any, res) => {
    const userId = req.user.id;
    const { id } = req.params;
    const { minutes, description, date } = req.body;
    
    const oldAdj = db.prepare("SELECT minutes FROM adjustments WHERE id = ? AND user_id = ?").get(id, userId) as any;
    if (!oldAdj) return res.status(404).json({ error: "Adjustment not found" });

    db.prepare("UPDATE adjustments SET date = ?, minutes = ?, description = ? WHERE id = ? AND user_id = ?")
      .run(date, minutes, description, id, userId);
      
    db.prepare("UPDATE user_config SET total_bank_minutes = total_bank_minutes - ? + ? WHERE user_id = ?")
      .run(oldAdj.minutes, minutes, userId);
      
    res.json({ success: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const __dirname = path.resolve();
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist/index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
