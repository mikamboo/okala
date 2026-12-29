/** Users, paths and sudo rules of an installed okala; `install` creates them, the programs rely on them. */

export const SPINE_USER = "okala";
export const AGENT_USER = "okala-agent";
export const CHECKS_USER = "okala-checks";

export const REGISTRY_PATH = "/etc/okala/repos.json";
export const installRoot = "/usr/local/lib/okala";

export const homeOf = (user: string): string => `/home/${user}`;

/** Folder `install` last installed from: where the next version will be built. */
export const SOURCE_PATH = "/etc/okala/source";

/** For two copies of okala that do not understand each other. `sudo okala install` would only reinstall the old one. */
export const MIXED_VERSIONS = "okala and its installed copy are not the same version; in the folder where you built the newer one, run: sudo node dist/cli/index.js install";

/** Installed programs and the `dist/cli` script behind each. */
export const PROGRAMS = {
  "okala-job": "installed-job",
  "okala-exchange": "exchange",
  "okala-checks": "checks",
  "okala-admin": "admin",
  "okala-session": "session",
} as const;

export const programPath = (program: keyof typeof PROGRAMS): string => `${installRoot}/bin/${program}`;

/** The command line that runs an installed program as another OS user. */
export const asUser = (user: string, program: keyof typeof PROGRAMS): readonly [string, ...string[]] => ["/usr/bin/sudo", "-n", "-H", "-u", user, programPath(program)];

/**
 * `okala-admin` and `okala-session` are not there on purpose: only an administrator
 * starts them, or the timer.
 * `""` means "without arguments".
 */
export const sudoRules = `# Installed by okala install; run it again instead of editing this file.
${AGENT_USER} ALL=(${SPINE_USER}) NOPASSWD: ${programPath("okala-job")}
${SPINE_USER} ALL=(${AGENT_USER}) NOPASSWD: ${programPath("okala-exchange")} ""
${SPINE_USER} ALL=(${CHECKS_USER}) NOPASSWD: ${programPath("okala-checks")} ""
`;
