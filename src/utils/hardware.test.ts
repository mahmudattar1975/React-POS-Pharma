import { describe, expect, it } from 'vitest';
import { DEFAULT_HARDWARE_SETTINGS } from '../types/hardware';
import { usesRealDrawer, usesRealTerminal, validateHardwareSettings } from './hardware';

const base = DEFAULT_HARDWARE_SETTINGS;

describe('hardware settings validation', () => {
  it('accepts the defaults: no hardware configured, nothing to validate', () => {
    expect(validateHardwareSettings(base)).toEqual({});
  });

  it('requires an address and a valid port for a TCP terminal', () => {
    expect(validateHardwareSettings({ ...base, terminalConnection: 'tcp', terminalAddress: '' })).toMatchObject({
      terminalAddress: expect.any(String),
      terminalPort: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, terminalConnection: 'tcp', terminalAddress: '192.168.1.20', terminalPort: 5000 })).toEqual({});
    expect(validateHardwareSettings({ ...base, terminalConnection: 'tcp', terminalAddress: '192.168.1.20', terminalPort: 70000 })).toMatchObject({
      terminalPort: expect.any(String),
    });
  });

  it('accepts a COM port for a serial terminal and ignores the TCP port', () => {
    expect(validateHardwareSettings({ ...base, terminalConnection: 'serial', terminalAddress: 'COM3', terminalPort: 0 })).toEqual({});
    expect(validateHardwareSettings({ ...base, terminalConnection: 'serial', terminalAddress: '  ' })).toMatchObject({
      terminalAddress: expect.any(String),
    });
  });

  it('requires the terminal id for a cloud terminal', () => {
    expect(validateHardwareSettings({ ...base, terminalConnection: 'cloud', terminalAddress: 'https://pay.example', terminalId: '' })).toMatchObject({
      terminalId: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, terminalConnection: 'cloud', terminalAddress: 'https://pay.example', terminalId: 'T-1' })).toEqual({});
  });

  it('bounds the timeout', () => {
    expect(validateHardwareSettings({ ...base, terminalConnection: 'mock', terminalTimeoutMs: 10 })).toMatchObject({
      terminalTimeoutMs: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, terminalConnection: 'mock', terminalTimeoutMs: 30_000 })).toEqual({});
  });

  it('requires a printer name or a relay port for the drawer', () => {
    expect(validateHardwareSettings({ ...base, drawerConnection: 'printer' })).toMatchObject({
      drawerPrinter: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, drawerConnection: 'printer', drawerPrinter: 'EPSON TM-T20' })).toEqual({});
    expect(validateHardwareSettings({ ...base, drawerConnection: 'relay', drawerPort: '' })).toMatchObject({
      drawerPort: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, drawerConnection: 'relay', drawerPort: 'COM4' })).toEqual({});
  });

  it('tells mock and disabled apart from real hardware', () => {
    expect(usesRealTerminal({ ...base, terminalConnection: 'mock' })).toBe(false);
    expect(usesRealTerminal({ ...base, terminalConnection: 'tcp' })).toBe(true);
    expect(usesRealDrawer({ ...base, drawerConnection: 'mock' })).toBe(false);
    expect(usesRealDrawer({ ...base, drawerConnection: 'printer' })).toBe(true);
  });

  it('validates the customer display only when it is enabled', () => {
    expect(validateHardwareSettings({ ...base, customerDisplayConnection: 'tcp', customerDisplayAddress: '', customerDisplayPort: 0 })).toMatchObject({
      customerDisplayAddress: expect.any(String),
      customerDisplayPort: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, customerDisplayConnection: 'mock', customerDisplayColumns: 5 })).toMatchObject({
      customerDisplayColumns: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, customerDisplayConnection: 'mock' })).toEqual({});
    expect(validateHardwareSettings({ ...base, customerDisplayConnection: 'serial', customerDisplayPortName: '' })).toMatchObject({
      customerDisplayPortName: expect.any(String),
    });
    expect(validateHardwareSettings({ ...base, customerDisplayConnection: 'serial', customerDisplayPortName: 'COM4' })).toEqual({});
    expect(validateHardwareSettings({ ...base, customerDisplayConnection: 'serial', customerDisplayPortName: 'COM4 ' })).toEqual({});
  });
});
