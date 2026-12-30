import { useEffect, useRef, useState } from 'react';

interface RollingValueProps {
  value: string | number;
  numericValue?: number;
  className?: string;
}

/**
 * Lightweight GPU-only directional odometer animation for BPM and Key changes.
 */
export function RollingValue({ value, numericValue, className = '' }: RollingValueProps) {
  const prevRef = useRef<number | string>(numericValue ?? value);
  const [anim, setAnim] = useState<'none' | 'up' | 'down'>('none');
  const [animKey, setAnimKey] = useState(0);

  useEffect(() => {
    const current = numericValue ?? value;
    const prev = prevRef.current;
    if (current === prev) return;

    let dir: 'up' | 'down' = 'up';
    if (typeof current === 'number' && typeof prev === 'number') {
      dir = current >= prev ? 'up' : 'down';
    }
    prevRef.current = current;
    setAnim(dir);
    setAnimKey((k) => k + 1);
  }, [value, numericValue]);

  const animClass = anim === 'up' ? 'roll-up' : anim === 'down' ? 'roll-down' : '';

  return (
    <span className={`inline-flex overflow-hidden align-baseline ${className}`}>
      <span key={animKey} className={`inline-block will-change-transform ${animClass}`}>
        {value}
      </span>
    </span>
  );
}
