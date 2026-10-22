const { Client } = require("ssh2");

const logger = require("../utils/logger");

function ejecutarComando(config, comando) {
    return new Promise((resolve, reject) => {

        const conexion = new Client();

        conexion
            .on("ready", () => {

                conexion.exec(comando, (error, stream) => {

                    if (error) {
                        conexion.end();
                        return reject(error);
                    }

                    let resultado = "";

                    stream.on("data", (data) => {
                        resultado += data.toString();
                    });

                    stream.stderr.on("data", (data) => {
                        logger.error(
                            data.toString().trim()
                        );
                    });

                    stream.on("close", () => {
                        conexion.end();
                        resolve(resultado.trim());
                    });

                });

            })
            .on("error", (error) => {
                reject(error);
            })
            .connect(config);

    });
}

module.exports = {
    ejecutarComando
};