require("dotenv").config();
const bcrypt = require("bcryptjs");
const db = require("./db");

(async () => {
  const username = "admin";
  const plainPassword = "admin123";

  const hash = await bcrypt.hash(plainPassword, 10);

  db.query(
    "INSERT INTO admins (username, password_hash) VALUES (?, ?) ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash)",
    [username, hash],
    (err) => {
      if (err) console.error(err);
      else console.log("Admin created/updated:", username, plainPassword);
      process.exit(0);
    }
  );
})();
