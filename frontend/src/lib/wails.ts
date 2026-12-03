import { Browser, Events } from '@wailsio/runtime';

/** Opens a URL in the user's default system browser. */
export function BrowserOpenURL(url: string): Promise<void> {
  return Browser.OpenURL(url);
}

/**
 * Subscribes to a backend event. The handler receives the event payload directly.
 * Returns an unsubscribe function.
 */
export function EventsOn(eventName: string, callback: (data: any) => void): () => void {
  return Events.On(eventName, (event: { data: any }) => callback(event?.data));
}

/** Removes all listeners registered for the given event name. */
export function EventsOff(eventName: string): void {
  Events.Off(eventName);
}
