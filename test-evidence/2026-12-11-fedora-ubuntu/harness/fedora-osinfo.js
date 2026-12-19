/* Que devuelve systeminformation.osInfo() en la VM Fedora. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: "cd /opt/serverhub-agent && /usr/sbin/node -e \"require('systeminformation').osInfo().then(i => console.log(JSON.stringify({platform:i.platform,distro:i.distro,release:i.release,codename:i.codename,arch:i.arch})))\"; grep -E '^(NAME|VERSION|VERSION_ID|VERSION_CODENAME)=' /etc/os-release",
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
