require("C:/Users/Usuario/Desktop/ServerHub/backend/node_modules/dotenv").config({ path: "C:/Users/Usuario/Desktop/ServerHub/backend/.env" });
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const pg = require(path.join(BACKEND, "node_modules/pg"));
const pool = new pg.Pool({ host: "localhost", port: 5432, database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
(async () => {
  const agentId = (await pool.query("SELECT id FROM agents WHERE server_id=25")).rows[0].id;
  const payload = { executable: "bash", args: ["-c", "systemctl stop serverhub-test.service 2>/dev/null; systemctl disable serverhub-test.service 2>/dev/null; rm -f /etc/systemd/system/serverhub-test.service; systemctl daemon-reload; rm -rf /home/edgard/e2e-f7; echo CLEANED"], workingDirectory: "/" };
  const r = await pool.query("INSERT INTO agent_commands (agent_id, command_type, payload) VALUES ($1,'START_PROCESS',$2) RETURNING id", [agentId, payload]);
  console.log("inserted", r.rows[0].id);
  await pool.end();
})();