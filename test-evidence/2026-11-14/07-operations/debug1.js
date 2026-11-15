require("C:/Users/Usuario/Desktop/ServerHub/backend/node_modules/dotenv").config({ path: "C:/Users/Usuario/Desktop/ServerHub/backend/.env" });
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const pg = require(path.join(BACKEND, "node_modules/pg"));
const env = process.env;
const pool = new pg.Pool({ host: "localhost", port: 5432, database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD });
const cs = require(path.join(BACKEND, "src/services/command.service"));
(async () => {
  const agentId = (await pool.query("SELECT id FROM agents WHERE server_id=25")).rows[0].id;
  const cmd = await cs.createCommand(agentId, "PING", {});
  console.log("created", cmd.id, cmd.status);
  await new Promise(r => setTimeout(r, 4000));
  const r = await pool.query("SELECT id,status,result FROM agent_commands WHERE id=$1", [cmd.id]);
  console.log("db", JSON.stringify(r.rows[0]));
  await pool.end();
})();