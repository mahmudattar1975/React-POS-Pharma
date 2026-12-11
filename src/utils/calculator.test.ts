import { describe, expect, it } from 'vitest';
import {
  applyOperator,
  formatCalculatorValue,
  initialCalculatorState,
  inputDigit,
  inputOperator,
  pressClear,
  pressKey,
  pressPercent,
  pressToggleSign,
  type CalculatorState,
} from './calculator';

function run(keys: string[]): CalculatorState {
  return keys.reduce((state, key) => pressKey(state, key), { ...initialCalculatorState });
}

describe('basic entry', () => {
  it('builds multi-digit numbers and replaces a leading zero', () => {
    expect(run(['1', '2', '3']).display).toBe('123');
    expect(run(['0', '5']).display).toBe('5');
  });

  it('ignores a second decimal point and caps entry length', () => {
    expect(run(['1', '.', '.', '5']).display).toBe('1.5');
    const long = run(Array.from({ length: 20 }, () => '9'));
    expect(long.display.replace(/[^0-9]/g, '').length).toBe(16);
  });
});

describe('arithmetic (immediate execution)', () => {
  it('chains operations left-to-right like a till calculator', () => {
    // 2 + 3 = 5, then x 4 = 20 (no precedence surprises at the counter)
    expect(run(['2', '+', '3', '*', '4', '=']).display).toBe('20');
  });

  it('subtracts, multiplies and divides', () => {
    expect(run(['9', '-', '4', '=']).display).toBe('5');
    expect(run(['6', '*', '7', '=']).display).toBe('42');
    expect(run(['1', '/', '4', '=']).display).toBe('0.25');
  });

  it('changing the operator before typing replaces it', () => {
    expect(run(['5', '+', '-', '3', '=']).display).toBe('2');
  });

  it('equals without a pending operator is a no-op', () => {
    expect(run(['5', '=']).display).toBe('5');
  });

  it('reports the last expression for the history readout', () => {
    expect(run(['1', '2', '+', '8', '=']).expression).toBe('12 + 8 =');
  });
});

describe('percent, sign, backspace, clear', () => {
  it('percent divides the current entry by 100 (discount math)', () => {
    expect(run(['2', '0', '0', '%']).display).toBe('2');
    expect(pressPercent({ ...initialCalculatorState, display: '50' }).display).toBe('0.5');
  });

  it('toggles the sign of the entry', () => {
    expect(run(['5', '+/-']).display).toBe('5'); // unknown key is ignored by pressKey
    expect(pressToggleSign({ ...initialCalculatorState, display: '5' }).display).toBe('-5');
    expect(pressToggleSign({ ...initialCalculatorState, display: '-5' }).display).toBe('5');
  });

  it('backspace deletes digits and floors at zero', () => {
    expect(run(['1', '2', '3', 'Backspace']).display).toBe('12');
    expect(run(['5', 'Backspace', 'Backspace']).display).toBe('0');
  });

  it('clear resets everything', () => {
    expect(pressClear(run(['9', '+'])).display).toBe('0');
    expect(run(['9', '+', 'Escape']).display).toBe('0');
  });
});

describe('errors and formatting', () => {
  it('divide by zero surfaces Error and recovers on the next digit', () => {
    const errored = run(['1', '/', '0', '=']);
    expect(errored).toMatchObject({ display: 'Error', error: true });
    expect(inputDigit(errored, '7').display).toBe('7');
  });

  it('applyOperator returns null only for division by zero', () => {
    expect(applyOperator(1, '/', 0)).toBeNull();
    expect(applyOperator(1, '/', 2)).toBe(0.5);
  });

  it('formatCalculatorValue trims float noise and normalizes -0', () => {
    expect(formatCalculatorValue(0.1 + 0.2)).toBe('0.3');
    expect(formatCalculatorValue(-0)).toBe('0');
    expect(formatCalculatorValue(Number.POSITIVE_INFINITY)).toBe('Error');
    expect(inputOperator({ ...initialCalculatorState, display: '2', accumulator: 1, operator: '+', waitingForOperand: false }, '*').display).toBe('3');
  });
});
