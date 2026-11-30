const test =
    require("node:test");
const assert =
    require("node:assert/strict");
const {
    Readable,
    Writable
} =
    require("stream");
const {
    pipeline
} =
    require("stream/promises");
const {
    createZipUploadSizeLimiter
} =
    require(
        "../src/services/transfer.service"
    );

test(
    "limita el tamaño real del stream ZIP, no solo el encabezado",
    async () => {
        const received = [];
        const output =
            new Writable({
                write(chunk, encoding, callback) {
                    received.push(chunk);
                    callback();
                }
            });

        await pipeline(
            Readable.from([
                Buffer.from("123"),
                Buffer.from("45")
            ]),
            createZipUploadSizeLimiter(5),
            output
        );

        assert.equal(
            Buffer.concat(received).toString(),
            "12345"
        );

        await assert.rejects(
            pipeline(
                Readable.from([
                    Buffer.from("123"),
                    Buffer.from("456")
                ]),
                createZipUploadSizeLimiter(5),
                new Writable({
                    write(chunk, encoding, callback) {
                        callback();
                    }
                })
            ),
            /supera el límite/
        );
    }
);
