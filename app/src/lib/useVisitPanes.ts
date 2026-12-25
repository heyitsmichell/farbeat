import { useWindowDimensions } from 'react-native';
import { visitTwoPanes } from './twoPane';
import { useFold } from './useFold';
import { useWindowClass } from './windowClass';

export function useVisitPanes(): boolean {
  const { fontScale } = useWindowDimensions();
  return visitTwoPanes(useWindowClass().cls === 'expanded', useFold().book, fontScale);
}
