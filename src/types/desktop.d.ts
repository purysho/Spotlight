export {};

declare global {
  interface Window {
    spotlightDesktop?: {
      isDesktop: true;
      openProjector: () => void;
      openExternal: (url: string) => void;
    };
  }
}
