/// <reference types="vite/client" />

export {};

interface GitApi {
  config: {
    get: () => Promise<{ configured: boolean; onboardingComplete: boolean; language: string; runAtStartup: boolean }>;
    setKey: (key: string) => Promise<boolean>;
    getKey: () => Promise<string>;
    setLanguage: (language: string) => Promise<boolean>;
    finishOnboarding: () => Promise<boolean>;
    setStartup: (enabled: boolean) => Promise<boolean>;
  };
  system: {
    listRecent: () => Promise<GitRecentItem[]>;
    open: (target: string) => Promise<string>;
    launchApp: (name: string) => Promise<boolean>;
    clipboard: (text: string) => Promise<boolean>;
    setVolume: (value: number) => Promise<number>;
    getVolume: () => Promise<number | null>;
    runApproved: (command: string) => Promise<{ ok: boolean; stdout: string; stderr: string }>;
    info: () => Promise<any>;
  };
  memory: {
    list: () => Promise<{ shortTerm: string[]; longTerm: string[]; preferences: Record<string, unknown>; tasks: string[] }>;
    save: (memory: any) => Promise<boolean>;
    clear: () => Promise<boolean>;
  };
  audit: { list: () => Promise<any[]> };
  screen: {
    sources: () => Promise<{ id: string; name: string }[]>;
    capture: (id: string) => Promise<string>;
  };
  computer: {
    mouse: (action: { type: 'move' | 'left' | 'right' | 'double'; x: number; y: number }) => Promise<boolean>;
    keyboard: (text: string) => Promise<boolean>;
  };
}

declare global {
  interface GitRecentItem {
    name: string;
    path: string;
    isDir: boolean;
    modified: number;
  }

  interface Window {
    git: GitApi;
  }
}
