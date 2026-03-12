import sqlite3 from 'sqlite3';

const db = new sqlite3.Database('ponto_corrupted.db', sqlite3.OPEN_READONLY, (err) => {
  if (err) {
    console.error(err.message);
  }
  console.log('Connected to the corrupted database.');
});

db.all("SELECT * FROM logs_old", [], (err, rows) => {
  if (err) {
    console.error(err.message);
  }
  console.log("logs_old:", rows);
});

db.all("SELECT * FROM logs", [], (err, rows) => {
  if (err) {
    console.error(err.message);
  }
  console.log("logs:", rows);
});

db.all("SELECT * FROM users", [], (err, rows) => {
  if (err) {
    console.error(err.message);
  }
  console.log("users:", rows);
});

db.all("SELECT * FROM adjustments", [], (err, rows) => {
  if (err) {
    console.error(err.message);
  }
  console.log("adjustments:", rows);
});

db.all("SELECT * FROM user_config", [], (err, rows) => {
  if (err) {
    console.error(err.message);
  }
  console.log("user_config:", rows);
});

db.close();
