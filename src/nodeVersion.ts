export const MIN_NODE = 20;

/** A message when this Node.js is too old to run the package, otherwise null. */
export function nodeVersionError(version = process.versions.node, execPath = process.execPath): string | null {
    const major = Number(version.split(".")[0]);
    if (major >= MIN_NODE) return null;
    return (
        `ApplyAssists MCP needs Node.js ${MIN_NODE} or newer, but it was started with Node.js ${version} (${execPath}). ` +
        `Make Node ${MIN_NODE}+ your default (with nvm: nvm install 22 && nvm alias default 22), then restart your AI tool.`
    );
}
