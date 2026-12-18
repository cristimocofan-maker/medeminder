import { createContext, useContext } from "react";

type MobileMenuContextValue = {
  openMobileMenu: () => void;
};

const MobileMenuContext = createContext<MobileMenuContextValue>({ openMobileMenu: () => undefined });

export const MobileMenuProvider = MobileMenuContext.Provider;

/** Permite paginilor cu bara proprie de comenzi sa integreze butonul de meniu pe acelasi rand. */
export const useMobileMenu = (): MobileMenuContextValue => useContext(MobileMenuContext);
