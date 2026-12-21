import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Fade, IconButton, Paper, Stack, Typography } from '@mui/material';
import CalculateRoundedIcon from '@mui/icons-material/CalculateRounded';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import BackspaceOutlinedIcon from '@mui/icons-material/BackspaceOutlined';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import { T, useT } from '../../i18n';
import {
  formatCalculatorValue,
  initialCalculatorState,
  pressClear,
  pressKey,
  pressToggleSign,
  type CalculatorHistoryEntry,
  type CalculatorState,
} from '../../utils/calculator';

const MEMORY_KEY = 'pharmacy-calculator-memory';
const POSITION_KEY = 'pharmacy-calculator-position';
const BUTTON_POSITION_KEY = 'pharmacy-calculator-button-position';
const PANEL_WIDTH = 322;

interface CalcPosition { x: number; y: number }

function readPosition(): CalcPosition | null {
  try {
    const raw = globalThis.localStorage?.getItem(POSITION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CalcPosition>;
    return typeof parsed.x === 'number' && typeof parsed.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)
      ? { x: parsed.x, y: parsed.y }
      : null;
  } catch {
    return null;
  }
}

function clampToViewport(pos: CalcPosition, width: number, height: number): CalcPosition {
  const vw = globalThis.window?.innerWidth ?? width;
  const vh = globalThis.window?.innerHeight ?? height;
  return {
    x: Math.min(Math.max(8, pos.x), Math.max(8, vw - width - 8)),
    y: Math.min(Math.max(8, pos.y), Math.max(8, vh - height - 8)),
  };
}

function readMemory(): number {
  try {
    const raw = globalThis.localStorage?.getItem(MEMORY_KEY);
    const value = raw === null ? 0 : Number(raw);
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

/**
 * Global floating calculator (Phase: quick tools). A cashier reaches it from every screen via
 * the bottom-corner button without leaving the current task — discounts, VAT splits and change
 * checks are ten-second interruptions, not context switches. The arithmetic lives in
 * utils/calculator.ts (pure, tested); this shell owns display, memory, history and keyboard.
 */
export default function CalculatorLauncher() {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [calc, setCalc] = useState<CalculatorState>({ ...initialCalculatorState });
  // Mirror of calc state for event handlers: history side-effects must not live inside a
  // setState updater (StrictMode double-invokes updaters in dev and would duplicate entries).
  const calcRef = useRef(calc);
  const updateCalc = useCallback((next: CalculatorState) => {
    calcRef.current = next;
    setCalc(next);
  }, []);
  const [memory, setMemory] = useState<number>(() => readMemory());
  // Free-floating panel position (null = default bottom-end anchor). Dragged from the header
  // bar using pointer capture; persisted so the cashier's spot survives reloads.
  const [position, setPosition] = useState<CalcPosition | null>(() => readPosition());
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  // Launcher icon is also movable (drag to any place). Click still toggles when not dragged.
  const [buttonPos, setButtonPos] = useState<CalcPosition | null>(() => {
    try {
      const raw = globalThis.localStorage?.getItem(BUTTON_POSITION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<CalcPosition>;
      return typeof parsed.x === 'number' && typeof parsed.y === 'number' ? { x: parsed.x, y: parsed.y } : null;
    } catch { return null; }
  });
  const buttonDragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const [buttonDragging, setButtonDragging] = useState(false);

  useEffect(() => {
    try {
      if (position) globalThis.localStorage?.setItem(POSITION_KEY, JSON.stringify(position));
    } catch {
      // Position is a convenience; a blocked store must never break the calculator.
    }
  }, [position]);

  useEffect(() => {
    try {
      if (buttonPos) globalThis.localStorage?.setItem(BUTTON_POSITION_KEY, JSON.stringify(buttonPos));
    } catch {
      // Position is a convenience; a blocked store must never break the calculator.
    }
  }, [buttonPos]);

  // Keep a saved position reachable after a window resize (monitor change, zoom).
  // Height is measured inside the handler, never during render.
  useEffect(() => {
    if (!position) return;
    const onResize = () => {
      const el = panelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPosition((prev) => {
        if (!prev) return prev;
        const clamped = clampToViewport(prev, rect.width, rect.height);
        return clamped.x !== prev.x || clamped.y !== prev.y ? clamped : prev;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [position]);

  useEffect(() => {
    if (!buttonPos) return;
    const onResize = () => {
      setButtonPos((prev) => {
        if (!prev) return prev;
        const clamped = clampToViewport(prev, 56, 56);
        return clamped.x !== prev.x || clamped.y !== prev.y ? clamped : prev;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [buttonPos]);

  const onHeaderPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const el = panelRef.current;
    if (!el || e.button !== 0) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: rect.left, originY: rect.top };
    setDragging(true);
  }, []);

  const onButtonPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    buttonDragRef.current = { startX: e.clientX, startY: e.clientY, originX: rect.left, originY: rect.top, moved: false };
    setButtonDragging(true);
  }, []);

  useEffect(() => {
    if (!buttonDragging) return;
    const onMove = (e: PointerEvent) => {
      const drag = buttonDragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
      if (!drag.moved) return;
      setButtonPos(clampToViewport({ x: drag.originX + dx, y: drag.originY + dy }, 56, 56));
    };
    const onUp = () => {
      // keep moved flag for click suppression; clear dragging state
      setButtonDragging(false);
      window.setTimeout(() => { buttonDragRef.current = null; }, 0);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [buttonDragging]);

  // Window-level move/up: drags keep tracking even when the pointer leaves the header bar.
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const el = panelRef.current;
      if (!drag || !el) return;
      const rect = el.getBoundingClientRect();
      setPosition(clampToViewport(
        { x: drag.originX + (e.clientX - drag.startX), y: drag.originY + (e.clientY - drag.startY) },
        rect.width,
        rect.height,
      ));
    };
    const onUp = () => {
      dragRef.current = null;
      setDragging(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging]);
  const [history, setHistory] = useState<CalculatorHistoryEntry[]>([]);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(MEMORY_KEY, String(memory));
    } catch {
      // Memory is a convenience; a blocked store must never break the calculator.
    }
  }, [memory]);

  const applyKey = useCallback((key: string) => {
    const prev = calcRef.current;
    const next = pressKey(prev, key);
    updateCalc(next);
    if ((key === '=' || key === 'Enter') && prev.operator && !next.error && next.expression !== prev.expression) {
      setHistory((entries) => [{ expression: next.expression, result: next.display }, ...entries].slice(0, 6));
    }
  }, [updateCalc]);

  // Physical keyboard works while the panel is open — but never steals keys from form fields
  // (except Escape, which closes the panel when focus is outside an input).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;
      if (inField) return;
      if (/^[0-9.]$/.test(e.key) || ['+', '-', '*', '/', '%'].includes(e.key)) {
        applyKey(e.key);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        applyKey('Enter');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        applyKey('Backspace');
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, applyKey]);

  const currentValue = Number.parseFloat(calc.display);

  const memoryRecall = useCallback(() => {
    updateCalc({ ...calcRef.current, display: formatCalculatorValue(memory), waitingForOperand: false, error: false });
  }, [memory, updateCalc]);

  const copyResult = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(calc.display);
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard unavailable (permissions/insecure context): the value stays on screen to read.
    }
  }, [calc.display]);

  const keys: Array<{ label: string; key?: string; action?: () => void; kind?: 'op' | 'danger' | 'equals' | 'util' }> = [
    { label: 'C', action: () => updateCalc(pressClear(calc)), kind: 'danger' },
    { label: '⌫', key: 'Backspace', kind: 'util' },
    { label: '%', key: '%', kind: 'util' },
    { label: '÷', key: '/', kind: 'op' },
    { label: '7', key: '7' }, { label: '8', key: '8' }, { label: '9', key: '9' }, { label: '×', key: '*', kind: 'op' },
    { label: '4', key: '4' }, { label: '5', key: '5' }, { label: '6', key: '6' }, { label: '−', key: '-', kind: 'op' },
    { label: '1', key: '1' }, { label: '2', key: '2' }, { label: '3', key: '3' }, { label: '+', key: '+', kind: 'op' },
    { label: '±', action: () => updateCalc(pressToggleSign(calc)), kind: 'util' },
    { label: '0', key: '0' }, { label: '.', key: '.', kind: 'util' },
    { label: '=', key: 'Enter', kind: 'equals' },
  ];

  return (
    <>
      {open && (
        <Fade in timeout={180}>
          <Paper
            ref={panelRef}
            role="dialog"
            aria-label={tr('Calculator')}
            elevation={10}
            sx={{
              position: 'fixed',
              ...(position ? { left: position.x, top: position.y } : { bottom: 92, insetInlineEnd: 20 }),
              zIndex: 1250,
              width: PANEL_WIDTH,
              maxWidth: 'calc(100vw - 24px)',
              borderRadius: '20px',
              overflow: 'hidden',
              border: '1px solid',
              borderColor: 'divider',
              ...(dragging ? { boxShadow: 16, userSelect: 'none' } : {}),
            }}
          >
            <Stack
              direction="row"
              onPointerDown={onHeaderPointerDown}
              sx={{
                alignItems: 'center',
                justifyContent: 'space-between',
                px: 1.5,
                py: 0.75,
                background: 'linear-gradient(135deg, #1565c0 0%, #0f766e 100%)',
                color: '#fff',
                cursor: dragging ? 'grabbing' : 'grab',
                touchAction: 'none',
              }}
            >
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                <T>Calculator</T>
              </Typography>
              <IconButton
                size="small"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setOpen(false)}
                aria-label={tr('Close calculator')}
                sx={{ color: '#fff' }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Stack>

            <Box
              sx={{
                mx: 1.5,
                mt: 1.5,
                px: 2,
                py: 1.25,
                borderRadius: 2.5,
                background: 'linear-gradient(160deg, #0d3448 0%, #0a2a3c 100%)',
                boxShadow: 'inset 0 2px 10px rgba(0,0,0,0.35)',
              }}
            >
              <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', minHeight: 20 }}>
                <Typography variant="caption" sx={{ color: '#7fd1c0', fontWeight: 700 }} dir="ltr">
                  {memory !== 0 ? 'M' : ''}
                </Typography>
                <Typography variant="caption" sx={{ color: '#9fc6d8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} dir="ltr">
                  {calc.expression}
                </Typography>
              </Stack>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
                <IconButton size="small" onClick={() => void copyResult()} aria-label={tr('Copy result')} sx={{ color: copied ? '#4ade80' : '#9fc6d8', '&:hover': { color: '#7fd1c0' } }}>
                  {copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                </IconButton>
                <Typography
                  dir="ltr"
                  aria-live="polite"
                  sx={{
                    fontSize: 36,
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    letterSpacing: '0.01em',
                    textAlign: 'end',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    color: calc.error ? '#f87171' : '#ffffff',
                    lineHeight: 1.15,
                  }}
                >
                  {calc.error ? tr('Cannot divide by zero') : calc.display}
                </Typography>
              </Stack>
            </Box>

            <Box sx={{ px: 1.5, pt: 0.5, pb: 0.5 }}>

              <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 0.5 }}>
                {(['MC', 'MR', 'M+', 'M−'] as const).map((label) => (
                  <Box
                    key={label}
                    component="button"
                    type="button"
                    onClick={() => {
                      if (label === 'MC') setMemory(0);
                      else if (label === 'MR') memoryRecall();
                      else if (label === 'M+') setMemory((m) => m + (Number.isFinite(currentValue) ? currentValue : 0));
                      else setMemory((m) => m - (Number.isFinite(currentValue) ? currentValue : 0));
                    }}
                    sx={{
                      border: 0,
                      background: 'transparent',
                      color: 'text.secondary',
                      font: 'inherit',
                      fontSize: 13,
                      fontWeight: 700,
                      px: 1.2,
                      py: 0.45,
                      borderRadius: 999,
                      cursor: 'pointer',
                      '&:hover': { color: 'primary.main', bgcolor: '#e6f2fb' },
                    }}
                  >
                    {label}
                  </Box>
                ))}
              </Stack>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 0.75, px: 1.5, pb: 1.5 }}>
              {keys.map((keyDef) => (
                <Box
                  key={keyDef.label}
                  component="button"
                  type="button"
                  aria-label={keyDef.label === '⌫' ? tr('Backspace') : keyDef.label}
                  onClick={() => {
                    if (keyDef.action) keyDef.action();
                    else if (keyDef.key) applyKey(keyDef.key);
                  }}
                  sx={(theme) => ({
                    height: 52,
                    border: 0,
                    borderRadius: '12px',
                    font: 'inherit',
                    fontSize: 18,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'grid',
                    placeItems: 'center',
                    transition: 'filter 0.12s ease, transform 0.05s ease, box-shadow 0.12s ease',
                    '&:hover': { filter: 'brightness(1.05)' },
                    '&:active': { transform: 'scale(0.95)' },
                    ...(keyDef.kind === 'equals'
                      ? { color: '#fff', background: 'linear-gradient(135deg, #1565c0 0%, #0f766e 100%)', boxShadow: '0 6px 16px rgba(15,101,192,0.35)' }
                      : keyDef.kind === 'op'
                        ? { color: 'primary.main', bgcolor: '#e3eefb' }
                        : keyDef.kind === 'danger'
                          ? { color: theme.palette.error.main, backgroundColor: 'rgba(211,47,47,0.10)' }
                          : keyDef.kind === 'util'
                            ? { color: 'text.secondary', bgcolor: '#eef4f1' }
                            : { color: 'text.primary', bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', boxShadow: '0 1px 3px rgba(11,43,58,0.06)' }),
                  })}
                >
                  {keyDef.label === '⌫' ? <BackspaceOutlinedIcon fontSize="small" /> : keyDef.label}
                </Box>
              ))}
            </Box>

            {history.length > 0 && (
              <Box sx={{ px: 2, pb: 1.5 }}>
                <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.04em' }}>
                    <T>History</T>
                  </Typography>
                  <IconButton
                    size="small"
                    onClick={() => setHistory([])}
                    aria-label={tr('Clear history')}
                    title={tr('Clear history')}
                    sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                  >
                    <DeleteSweepOutlinedIcon fontSize="small" />
                  </IconButton>
                </Stack>
                <Stack spacing={0.25} sx={{ mt: 0.25 }}>
                  {history.map((entry, index) => (
                    <Box
                      key={`${entry.expression}-${index}`}
                      component="button"
                      type="button"
                      onClick={() => updateCalc({ ...calcRef.current, display: entry.result, waitingForOperand: false, error: false })}
                      sx={{
                        border: 0,
                        background: 'transparent',
                        font: 'inherit',
                        textAlign: 'end',
                        cursor: 'pointer',
                        color: 'text.secondary',
                        fontSize: 13,
                        px: 0.5,
                        borderRadius: 1,
                        '&:hover': { bgcolor: 'action.hover', color: 'text.primary' },
                      }}
                      dir="ltr"
                    >
                      {entry.expression} {entry.result}
                    </Box>
                  ))}
                </Stack>
              </Box>
            )}
          </Paper>
        </Fade>
      )}

      <Box
        component="button"
        type="button"
        aria-label={tr('Calculator')}
        aria-expanded={open}
        onPointerDown={onButtonPointerDown}
        onClick={() => {
          if (buttonDragRef.current?.moved) return;
          setOpen((v) => !v);
        }}
        sx={(theme) => ({
          position: 'fixed',
          ...(buttonPos ? { left: buttonPos.x, top: buttonPos.y, bottom: 'auto', right: 'auto' } : { bottom: 20, insetInlineEnd: 20 }),
          zIndex: 1250,
          width: 56,
          height: 56,
          borderRadius: '50%',
          border: 0,
          cursor: buttonDragging ? 'grabbing' : 'pointer',
          touchAction: 'none',
          display: 'grid',
          placeItems: 'center',
          color: '#fff',
          background: 'linear-gradient(135deg, #1565c0 0%, #0f766e 100%)',
          boxShadow: theme.shadows[6],
          transition: buttonDragging ? 'none' : 'transform 0.15s ease, box-shadow 0.15s ease',
          '&:hover': buttonDragging ? {} : { transform: 'translateY(-2px)', boxShadow: theme.shadows[10] },
        })}
      >
        {open ? <CloseIcon /> : <CalculateRoundedIcon />}
      </Box>
    </>
  );
}
