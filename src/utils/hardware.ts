// Pure validation for the hardware settings screen. Kept out of the component so the rules are
// unit-tested and the same check can guard whatever consumes the configuration later.
import type { HardwareSettings } from '../types/hardware';

export type HardwareFieldErrors = Partial<Record<keyof HardwareSettings, string>>;

export function validateHardwareSettings(s: HardwareSettings): HardwareFieldErrors {
  const errors: HardwareFieldErrors = {};

  if (s.terminalConnection !== 'disabled') {
    if (!s.terminalAddress.trim()) {
      errors.terminalAddress =
        s.terminalConnection === 'serial' ? 'Enter the serial port (COM3).' : 'Enter the terminal address.';
    }
    if (s.terminalConnection === 'tcp') {
      const port = Number(s.terminalPort);
      if (!Number.isSafeInteger(port) || port < 1 || port > 65535) errors.terminalPort = 'Port must be 1-65535.';
    }
    if (!Number.isSafeInteger(s.terminalTimeoutMs) || s.terminalTimeoutMs < 1000 || s.terminalTimeoutMs > 120000) {
      errors.terminalTimeoutMs = 'Timeout must be 1000-120000 ms.';
    }
    if (s.terminalConnection === 'cloud' && !s.terminalId.trim()) {
      errors.terminalId = 'Cloud terminals need the terminal ID.';
    }
  }

  if (s.drawerConnection === 'printer' && !s.drawerPrinter.trim()) {
    errors.drawerPrinter = 'Enter the receipt printer name.';
  }
  if (s.drawerConnection === 'relay' && !s.drawerPort.trim()) {
    errors.drawerPort = 'Enter the relay port (COM3).';
  }

  return errors;
}

// Whether the configuration would actually reach a device. `mock` is deliberately false: it
// exercises the checkout flow without opening a real drawer or charging a real terminal.
export function usesRealTerminal(s: HardwareSettings): boolean {
  return s.terminalConnection === 'tcp' || s.terminalConnection === 'serial' || s.terminalConnection === 'cloud';
}

export function usesRealDrawer(s: HardwareSettings): boolean {
  return s.drawerConnection === 'printer' || s.drawerConnection === 'relay';
}
