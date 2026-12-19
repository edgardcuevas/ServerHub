/*
 * Escribe texto en la consola de la VM con virtualbox scancodes.
 * Uso: node sendkeys.js "texto" [--enter] [--key ctrl-b|2|tab|esc|f1..]
 */
const { execFileSync } = require("child_process");

const VBOX = "C:\\Program Files\\Oracle\\VirtualBox\\VBoxManage.exe";
const VM = "ServerHub-Fedora-45";

const MAPA = {
    "1": 0x02, "2": 0x03, "3": 0x04, "4": 0x05, "5": 0x06,
    "6": 0x07, "7": 0x08, "8": 0x09, "9": 0x0a, "0": 0x0b,
    q: 0x10, w: 0x11, e: 0x12, r: 0x13, t: 0x14, y: 0x15, u: 0x16, i: 0x17, o: 0x18, p: 0x19,
    a: 0x1e, s: 0x1f, d: 0x20, f: 0x21, g: 0x22, h: 0x23, j: 0x24, k: 0x25, l: 0x26,
    z: 0x2c, x: 0x2d, c: 0x2e, v: 0x2f, b: 0x30, n: 0x31, m: 0x32,
    " ": 0x39, "-": 0x0c, "=": 0x0d, ",": 0x33, ".": 0x34, "/": 0x35,
    ";": 0x27, "'": 0x28, "`": 0x29, "\\": 0x2b, "[": 0x1a, "]": 0x1b
};
const SHIFT = { "|": 0x2b, ":": 0x27, "\"": 0x28, "~": 0x29, "_": 0x0c, "+": 0x0d, ">": 0x34, "<": 0x33, "?": 0x35, "*": 0x09, "(": 0x0a, ")": 0x0b, "!": 0x02, "@": 0x03, "#": 0x04, "$": 0x05, "%": 0x06, "^": 0x07, "&": 0x08 };

function teclas(texto) {
    const out = [];
    for (const ch of texto) {
        const minus = ch.toLowerCase();
        const conShift = ch !== minus && /[A-Z]/.test(ch);
        if (MAPA[minus] !== undefined) {
            const code = MAPA[minus];
            if (conShift) out.push(0x2a);
            out.push(code, code | 0x80);
            if (conShift) out.push(0xaa);
        } else if (SHIFT[ch] !== undefined) {
            out.push(0x2a, SHIFT[ch], SHIFT[ch] | 0x80, 0xaa);
        } else {
            throw new Error(`sin mapa para ${JSON.stringify(ch)}`);
        }
    }
    return out;
}

function enviar(codigos) {
    execFileSync(VBOX, ["controlvm", VM, "keyboardputscancode", ...codigos.map((c) => c.toString(16).padStart(2, "0"))], { stdio: "inherit" });
}

const args = process.argv.slice(2);
const texto = args.find((a) => !a.startsWith("--"));
if (texto) enviar(teclas(texto));
if (args.includes("--enter")) enviar([0x1c, 0x9c]);
if (args.includes("--ctrl-b")) enviar([0x1d, 0x30, 0xb0, 0x9d]);
if (args.includes("--esc")) enviar([0x01, 0x81]);
console.log("enviado", JSON.stringify(texto || ""));
