const admin = require('firebase-admin');

// Initialize Firebase Admin
admin.initializeApp();

// Export all functions
const { handleStripeWebhook } = require('./stripeWebhook');
const { onUserCreated } = require('./onUserCreated');
const { checkSubscription } = require('./checkSubscription');
const { createPortalSession } = require('./createPortalSession');
const { createCheckoutSession } = require('./createCheckoutSession');
const { updateLiveScores, triggerScoreUpdate } = require('./liveScores');
const { updateBetResults, triggerBetUpdate } = require('./betTracking');
const { ncaaProxy } = require('./ncaaProxy');
const { updateBasketballBetResults, triggerBasketballBetGrading } = require('./basketballBetGrading');
const { sendLockAlerts, triggerLockAlerts } = require('./sendLockAlerts');
const { ladderNightly } = require('./ladderNightly');
const { claimLadderReferral } = require('./claimLadderReferral');

exports.stripeWebhook = handleStripeWebhook;
exports.createUserDocument = onUserCreated;
exports.checkSubscription = checkSubscription;
exports.createPortalSession = createPortalSession;
exports.createCheckoutSession = createCheckoutSession;
exports.updateLiveScores = updateLiveScores;
exports.triggerScoreUpdate = triggerScoreUpdate;
exports.updateBetResults = updateBetResults;
exports.triggerBetUpdate = triggerBetUpdate;
exports.ncaaProxy = ncaaProxy;
exports.updateBasketballBetResults = updateBasketballBetResults;
exports.triggerBasketballBetGrading = triggerBasketballBetGrading;
exports.sendLockAlerts = sendLockAlerts;
exports.triggerLockAlerts = triggerLockAlerts;
exports.ladderNightly = ladderNightly;
exports.claimLadderReferral = claimLadderReferral;

