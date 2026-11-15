require("C:/Users/Usuario/Desktop/ServerHub/backend/node_modules/dotenv").config({ path: "C:/Users/Usuario/Desktop/ServerHub/backend/.env" });
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const fetch = global.fetch;
(async () => {
  // login
  const r1 = await fetch("http://localhost:3000/api/auth/csrf");
  const csrf = (await r1.json()).csrfToken;
  const cookies = r1.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
  const lr = await fetch("http://localhost:3000/api/auth/login", {
    method: "POST", headers: { "Content-Type":"application/json", "X-CSRF-Token": csrf, Cookie: cookies },
    body: JSON.stringify({ email: "vm.ubuntu.20261113231104@serverhub.test", password: "VmUbuntu2026!" })
  });
  const allCookies = [...new Set([...cookies.split("; "), ...lr.headers.getSetCookie().map(c=>c.split(";")[0])])].join("; ");
  const newCsrf = (allCookies.match(/sh_csrf=([^;]+)/)||[])[1];
  const as = await fetch("http://localhost:3000/api/server/25/admin-session", {
    method: "POST", headers: { "Content-Type":"application/json", "X-CSRF-Token": newCsrf, Cookie: allCookies },
    body: JSON.stringify({ password: "ServerHubAdmin2026!" })
  });
  const asj = await as.json();
  console.log("admin status", as.status, asj);
  const token = asj.token;
  // create ping
  const pg = require(BACKEND + "/node_modules/pg");
  const pool = new pg.Pool({ host:"localhost", port:5432, database:process.env.DB_NAME, user:process.env.DB_USER, password:process.env.DB_PASSWORD });
  const cs = require(BACKEND + "/src/services/command.service");
  const agentId = (await pool.query("SELECT id FROM agents WHERE server_id=25")).rows[0].id;
  const cmd = await cs.createCommand(agentId, "PING", {});
  console.log("cmd", cmd.id);
  await new Promise(r=>setTimeout(r,3000));
  const gr = await fetch(`http://localhost:3000/api/server/25/commands/${cmd.id}`, {
    headers: { Cookie: allCookies, "x-admin-session": token }
  });
  console.log("GET status", gr.status);
  console.log("GET body", await gr.text());
  await pool.end();
})();