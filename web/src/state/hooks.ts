// Reading the store from components. Each hook re-renders its component only when what it returns changes (by
// reference), so select the smallest piece you need. Never copy store state into useState; never edit S outside mutate().
import { useSyncExternalStore } from 'react';
import { canEdit, store, type AppState, type ViewState } from './store';

/** Any slice of the store. The selector must return something already in the state (or a primitive), not a new object. */
export function useStore<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()));
}
/** The plan S and computed C, a new object after every edit or recompute. */
export const usePlan = () => useStore(s => s.plan);
/** View-only state: selection, the open view, the filter, toggles. */
export const useView = (): ViewState => useStore(s => s.v);
/** Whether the open plan can be changed here: false for a viewer (#375). Edit controls hide or disable on it. */
export const useCanEdit = () => useStore(canEdit);
