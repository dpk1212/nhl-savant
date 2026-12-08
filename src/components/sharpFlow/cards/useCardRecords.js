import { useSyncExternalStore } from 'react';
import { subscribeCardRecords, getCardRecords } from '../../../lib/cardRecords.js';

/** Our own graded record, published once by the page that loads the results file. */
export function useCardRecords() {
  return useSyncExternalStore(subscribeCardRecords, getCardRecords, () => null);
}
