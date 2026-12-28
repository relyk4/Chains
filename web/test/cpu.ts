/** Processor time used so far, in ms: what a test of speed measures by. Not the clock: a run on a busy machine waits its
 * turn for much longer than it works. */
export const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000 };
