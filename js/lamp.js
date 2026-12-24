import * as P from './protocol.js';

const GAP_MS = 30; // pause the official app leaves between messages
const wait = ms => new Promise(done => setTimeout(done, ms));

// Sends commands one at a time through a port: {open(onLost), write(bytes), close()}.
export class Lamp {
  #port; #id = [0, 0]; #queue = Promise.resolve(); #manual = false;
  #sent = []; #wanted = null; #flushing = null; #gap;
  connected = false;
  onLost = () => {};

  constructor(port, { gap = GAP_MS } = {}) { this.#port = port; this.#gap = gap; }

  connect() {
    return this.#run(async () => {
      await this.#port.open(() => { this.#reset(); this.onLost(); });
      this.connected = true;
      try {
        await this.#send(P.deviceInfo);
        await this.#send(P.setClock, new Date());
      } catch (error) { this.#reset(); this.#port.close(); throw error; }
    });
  }

  disconnect() { this.#reset(); this.#port.close(); }

  // Safe to call on every slider movement: only the newest levels are sent.
  setLevels(levels) {
    this.#wanted = [...levels];
    this.#flushing ??= this.#run(() => this.#flush()).finally(() => { this.#flushing = null; });
    return this.#flushing;
  }

  runSchedule() {
    this.#wanted = null;
    return this.#run(async () => {
      this.#manual = false;
      await this.#send(P.setClock, new Date());
      await this.#send(P.scheduleMode);
    });
  }

  // Replaces everything in the lamp's stored schedule, then runs it.
  saveSchedule(periods) {
    const problem = P.scheduleProblem(periods);
    if (problem) return Promise.reject(new Error(problem));
    const copy = structuredClone(periods);
    this.#wanted = null;
    return this.#run(async () => {
      this.#manual = false;
      await this.#send(P.setClock, new Date());
      await this.#send(P.clearSchedule);
      await this.#send(P.scheduleMode);
      for (const p of copy) await this.#send(P.addPeriod, p);
    });
  }

  async #flush() {
    while (this.#wanted) {
      const levels = this.#wanted;
      this.#wanted = null;
      if (!this.#manual) {
        await this.#send(P.manualMode);
        this.#manual = true;
        this.#sent = [];
      }
      for (const [channel, level] of levels.entries()) {
        if (this.#sent[channel] === level) continue;
        await this.#send(P.setLevel, channel, level);
        this.#sent[channel] = level;
      }
    }
  }

  async #send(build, ...args) {
    if (!this.connected) throw new Error('The lamp is not connected.');
    this.#id = P.nextId(this.#id);
    await this.#port.write(build(this.#id, ...args));
    await wait(this.#gap);
  }

  #run(job) {
    const result = this.#queue.then(job);
    this.#queue = result.catch(() => {});
    return result;
  }

  #reset() { this.connected = false; this.#manual = false; this.#sent = []; this.#wanted = null; }
}
