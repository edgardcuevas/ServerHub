const crypto = require("crypto");

const {
    JWT_SECRET
} = require("../config/env");

function encryptionKey() {
    const configured =
        process.env.APP_ENV_ENCRYPTION_KEY;

    if (
        typeof configured === "string" &&
        /^[a-fA-F0-9]{64,}$/.test(configured)
    ) {
        return Buffer.from(
            configured.slice(0, 64),
            "hex"
        );
    }

    return crypto
        .createHash("sha256")
        .update(JWT_SECRET)
        .digest();
}

function encryptValue(value) {
    const iv =
        crypto.randomBytes(12);
    const cipher =
        crypto.createCipheriv(
            "aes-256-gcm",
            encryptionKey(),
            iv
        );
    const ciphertext =
        Buffer.concat([
            cipher.update(
                String(value),
                "utf8"
            ),
            cipher.final()
        ]);

    return {
        encryptedValue:
            ciphertext.toString("base64"),
        iv: iv.toString("base64"),
        authTag:
            cipher
                .getAuthTag()
                .toString("base64")
    };
}

function decryptValue(row) {
    const decipher =
        crypto.createDecipheriv(
            "aes-256-gcm",
            encryptionKey(),
            Buffer.from(row.iv, "base64")
        );

    decipher.setAuthTag(
        Buffer.from(
            row.auth_tag,
            "base64"
        )
    );

    return Buffer.concat([
        decipher.update(
            Buffer.from(
                row.encrypted_value,
                "base64"
            )
        ),
        decipher.final()
    ]).toString("utf8");
}

module.exports = {
    encryptValue,
    decryptValue
};
