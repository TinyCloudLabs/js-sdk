/** The name Courier was invoked as: `courier` or `tc courier`. Hints and usage text use it. */
let name = 'courier';

export function setProgramName(n: string): void {
  name = n;
}

export function programName(): string {
  return name;
}

/** A Courier command as the user should type it, e.g. `cmd('init --resume')`. */
export function cmd(rest: string): string {
  return `${name} ${rest}`;
}

/**
 * A TinyCloud CLI command as the user should type it, e.g. `tcCmd('space host agents')`: the CLI
 * Courier runs inside (`tinycloud` under `tinycloud courier`), else `tc`.
 */
export function tcCmd(rest: string): string {
  const cli = name.endsWith(' courier') ? name.slice(0, -' courier'.length) : 'tc';
  return `${cli} ${rest}`;
}

/** One argument of a printed command, quoted when a shell would read more into it than the text. */
export function shellArg(text: string): string {
  return /^[A-Za-z0-9@%+=:,./_-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}
