// Servidor HTTP minimo para entregar el kickstart a Anaconda durante la
// instalacion de la VM Fedora. Solo de laboratorio, no forma parte de ServerHub.
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PORT = 8899;

http.createServer((req, res) => {
    const name = req.url === "/" ? "fedora.ks" : req.url.slice(1);
    const file = path.join(ROOT, name);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) {
        res.writeHead(404);
        res.end("no encontrado");
        return;
    }
    const body = fs.readFileSync(file);
    console.log(new Date().toISOString(), req.method, req.url, body.length);
    res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": body.length
    });
    res.end(body);
}).listen(PORT, () => {
    console.log("Kickstart disponible en http://0.0.0.0:" + PORT + "/fedora.ks");
});
