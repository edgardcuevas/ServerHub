require("C:/Users/Usuario/Desktop/ServerHub/backend/node_modules/dotenv").config({ path: "C:/Users/Usuario/Desktop/ServerHub/backend/.env" });
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const pg = require(path.join(BACKEND, "node_modules/pg"));
const pool = new pg.Pool({ host: "localhost", port: 5432, database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
const cs = require(path.join(BACKEND, "src/services/command.service"));
(async () => {
  const a = (await pool.query("SELECT id FROM agents WHERE server_id=25")).rows[0].id;
  const cmd = await cs.createCommand(a, "PING", {});
  console.log("cmd", cmd.id);
  await new Promise(r => setTimeout(r, 3000));
  const r = await pool.query("SELECT status,result FROM agent_commands WHERE id=$1", [cmd.id]);
  console.log(JSON.stringify(r.rows[0]));
  await pool.end();
})();