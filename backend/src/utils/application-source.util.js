const SOURCE_TYPES =
    new Set([
        "IMAGE",
        "GIT",
        "GIT_PRIVATE"
    ]);

function isValidGitRepositoryUrl(value) {
    if (
        typeof value !== "string" ||
        value.length > 2048
    ) {
        return false;
    }

    let url;

    try {
        url = new URL(value);
    } catch {
        return false;
    }

    const host =
        url.hostname
            .toLowerCase();

    return (
        url.protocol === "https:" &&
        (url.port === "" || url.port === "443") &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        host === "github.com" &&
        /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/.test(
            url.pathname
        )
    );
}

function isValidGitBranch(value) {
    if (value === null || value === undefined || value === "") {
        return true;
    }

    if (
        typeof value !== "string" ||
        value.length > 200 ||
        !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) ||
        value.includes("..") ||
        value.includes("//") ||
        value.endsWith("/") ||
        value.endsWith(".") ||
        value.endsWith(".lock")
    ) {
        return false;
    }

    return true;
}

function isValidPrivateGitRepositoryUrl(value) {
    if (
        typeof value !== "string" ||
        value.length > 300
    ) {
        return false;
    }

    return /^git@github\.com:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(
        value
    );
}

function isValidApplicationHealthcheck(value) {
    if (
        value === null ||
        value === undefined ||
        value === ""
    ) {
        return true;
    }

    return (
        typeof value === "string" &&
        value.length <= 500 &&
        !/[\0\r\n]/.test(value)
    );
}

function getFailedApplicationDeploymentStatus(
    previousStatus
) {
    return ["RUNNING", "STOPPED"].includes(
        previousStatus
    )
        ? previousStatus
        : "FAILED";
}

module.exports = {
    SOURCE_TYPES,
    isValidGitRepositoryUrl,
    isValidPrivateGitRepositoryUrl,
    isValidGitBranch,
    isValidApplicationHealthcheck,
    getFailedApplicationDeploymentStatus
};
