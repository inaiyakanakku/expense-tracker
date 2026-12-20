export function formatAuthError(err: unknown, fallback = 'Authentication failed.'): string {
  if (!(err instanceof Error)) return fallback;
  const code = (err as { code?: string }).code ?? '';

  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return 'Incorrect email or password. Please try again.';
  }
  if (code === 'auth/user-not-found') {
    return 'No account found for this email. Try creating a new account.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error. Your offline ledger is still available locally.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in popup was closed before completing.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This web domain is not authorized in Firebase Authentication settings.';
  }
  return err.message || fallback;
}
