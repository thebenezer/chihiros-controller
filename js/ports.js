// The two things a Lamp can talk to: a real light over Web Bluetooth, or a simulated one.

const UART = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const UART_WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
const UART_NOTIFY = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
const HM10 = '0000ffe0-0000-1000-8000-00805f9b34fb';
const HM10_IO = '0000ffe1-0000-1000-8000-00805f9b34fb';

export const isWrgb2Pro = name => /^DYWPR/i.test(name ?? '');

export async function pickLight(anyChihiros = false) {
  return navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: anyChihiros ? 'DY' : 'DYWPR' }],
    optionalServices: [UART, HM10],
  });
}

export class BluetoothPort {
  #device; #write; #lost;
  constructor(device) { this.#device = device; }

  async open(onLost) {
    this.#forget();
    const server = await this.#device.gatt.connect();
    try {
      const notify = await this.#findCharacteristics(server);
      // The lamp's replies aren't used yet, so a failed subscription is not fatal.
      await notify?.startNotifications().catch(() => {});
    } catch (error) { this.close(); throw error; }
    this.#lost = () => { this.#forget(); onLost(); };
    this.#device.addEventListener('gattserverdisconnected', this.#lost);
    if (!this.#device.gatt.connected) { this.#forget(); throw new Error('The lamp dropped the connection.'); }
  }

  async #findCharacteristics(server) {
    const legacy = await server.getPrimaryService(HM10).catch(() => null);
    if (legacy) return (this.#write = await legacy.getCharacteristic(HM10_IO));
    const uart = await server.getPrimaryService(UART);
    this.#write = await uart.getCharacteristic(UART_WRITE);
    return uart.getCharacteristic(UART_NOTIFY).catch(() => null);
  }

  write(bytes) {
    const c = this.#write;
    if (c.properties.write) return c.writeValueWithResponse ? c.writeValueWithResponse(bytes) : c.writeValue(bytes);
    return c.writeValueWithoutResponse(bytes);
  }

  close() { this.#forget(); this.#device.gatt.disconnect(); }

  #forget() {
    if (this.#lost) this.#device.removeEventListener('gattserverdisconnected', this.#lost);
    this.#lost = null;
  }
}

// Decodes messages the way we understand the lamp to, for the demo and the tests.
export class SimulatedPort {
  mode = 'schedule'; levels = [0, 0, 0, 0]; periods = []; frames = []; clock = null;
  #lost;

  async open(onLost) { this.#lost = onLost; }
  close() {}
  drop() { this.#lost(); }

  async write(bytes) {
    const b = [...bytes];
    if (b.slice(1).reduce((a, x) => a ^ x, 0) !== 0) throw new Error('Bad checksum');
    if (b[2] !== b.length - 2) throw new Error('Bad length');
    this.frames.push(b);
    const params = b.slice(6, -1);
    const kind = `${b[0]}/${b[5]}`;
    if (kind === '90/7' && this.mode === 'manual') this.levels[params[0]] = params[1];
    if (kind === '90/9') this.clock = params;
    if (kind === '90/5' && params[0] === 11) this.mode = 'manual';
    if (kind === '90/5' && params[0] === 18) this.mode = 'schedule';
    if (kind === '90/5' && params[0] === 40) this.periods = [];
    if (kind === '165/25') this.periods.push(params);
  }
}
