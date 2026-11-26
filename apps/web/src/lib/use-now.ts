import { useState } from 'react';

/** "Now", fixed for the component's lifetime, so renders stay pure (for overdue checks etc.). */
export function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}
