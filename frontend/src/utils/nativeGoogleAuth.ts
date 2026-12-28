import { Call } from '@wailsio/runtime';

type NativeGoogleWindow = Window & {
  wails?: {
    googleSignIn?: (callbackId: string, serverClientId: string) => void;
  };
  _kodaGoogleSignInCallback?: (callbackId: string, idToken: string | null, error: string | null) => void;
};

export function isNativeGoogleSignInAvailable(): boolean {
  const win = window as NativeGoogleWindow;
  return typeof win.wails?.googleSignIn === 'function';
}

export async function nativeGoogleOAuthLogin<T>(): Promise<T> {
  const win = window as NativeGoogleWindow;
  const bridge = win.wails?.googleSignIn;
  if (!bridge) {
    throw new Error('Native Google Sign-In bridge is unavailable.');
  }

  const serverClientId = (await Call.ByName('main.App.GetGoogleWebClientID')) as string;
  const idToken = await new Promise<string>((resolve, reject) => {
    const callbackId = `gsignin_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const prev = win._kodaGoogleSignInCallback;
    const timer = window.setTimeout(() => {
      win._kodaGoogleSignInCallback = prev;
      reject(new Error('Google sign-in timed out.'));
    }, 120_000);

    win._kodaGoogleSignInCallback = (id, token, error) => {
      if (id !== callbackId) {
        prev?.(id, token, error);
        return;
      }
      window.clearTimeout(timer);
      win._kodaGoogleSignInCallback = prev;
      if (error === 'CANCELLED') {
        reject(new Error('Google sign-in cancelled.'));
        return;
      }
      if (error || !token) {
        reject(new Error(error || 'Failed to obtain Google ID token.'));
        return;
      }
      resolve(token);
    };

    try {
      bridge.call(win.wails, callbackId, serverClientId);
    } catch (err) {
      window.clearTimeout(timer);
      win._kodaGoogleSignInCallback = prev;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });

  return Call.ByName('main.App.OAuthLoginWithIDToken', 'google', idToken) as Promise<T>;
}
