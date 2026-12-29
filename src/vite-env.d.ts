/// <reference types="vite/client" />
import type React from 'react';
import type { Ft8ElectronApi } from '../electron/preload';

export interface ElectronWebviewElement extends HTMLElement {
  src: string;
  preload?: string;
  webpreferences?: string;
  reload: () => void;
  loadURL: (url: string) => Promise<void>;
  getURL: () => string;
  executeJavaScript: <T = unknown>(code: string, userGesture?: boolean) => Promise<T>;
  sendInputEvent: (event: {
    type: 'keyDown' | 'keyUp' | 'char';
    keyCode: string;
  }) => void;
  openDevTools: () => void;
}

declare global {
  interface Window {
    ft8Api?: Ft8ElectronApi;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<ElectronWebviewElement>,
        ElectronWebviewElement
      > & {
        src?: string;
        preload?: string;
        webpreferences?: string;
        allowpopups?: boolean;
        partition?: string;
      };
    }
  }
}
