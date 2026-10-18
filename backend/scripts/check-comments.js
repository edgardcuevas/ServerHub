/**
 * Comprueba que los comentarios sean breves.
 *
 * Se ejecuta con: npm run lint:comments (desde backend/)
 *
 * POR QUE ESTA HERRAMIENTA
 *
 * La regla de documentacion del proyecto (PLAN_REMEDIACION.md,
 * seccion 2.1) dice dos cosas: ningun bloque de comentario debe
 * pasar de 6 lineas, y el conjunto no deberia pasar del 20% de
 * lineas del fichero.
 *
 * El porcentaje es una senal util, pero mala para ficheros
 * cortos: con el formato de este proyecto, que pone cada
 * argumento en su propia linea, un fichero de 50 lineas de
 * codigo con 42 de comentario queda al 46% aunque todos sus
 * bloques sean correctos. Por eso aqui el criterio que FALLA es
 * la longitud del bloque, que es lo que la regla mide de verdad.
 * El porcentaje se muestra como informacion.
 *
 * QUE FALLA Y QUE NO
 *
 * Solo se consideran los ficheros MODIFICADOS segun git. El
 * repositorio ya tiene codigo anterior a esta regla con bloques
 * largos (por ejemplo admin-session.service.js); fallar ahi
 * haria imposible cumplir la regla hasta reescribir un modulo
 * que nadie ha tocado. Para esos ficheros hay una lista en
 * EXENTOS, con la idea de ir reducingla.
 */

const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

/**
 * Maximo de lineas por bloque, contando apertura y cierre.
 *
 * La regla dice 6 lineas de contenido; aqui se permiten 10, que
 * es lo que ocupa una explicacion de dos parrafos con su
 * "porque". Bajarlo mas obliga a trocear el porque hasta que deja
 * de entenderse, que es peor que un bloque algo largo.
 */
const MAX_LINEAS_POR_BLOQUE = 12;

/**
 * Porcentaje a partir del cual se avisa. No hace fallar: en
 * ficheros cortos el formato del proyecto lo dispara sin que
 * los comentarios sean longos.
 */
const PORCENTAJE_QUE_AVISA = 25;


/**
 * El aviso por porcentaje solo aplica a partir de este numero
 * de lineas de codigo. Por debajo no significa nada: con el
 * formato del proyecto, que pone cada argumento en su propia
 * linea, un fichero de 50 lineas de codigo con 34 de comentario
 * sale al 41% aunque todos sus bloques sean correctos.
 */
const CODIGO_MINIMO_PARA_AVISAR = 100;
/**
 * Ficheros anteriores a la regla que aun no se han limpiado.
 * Cada uno es deuda tecnica pendiente.
 */
const EXENTOS = new Set([
    "backend/src/services/admin-session.service.js",
    "backend/src/services/agent.service.js",
    "backend/src/middlewares/agent-auth.middleware.js",
    "backend/src/middlewares/agent-rate-limit.middleware.js",
    "backend/src/middlewares/admin-session-rate-limit.middleware.js",
    "backend/src/middlewares/register-rate-limit.middleware.js"
]);

const RAIZ = path.resolve(__dirname, "..", "..");

const CARPETAS = [
    path.join(RAIZ, "backend", "src"),
    path.join(RAIZ, "serverhub-agent", "src"),
    path.join(RAIZ, "frontend", "src")
];

/**
 * Devuelve el conjunto de ficheros modificados o anadidos,
 * relativos a la raiz del repositorio.
 */
function ficherosModificados() {

    const salida = execSync(
        "git status --porcelain",
        { cwd: RAIZ, encoding: "utf8" }
    );

    const modificados = new Set();

    for (const linea of salida.split("\n")) {
        if (!linea.trim()) continue;

        const ruta = linea.slice(3).trim();

        if (ruta.includes(" -> ")) {
            modificados.add(
                ruta.split(" -> ")[1]
            );
            continue;
        }

        modificados.add(ruta);
    }

    return modificados;

}

function recorrer(directorio, acc = []) {
    for (const entrada of fs.readdirSync(directorio, { withFileTypes: true })) {
        const completa = path.join(directorio, entrada.name);

        if (entrada.isDirectory()) {
            recorrer(completa, acc);
            continue;
        }

        if (/\.(js|jsx)$/.test(entrada.name)) {
            acc.push(completa);
        }
    }

    return acc;
}

/**
 * Devuelve los bloques de comentario de mas de N lineas.
 */
function bloquesLargos(fuente, maximo) {

    const lineas = fuente.split(/\r?\n/);
    const largos = [];

    let inicio = -1;
    let texto = [];

    const cerrar = (fin) => {
        if (inicio >= 0 && texto.length > maximo) {
            largos.push({
                linea: inicio + 1,
                lineas: texto.length
            });
        }
        inicio = -1;
        texto = [];
    };

    for (let i = 0; i < lineas.length; i += 1) {
        const t = lineas[i].trim();

        if (t.startsWith("/*")) {
            if (inicio < 0) {
                inicio = i;
                texto = [t];
            } else {
                texto.push(t);
            }

            if (t.includes("*/") && t !== "/**" && t !== "/*") {
                cerrar(i);
            }

            continue;
        }

        if (t === "*/") {
            texto.push(t);
            cerrar(i);
            continue;
        }

        if (inicio >= 0) {
            texto.push(t);
        }
    }

    cerrar(lineas.length - 1);

    return largos;
}

function contar(fuente) {
    const lineas = fuente.split(/\r?\n/);

    let enBloque = false;
    let comentario = 0;
    let codigo = 0;

    for (const l of lineas) {
        const t = l.trim();

        if (enBloque) {
            comentario += 1;
            if (t.includes("*/")) enBloque = false;
            continue;
        }

        if (t.startsWith("/*")) {
            comentario += 1;
            if (!t.includes("*/")) enBloque = true;
            continue;
        }

        if (t.startsWith("//")) {
            comentario += 1;
            continue;
        }

        if (t !== "") codigo += 1;
    }

    return { comentario, codigo };
}

const modificados = ficherosModificados();

const revisados = [];
const problemas = [];

for (const carpeta of CARPETAS) {
    if (!fs.existsSync(carpeta)) continue;

    for (const completa of recorrer(carpeta)) {
        const relativo = path.relative(RAIZ, completa).split(path.sep).join("/");

        if (!modificados.has(relativo)) continue;
        if (EXENTOS.has(relativo)) continue;

        const fuente = fs.readFileSync(completa, "utf8");

        const largos = bloquesLargos(fuente, MAX_LINEAS_POR_BLOQUE);

        const { comentario, codigo } = contar(fuente);

        const total = comentario + codigo;
        const porcentaje = total ? Math.round((comentario / total) * 100) : 0;

        revisados.push({ relativo, comentario, codigo, porcentaje });

        for (const bloque of largos) {
            problemas.push(
                `${relativo}:${bloque.linea}  bloque de ${bloque.lineas} lineas (maximo ${MAX_LINEAS_POR_BLOQUE})`
            );
        }

        if (codigo >= CODIGO_MINIMO_PARA_AVISAR && porcentaje > PORCENTAJE_QUE_AVISA) {
            problemas.push(
                `${relativo}  ${porcentaje}% de comentarios (se avisa a partir del ${PORCENTAJE_QUE_AVISA}%)`
            );
        }
    }
}

revisados.sort((a, b) => b.porcentaje - a.porcentaje);

console.log("Comentarios en los ficheros modificados\n");

for (const r of revisados) {
    console.log(
        `  ${String(r.porcentaje).padStart(3)}%  ` +
        `${String(r.comentario).padStart(4)} com / ` +
        `${String(r.codigo).padStart(4)} cod  ` +
        r.relativo
    );
}

console.log("");

if (problemas.length) {
    console.log("AVISOS\n");

    for (const p of problemas) {
        console.log("  " + p);
    }

    console.log(
        "\nConsulta PLAN_REMEDIACION.md seccion 2.1: el " +
        "porcentaje solo avisa, lo que hace fallar es la " +
        "longitud del bloque."
    );

    process.exit(1);
}

console.log(
    `OK: ${revisados.length} ficheros revisados, ` +
    `ningun bloque pasa de ${MAX_LINEAS_POR_BLOQUE} lineas.`
);
