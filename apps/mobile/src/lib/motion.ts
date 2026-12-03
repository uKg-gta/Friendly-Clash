import { AccessibilityInfo } from 'react-native';
import { useEffect, useState } from 'react';
import { motion } from '@/theme';
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduced(enabled);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return reduced;
}
export function motionDuration(reduced: boolean, duration: number = motion.standard): number {
  return reduced ? 0 : duration;
}
