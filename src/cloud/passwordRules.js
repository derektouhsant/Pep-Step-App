export function friendlyAuthError(error) {
  const text = String(error?.message || error || '');
  const msg = text.toLowerCase();
  if (msg.includes('invalid login') || msg.includes('invalid credentials')) {
    return 'That email or password is not right.';
  }
  if (
    msg.includes('already registered') ||
    msg.includes('already been registered') ||
    msg.includes('user already')
  ) {
    return 'An account with that email already exists. Sign in instead.';
  }
  if (msg.includes('weak') || msg.includes('pwned') || (msg.includes('password') && msg.includes('at least'))) {
    return 'Use at least 8 characters.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Check your email to confirm your account, then sign in.';
  }
  if (msg.includes('valid email') || msg.includes('unable to validate email')) {
    return 'Enter a valid email.';
  }
  return text || 'Something went wrong. Try again.';
}

export function validateNewPassword(password, confirm) {
  if (!password || String(password).length < 8) return 'Use at least 8 characters.';
  if (confirm != null && password !== confirm) return 'Those passwords do not match.';
  return '';
}

export function validEmail(email) {
  const trimmed = String(email || '').trim().toLowerCase();
  if (!trimmed || !trimmed.includes('@') || trimmed.startsWith('@') || trimmed.endsWith('@')) return '';
  return trimmed;
}
