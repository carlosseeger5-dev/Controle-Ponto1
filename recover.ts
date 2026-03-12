import Database from "better-sqlite3";
import bcrypt from "bcryptjs";

const db = new Database("ponto.db");

// Insert teste user
try {
  const hashedPassword = bcrypt.hashSync("teste", 10); // I don't know the password, but I can set it to 'teste'
  db.prepare("INSERT INTO users (username, password, role) VALUES (?, ?, ?)").run('teste', hashedPassword, 'user');
  console.log("Inserted teste user");
} catch (e) {
  console.log("User teste already exists");
}

// Insert logs for admin (user_id = 1)
const logs = [
  { date: '2026-02-27', entry_time: '08:00', exit_time: '19:00', overtime_minutes: 60 },
  { date: '2026-02-28', entry_time: '08:00', exit_time: '22:00', overtime_minutes: 240 },
  { date: '2026-03-01', entry_time: '08:00', exit_time: '20:00', overtime_minutes: 120 }
];

for (const log of logs) {
  try {
    db.prepare("INSERT INTO logs (user_id, date, entry_time, exit_time, overtime_minutes) VALUES (?, ?, ?, ?, ?)").run(1, log.date, log.entry_time, log.exit_time, log.overtime_minutes);
    console.log(`Inserted log for ${log.date}`);
  } catch (e) {
    console.log(`Log for ${log.date} already exists`);
  }
}

// Insert adjustment for admin
try {
  db.prepare("INSERT INTO adjustments (user_id, date, minutes, description) VALUES (?, ?, ?, ?)").run(1, '2025-12-09', -300, 'Ajuste recuperado');
  console.log("Inserted adjustment");
} catch (e) {
  console.log("Adjustment already exists");
}

// Update user_config
try {
  db.prepare("INSERT OR REPLACE INTO user_config (user_id, total_bank_minutes) VALUES (?, ?)").run(1, 120);
  console.log("Updated user_config");
} catch (e) {
  console.log("Error updating user_config", e);
}
