const defaultPortBase = 4173;
const mostPortBase = 65530;

// The five servers listen on the base port and the four above it. A base no server could listen on stops the run with
// one sentence, before the suite waits on a port that never opens.
function readPortBase(): number {
  const setting = process.env.OCTAVE_E2E_PORT_BASE;
  if (setting === undefined) return defaultPortBase;
  const base = Number(setting);
  if (!Number.isInteger(base) || base < 1024 || base > mostPortBase) {
    const shown = setting === "" ? "nothing" : `"${setting}"`;
    throw new Error(`OCTAVE_E2E_PORT_BASE is ${shown}: it must be a whole number from 1024 to ${mostPortBase}, so that the suite's five ports, from that number upward, all fit in 65535.`);
  }
  return base;
}

// The suite's five servers listen next to one another; shift them all so two checkouts can run at once.
const portBase = readPortBase();
const local = (offset: number, path = "/") => `http://127.0.0.1:${portBase + offset}${path}`;

export const appAddress = local(0);
export const prefixedAddress = local(1, "/some/prefix/");
export const releaseAddress = local(3);
export const probeAddress = local(2);
// The release build served by a local fake of jellyscale's web sign-in (e2e/fake/server.ts).
export const fakeServerAddress = local(4);

// Every spec starts from a browser that holds nothing of Octave's.
export const emptyBrowser = { cookies: [], origins: [] };
