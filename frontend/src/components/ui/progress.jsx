import * as React from 'react';

import { cn } from './utils';

/**
 * Progress (shadcn/ui). Misma API y estilos que el componente de shadcn,
 * sin depender de @radix-ui/react-progress.
 */
const Progress = React.forwardRef(({ className, value, indicatorClassName, ...props }, ref) => {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div
      ref={ref}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      data-slot="progress"
      className={cn('relative h-2 w-full overflow-hidden rounded-full bg-primary/20', className)}
      {...props}
    >
      <div
        data-slot="progress-indicator"
        className={cn('h-full w-full flex-1 bg-primary transition-all', indicatorClassName)}
        style={{ transform: `translateX(-${100 - pct}%)` }}
      />
    </div>
  );
});
Progress.displayName = 'Progress';

export { Progress };
