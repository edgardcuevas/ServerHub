/* Toma una captura de la consola de la VM de Fedora. */
const { execFileSync } = require("child_process");
const path = require("path");

const VBOX = "C:\\Program Files\\Oracle\\VirtualBox\\VBoxManage.exe";

const salida = path.join(
    __dirname,
    "..",
    "fedora",
    `shot-${Date.now()}.png`
);

execFileSync(VBOX, ["controlvm", "ServerHub-Fedora-45", "screenshotpng", salida], { stdio: "inherit" });
console.log(salida);
