const env = require("../../config/env");
const {
    buildAlertText
} = require("../notification-format");

/**
 * Envio por SMTP.
 *
 * nodemailer se carga de forma perezosa para que el backend
 * arranque aunque la dependencia no este instalada: el canal
 * simplemente informa que no esta configurado.
 */

let transporter = null;

function isEmailConfigured() {

    return Boolean(env.SMTP_HOST);

}

function getTransporter() {

    if (transporter) return transporter;

    const nodemailer = require("nodemailer");

    transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: env.SMTP_USER
            ? {
                user: env.SMTP_USER,
                pass: env.SMTP_PASS
            }
            : undefined
    });

    return transporter;

}

async function send(channel, alert, event) {

    if (!isEmailConfigured()) {

        throw new Error(
            "SMTP no configurado: define SMTP_HOST para enviar correos"
        );

    }

    const address = channel.config?.address;

    if (!address) {

        throw new Error(
            "El canal de email no tiene dirección"
        );

    }

    const text = buildAlertText(alert, event);

    await getTransporter().sendMail({
        from: env.MAIL_FROM,
        to: address,
        subject: `[ServerHub] ${text}`,
        text
    });

}

module.exports = {
    isEmailConfigured,
    send
};
