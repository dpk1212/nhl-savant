'use strict';

/**
 * The old place the Stripe keys were kept: functions.config().stripe.
 *
 * The keys now come from process.env, and this is only the fallback for a
 * function that has none. On a 2nd-gen function, functions.config() does not
 * return an empty answer: it throws. Every function loads every file, so that
 * throw stopped a brand-new 2nd-gen function from starting at all, even one
 * that never touches these keys.
 *
 * Here the fallback returns {} instead. A function that has its keys in
 * process.env never gets this far, so nothing changes for it.
 */

const functions = require('firebase-functions');

function legacyStripeConfig() {
  try {
    return functions.config().stripe || {};
  } catch (err) {
    return {};
  }
}

module.exports = { legacyStripeConfig };
