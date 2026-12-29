/** First thing every installed program does. */
import { userInfo } from "node:os";

/** Drops the caller's environment, folder and umask: only the OS user counts. */
export function enterTrustedProcess(): void {
  const { username, homedir, shell } = userInfo();
  for (const name of Object.keys(process.env)) Reflect.deleteProperty(process.env, name);
  Object.assign(process.env, {
    PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: homedir,
    USER: username,
    LANG: "C.UTF-8",
    SHELL: shell ?? "/bin/sh",
  });
  process.umask(0o077);
  process.chdir(homedir);
}
