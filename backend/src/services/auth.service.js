const bcrypt = require("bcrypt");
const pool = require("../config/db");
const jwt = require("jsonwebtoken");

const {
    JWT_SECRET
} = require("../config/env");

/**
 * Mismo coste que el hash igualador de arriba y que la
 * sesion administrativa. Subir el coste no invalida hashes
 * antiguos: bcrypt los verifica igual.
 */
const BCRYPT_ROUNDS =
    12;

/**
 * Hash bcrypt de un valor que nadie posee. No es un secreto:
 * solo sirve para que login gaste el mismo tiempo cuando el
 * correo no existe. Ver el comentario en login().
 */
const TIMING_EQUALIZER_HASH =
    "$2b$12$DsoMB8joGwv9jFu9s/bHc.Q5uezftpPs32eHlTdfv3.vOC8Eod54S";

async function register(data) {

    const { name, email, password } = data;

    if (!name || !email || !password) {
        throw new Error("Todos los campos son obligatorios");
    }

    const existingUser = await pool.query(
        "SELECT id FROM users WHERE email = $1",
        [email]
    );

     /**
     * Este mensaje SI revela si el correo esta registrado, y es a
     * proposito: sin envio de correos, ocultarlo dejaria al usuario
     * creyendo que su cuenta se creo bien y lo sabria al primer
     * login. El rate limit acota el ritmo de esta enumeracion.
 */
    if (existingUser.rows.length > 0) {
        throw new Error("El correo ya está registrado");
    }

    const passwordHash = await bcrypt.hash(
        password,
        BCRYPT_ROUNDS
    );

    const result = await pool.query(
        `
        INSERT INTO users
        (name, email, password_hash)
        VALUES ($1, $2, $3)
        RETURNING id, name, email, created_at
        `,
        [name, email, passwordHash]
    );

    return result.rows[0];

}

async function login(data) {
    const { email, password } = data;

    if (!email || !password) {
        throw new Error("Correo y contraseña son obligatorios");
    }

    const result = await pool.query(
        `
        SELECT *
        FROM users
        WHERE email = $1
        `,
        [email]
    );

    const user = result.rows[0];

    /**
     * bcrypt se ejecuta SIEMPRE, exista el usuario o no.
     *
     * Si el correo no existiera y devolviéramos el error aqui,
     * esa peticion responderia en milisegundos mientras que
     * una real tardaria ~100 ms en bcrypt. Esa diferencia se
     * mide desde fuera y delata que correos estan registrados.
     * El caso "no existe" compara contra un hash descartable
     * para hacer el mismo trabajo.
     */
    const passwordValid = await bcrypt.compare(
        password,
        user
            ? user.password_hash
            : TIMING_EQUALIZER_HASH
    );

    /**
     * Un solo mensaje para todos los fallos, para que el
     * cliente no pueda distinguirlos.
     */
    if (!user || !passwordValid) {
        throw new Error("Credenciales inválidas");
    }

    const token =
        signAccessToken(user);

    return {
        token,
        user: {
            id: user.id,
            name: user.name,
            email: user.email
        }
    };

}

/**
 * La cookie de acceso dura 15 minutos: el refresh token
 * renueva la sesion sin volver a pedir la contrasena.
 */
function signAccessToken(user) {

    return jwt.sign(
        {
            id: user.id,
            email: user.email
        },
        JWT_SECRET,
        {
            expiresIn: "15m"
        }
    );

}

async function getUserById(userId) {

    const result =
        await pool.query(
            `
            SELECT id, name, email
            FROM users
            WHERE id = $1
            `,
            [userId]
        );

    return result.rows[0] || null;

}

module.exports = {
    register,
    login,
    signAccessToken,
    getUserById
};