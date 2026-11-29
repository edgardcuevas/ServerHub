const test =
    require("node:test");
const assert =
    require("node:assert/strict");

const {
    deployApplication
} =
    require(
        "../src/services/application.service"
    );

test(
    "la fase base rechaza fuentes GIT/ZIP/COMPOSE",
    async () => {
        await assert.rejects(
            deployApplication(
                {
                    sourceType:
                        "GIT",
                    source:
                        "https://example.com/repo.git"
                },
                () => {}
            ),
            /GIT, ZIP y COMPOSE/
        );
    }
);
