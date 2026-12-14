/**
 * Run the build the launcher at `binPath` chooses. A chosen version that fails to load (its `dist/index.js` missing or
 * unreadable, or an import that throws before that CLI starts) loses its `.verified` marker, so no later run chooses
 * it, and this install's own build runs instead: `tinycloud upgrade` stays reachable. Once the chosen CLI has started,
 * what it throws is its own and is not retried. The returned promise settles when the CLI's entry finishes.
 */
declare function launch(binPath: string, env?: NodeJS.ProcessEnv): Promise<unknown>;

export { launch };
