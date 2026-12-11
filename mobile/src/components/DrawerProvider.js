// One place that owns whether the side drawer is open, so any screen can put a
// menu button in its header and the drawer itself lives once, in the layout.

import { createContext, useContext, useMemo, useState } from 'react';

const DrawerContext = createContext({ open: false, openDrawer: () => {}, closeDrawer: () => {} });

export function DrawerProvider({ children }) {
  const [open, setOpen] = useState(false);
  const value = useMemo(
    () => ({ open, openDrawer: () => setOpen(true), closeDrawer: () => setOpen(false) }),
    [open],
  );
  return <DrawerContext.Provider value={value}>{children}</DrawerContext.Provider>;
}

export function useDrawer() {
  return useContext(DrawerContext);
}
