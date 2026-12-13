// localStorage can throw on read or write: Safari's private and lockdown modes, iframes with storage blocked,
// and a full quota. These wrappers are for state the page can run without, so a failure is ignored.
export function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The value is not saved. Callers treat storage as optional.
  }
}
