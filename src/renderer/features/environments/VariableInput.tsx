import { useLayoutEffect, useRef, useState, type InputHTMLAttributes, type MouseEvent } from 'react';
import { VARIABLE_PATTERN } from '@core/variables/variable-resolver';
import { maskSecret } from '@shared/utils/mask-secret';
import { useVariableLookup, type VariableInfo } from './variable-context';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onChange(value: string): void;
  /** Layout of the outer box (flex sizing). `className` styles the text field itself. */
  wrapperClassName?: string;
};

const SCOPE_LABEL: Record<VariableInfo['scope'], string> = {
  local: 'Local',
  environment: 'Environment',
  collection: 'Collection',
  global: 'Global',
  dynamic: 'Dynamic',
};

/**
 * Text input that colours `{{variables}}`: resolved ones green, undefined ones orange.
 * A mirror layer behind a transparent-text input does the colouring; hovering a variable shows its value.
 */
export function VariableInput({ value, onChange, className = '', wrapperClassName = '', ...rest }: Props) {
  const lookup = useVariableLookup();
  const inputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [tip, setTip] = useState<{ name: string; x: number; y: number } | null>(null);

  const hasVars = !!lookup && value.includes('{{');
  useLayoutEffect(() => {
    if (hasVars) setScrollLeft(inputRef.current?.scrollLeft ?? 0);
  }, [hasVars, value]);

  if (!hasVars) {
    return (
      <div className={`min-w-0 ${wrapperClassName}`}>
        <input {...rest} ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} className={`w-full ${className}`} />
      </div>
    );
  }

  const parts: { text: string; name?: string }[] = [];
  let last = 0;
  for (const m of value.matchAll(VARIABLE_PATTERN)) {
    if (m.index > last) parts.push({ text: value.slice(last, m.index) });
    parts.push({ text: m[0], name: m[1] });
    last = m.index + m[0].length;
  }
  if (last < value.length) parts.push({ text: value.slice(last) });

  const onMouseMove = (e: MouseEvent) => {
    const spans = mirrorRef.current?.querySelectorAll<HTMLElement>('[data-var]') ?? [];
    for (const span of spans) {
      const r = span.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        const name = span.dataset['var'] ?? '';
        if (tip?.name !== name) setTip({ name, x: r.left, y: r.bottom + 4 });
        return;
      }
    }
    if (tip) setTip(null);
  };

  const info = tip ? lookup(tip.name) : undefined;

  return (
    <div className={`relative min-w-0 ${wrapperClassName}`} onMouseMove={onMouseMove} onMouseLeave={() => setTip(null)}>
      <div ref={mirrorRef} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre">
        <div className={`${className} !border-transparent !bg-transparent`} style={{ transform: `translateX(${-scrollLeft}px)` }}>
          {parts.map((p, i) =>
            p.name === undefined ? (
              <span key={i}>{p.text}</span>
            ) : (
              <span
                key={i}
                data-var={p.name}
                className={
                  lookup(p.name)
                    ? 'rounded-sm bg-emerald-500/15 text-emerald-400'
                    : 'rounded-sm bg-orange-500/15 text-orange-400 underline decoration-wavy'
                }
              >
                {p.text}
              </span>
            ),
          )}
        </div>
      </div>
      <input
        {...rest}
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
        onSelect={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
        className={`${className} relative w-full !bg-transparent text-transparent caret-[var(--text)] selection:bg-accent/30`}
      />
      {tip && (
        <div
          role="tooltip"
          style={{ left: tip.x, top: tip.y }}
          className="fixed z-50 max-w-sm rounded border border-border bg-elevated px-2 py-1.5 text-xs shadow-lg"
        >
          <div className="font-mono">{`{{${tip.name}}}`}</div>
          {info ? (
            <div className="mt-0.5 break-all text-muted">
              <span className="text-text">{info.secret ? maskSecret(info.value) : info.value || '(empty)'}</span> ·{' '}
              {SCOPE_LABEL[info.scope]}
            </div>
          ) : (
            <div className="mt-0.5 text-orange-400">Variable not defined in the active environment</div>
          )}
        </div>
      )}
    </div>
  );
}
