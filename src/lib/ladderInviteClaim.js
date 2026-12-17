/**
 * Sharp Ladder invite links, the part that talks to the server.
 *
 * A visitor who arrives on /?invite=CODE has the code kept in their browser.
 * Once they are signed in it is handed to the server, once, before they
 * subscribe. It is never part of checkout: if any of this fails, signing up
 * and paying work exactly as before. A visitor with no invite costs nothing:
 * no listener is added and no request is made.
 */
import { onAuthStateChanged } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../firebase/config';
import { forgetInvite, inviteAnswerIsFinal, inviteCodeFrom, noteInviteTry, readInvite, rememberInvite } from './ladderInvite.js';

let started = false;

export function startLadderInvite() {
  if (started || typeof window === 'undefined') return;
  started = true;
  try {
    const store = window.localStorage;
    const code = inviteCodeFrom(window.location.search);
    // The address is left as it is: nothing else on the site reads ?invite=.
    if (code) rememberInvite(store, code, Date.now());
    if (!readInvite(store, Date.now())) return;

    let busy = false;
    onAuthStateChanged(auth, async (user) => {
      if (!user || busy) return;
      const held = readInvite(store, Date.now());
      if (!held) return;
      busy = true;
      try {
        noteInviteTry(store, Date.now());
        const res = await httpsCallable(functions, 'claimLadderReferral')({ code: held.code });
        if (inviteAnswerIsFinal(res?.data)) forgetInvite(store);
      } catch {
        // Kept for the next visit.
      } finally {
        busy = false;
      }
    });
  } catch {
    // An invite must never get in the way of the site.
  }
}
