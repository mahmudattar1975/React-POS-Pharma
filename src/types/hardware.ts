// Hardware settings for the till: how card tenders reach the electronic payment terminal (EPT)
// and when the cash drawer opens. The values are stored on this terminal and read by the local
// dotnet-pos service, which owns the real serial/TCP/printer drivers - the browser never talks to
// hardware directly.
//
// Nothing here talks to a device by itself: this is configuration only. The connection kinds are
// explicit so a register with no hardware (or a developer machine) stays fully usable:
//   terminal: disabled | mock (test flow) | tcp | serial | cloud
//   drawer:   disabled | mock (test flow) | printer (ESC/POS kick) | relay (USB relay)

export type TerminalConnection = 'disabled' | 'mock' | 'tcp' | 'serial' | 'cloud';
export type DrawerConnection = 'disabled' | 'mock' | 'printer' | 'relay';
// Customer-facing line display (2x20 VFD or similar). Serial needs the System.IO.Ports package on
// the local service, so it is not offered until that driver exists.
export type CustomerDisplayConnection = 'disabled' | 'mock' | 'tcp' | 'serial';
// Split payments can carry several card rows (e.g. part mada, part Visa). The terminal can be
// called once per row (each approval reconciles to its own tender) or once for the summed amount.
export type SplitTenderMode = 'per-tender' | 'summed';
// What the POS does when the terminal cannot be reached and a card tender is entered.
export type OfflineCardPolicy = 'block' | 'manual-approval';

export interface HardwareSettings {
  terminalConnection: TerminalConnection;
  // Meaning depends on terminalConnection:
  //   tcp    -> terminal IP address
  //   serial -> COM port name (COM3)
  //   cloud  -> payment service base URL
  terminalAddress: string;
  terminalPort: number; // TCP port; unused for serial/cloud
  terminalId: string; // terminal/merchant identifier from the provider
  terminalTimeoutMs: number;
  splitTenderMode: SplitTenderMode;
  offlineCardPolicy: OfflineCardPolicy;

  drawerConnection: DrawerConnection;
  // Receipt printer that carries the RJ11 drawer kick (ESC/POS), or the relay's COM port.
  drawerPrinter: string;
  drawerPort: string;
  drawerPin: 0 | 1; // ESC/POS kick pin (m = 0 or 1)

  openDrawerOnCashSale: boolean;
  openDrawerOnCashRefund: boolean;
  openDrawerOnShiftOpen: boolean;

  customerDisplayConnection: CustomerDisplayConnection;
  customerDisplayAddress: string;
  customerDisplayPort: number;
  customerDisplayPortName: string; // USB-serial displays (e.g. BIXOLON BCD on a virtual COM port)
  customerDisplayColumns: number; // characters per line (20 is the common 2x20 VFD)
}

export const DEFAULT_HARDWARE_SETTINGS: HardwareSettings = {
  terminalConnection: 'disabled',
  terminalAddress: '127.0.0.1',
  terminalPort: 0,
  terminalId: '',
  terminalTimeoutMs: 30_000,
  splitTenderMode: 'per-tender',
  offlineCardPolicy: 'block',

  drawerConnection: 'disabled',
  drawerPrinter: '',
  drawerPort: 'COM1',
  drawerPin: 0,

  openDrawerOnCashSale: true,
  openDrawerOnCashRefund: true,
  openDrawerOnShiftOpen: true,

  customerDisplayConnection: 'disabled',
  customerDisplayAddress: '127.0.0.1',
  customerDisplayPort: 0,
  customerDisplayPortName: '',
  customerDisplayColumns: 20,
};

export const TERMINAL_CONNECTIONS: { id: TerminalConnection; label: string }[] = [
  { id: 'disabled', label: 'Disabled' },
  { id: 'mock', label: 'Mock (test)' },
  { id: 'tcp', label: 'TCP/IP' },
  { id: 'serial', label: 'Serial' },
  { id: 'cloud', label: 'Cloud API' },
];

export const DRAWER_CONNECTIONS: { id: DrawerConnection; label: string }[] = [
  { id: 'disabled', label: 'Disabled' },
  { id: 'mock', label: 'Mock (test)' },
  { id: 'printer', label: 'Receipt printer (ESC/POS kick)' },
  { id: 'relay', label: 'USB relay' },
];

export const CUSTOMER_DISPLAY_CONNECTIONS: { id: CustomerDisplayConnection; label: string }[] = [
  { id: 'disabled', label: 'Disabled' },
  { id: 'mock', label: 'Mock (test)' },
  { id: 'tcp', label: 'TCP/IP' },
  { id: 'serial', label: 'Serial (USB)' },
];

// Answers from the local hardware service (dotnet-pos /Hardware/*). Amounts are SAR and the
// terminal reference is the local idempotency key (invoice no + tender index).
export interface HardwareStatus {
  terminal: TerminalConnection;
  drawer: DrawerConnection;
  serverTime: string;
}

export interface DrawerResult {
  connection: string;
  opened: boolean;
  message: string;
}

export interface TerminalResult {
  reference: string;
  status: string;
  approved: boolean;
  amount: number;
  authCode?: string | null;
  rrn?: string | null;
  terminalId?: string | null;
  message?: string | null;
}

export interface TerminalStatusResult {
  reference: string;
  status: string;
  approved?: boolean | null;
  amount?: number | null;
  authCode?: string | null;
  rrn?: string | null;
  message?: string | null;
}

export interface CustomerDisplayResult {
  connection: string;
  shown: boolean;
  line1: string;
  line2: string;
}
