/**
 * What the account page should do for the current sign-in state.
 *
 * Sign-in state arrives a moment after the page first draws. Until it has
 * arrived, "no user" means "not known yet", not "signed out". Treating the
 * two the same sent signed-in members back to the home page when they
 * opened their account.
 *
 *   'show'   signed in: draw the account page
 *   'wait'   not known yet: draw nothing and stay put
 *   'leave'  known to be signed out: go to the home page
 */
export function accountGate({ user, authLoading }) {
  if (user) return 'show';
  return authLoading ? 'wait' : 'leave';
}
