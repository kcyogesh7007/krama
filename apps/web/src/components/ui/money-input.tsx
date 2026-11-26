import { paisaToInput, parseRupeesToPaisa } from '@krama/shared';
import { useState } from 'react';
import { cn } from '../../lib/forms';
import { Input } from './field';

/**
 * Rupee amount input that hands the form integer paisa (or null when it isn't a valid amount).
 * People type "1,50,000" or "1500.50"; we never use floating-point maths on the way.
 */
export function MoneyInput({
  value,
  onChange,
  className,
  ...rest
}: {
  value: number | null;
  onChange: (paisa: number | null) => void;
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-label'?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(value === null ? '' : paisaToInput(value));
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-subtle">
        NPR
      </span>
      <Input
        {...rest}
        inputMode="decimal"
        autoComplete="off"
        className={cn('tabular pl-12 text-right', className)}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseRupeesToPaisa(e.target.value));
        }}
      />
    </div>
  );
}
