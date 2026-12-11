// Pure calculator engine (immediate execution, like a physical till calculator).
// No eval(): operations fold left-to-right as operators are pressed, which is exactly how a
// cashier chains "price x qty + discount" at the counter. All functions are pure and unit-tested;
// the React shell (components/common/CalculatorLauncher.tsx) only renders this state.

export type CalculatorOperator = '+' | '-' | '*' | '/';

export interface CalculatorState {
  /** Current entry/result as plain (ungrouped) text so digits can keep appending. */
  display: string;
  accumulator: number | null;
  operator: CalculatorOperator | null;
  /** Next digit starts a fresh entry (after an operator or equals). */
  waitingForOperand: boolean;
  /** Last completed "a op b = c" line, for the history/expression readout. */
  expression: string;
  error: boolean;
}

export interface CalculatorHistoryEntry {
  expression: string;
  result: string;
}

export const initialCalculatorState: CalculatorState = {
  display: '0',
  accumulator: null,
  operator: null,
  waitingForOperand: false,
  expression: '',
  error: false,
};

const MAX_ENTRY_CHARS = 16;

/** Trim floating-point noise (0.1 + 0.2) while keeping money-grade precision for display. */
export function formatCalculatorValue(value: number): string {
  if (!Number.isFinite(value)) return 'Error';
  const rounded = Number.parseFloat(value.toPrecision(12));
  if (Object.is(rounded, -0)) return '0';
  return String(rounded);
}

function parseDisplay(display: string): number {
  const value = Number.parseFloat(display);
  return Number.isFinite(value) ? value : 0;
}

export function applyOperator(left: number, operator: CalculatorOperator, right: number): number | null {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return right === 0 ? null : left / right;
  }
}

function errorState(state: CalculatorState): CalculatorState {
  return { ...initialCalculatorState, display: 'Error', error: true, expression: state.expression };
}

export function inputDigit(state: CalculatorState, digit: string): CalculatorState {
  if (state.error) return { ...initialCalculatorState, display: digit };
  if (state.waitingForOperand) {
    return { ...state, display: digit, waitingForOperand: false };
  }
  if (state.display.replace(/[^0-9]/g, '').length >= MAX_ENTRY_CHARS) return state;
  const display = state.display === '0' || state.display === '-0' ? (state.display.startsWith('-') ? `-${digit}` : digit) : state.display + digit;
  return { ...state, display };
}

export function inputDecimalPoint(state: CalculatorState): CalculatorState {
  if (state.error) return { ...initialCalculatorState, display: '0.' };
  if (state.waitingForOperand) return { ...state, display: '0.', waitingForOperand: false };
  if (state.display.includes('.')) return state;
  return { ...state, display: `${state.display}.` };
}

export function inputOperator(state: CalculatorState, operator: CalculatorOperator): CalculatorState {
  if (state.error) return state;
  const value = parseDisplay(state.display);

  if (state.accumulator !== null && state.operator && !state.waitingForOperand) {
    const result = applyOperator(state.accumulator, state.operator, value);
    if (result === null) return errorState(state);
    return {
      display: formatCalculatorValue(result),
      accumulator: result,
      operator,
      waitingForOperand: true,
      expression: `${formatCalculatorValue(result)} ${operator}`,
      error: false,
    };
  }

  return {
    ...state,
    accumulator: value,
    operator,
    waitingForOperand: true,
    expression: `${formatCalculatorValue(value)} ${operator}`,
  };
}

export function pressEquals(state: CalculatorState): CalculatorState {
  if (state.error || state.accumulator === null || !state.operator) return state;
  const right = parseDisplay(state.display);
  const result = applyOperator(state.accumulator, state.operator, right);
  if (result === null) return errorState(state);
  return {
    display: formatCalculatorValue(result),
    accumulator: null,
    operator: null,
    waitingForOperand: true,
    expression: `${formatCalculatorValue(state.accumulator)} ${state.operator} ${formatCalculatorValue(right)} =`,
    error: false,
  };
}

export function pressClear(state: CalculatorState): CalculatorState {
  void state;
  return { ...initialCalculatorState };
}

export function pressBackspace(state: CalculatorState): CalculatorState {
  if (state.error || state.waitingForOperand) return state.error ? { ...initialCalculatorState } : state;
  const trimmed = state.display.slice(0, -1);
  return { ...state, display: trimmed === '' || trimmed === '-' ? '0' : trimmed };
}

export function pressPercent(state: CalculatorState): CalculatorState {
  if (state.error) return state;
  return { ...state, display: formatCalculatorValue(parseDisplay(state.display) / 100) };
}

export function pressToggleSign(state: CalculatorState): CalculatorState {
  if (state.error || state.display === '0') return state;
  return {
    ...state,
    display: state.display.startsWith('-') ? state.display.slice(1) : `-${state.display}`,
  };
}

/** Run a keypad key ("0".."9", ".", "+", "-", "*", "/", "=", "Enter", "Escape", "Backspace", "%") through the engine. */
export function pressKey(state: CalculatorState, key: string): CalculatorState {
  if (/^[0-9]$/.test(key)) return inputDigit(state, key);
  switch (key) {
    case '.':
    case ',':
      return inputDecimalPoint(state);
    case '+':
    case '-':
    case '*':
    case '/':
      return inputOperator(state, key);
    case 'x':
    case 'X':
      return inputOperator(state, '*');
    case '=':
    case 'Enter':
      return pressEquals(state);
    case 'Escape':
      return pressClear(state);
    case 'Backspace':
      return pressBackspace(state);
    case '%':
      return pressPercent(state);
    default:
      return state;
  }
}
