const functions = require('firebase-functions');
const admin = require('firebase-admin');
const Stripe = require('stripe');
const { syncOnesignalPaidTags } = require('./onesignalTags');
const { SHARPFLOW_REST_API_KEY } = require('./onesignalApps');
const {
  GA4_MP_API_SECRET,
  shouldSendPurchase,
  isFirstPayment,
  buildPurchasePayload,
  buildTrialStartPayload,
  sendGa4Once,
} = require('./ga4MeasurementProtocol');
const {
  invoiceSubscriptionId,
  subscriptionPeriodEnd,
  subscriptionGivesAccess,
} = require('./stripeEventShape');
const { syncMemberSafely: syncLadder, markAwaySafely: markLadderAway } = require('./sharpLadderSync');
const { noteFriendPaymentSafely: noteLadderFriend } = require('./sharpLadderReferrals');
const { legacyStripeConfig } = require('./legacyStripeConfig');

const db = admin.firestore();

const PAID_TIERS = new Set(['scout', 'elite', 'pro']);

/** GA client_id from Stripe metadata only — never invent PII. */
function gaClientIdFrom(meta) {
  const id = meta?.ga_client_id;
  return id && String(id).length < 64 ? String(id) : null;
}

/** Push entitlement tags to OneSignal (best-effort; never fails the webhook). */
async function syncPushEntitlement(userId, { tier, status, isActive }) {
  try {
    const paid = !!isActive && PAID_TIERS.has(tier);
    await syncOnesignalPaidTags(userId, { paid, tier: paid ? tier : 'free', status });
  } catch (err) {
    console.warn('[OneSignal] entitlement sync failed (non-fatal):', err.message || err);
  }
}

// Get Stripe config - PREFER process.env (new method), fallback to functions.config() (deprecated)
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || legacyStripeConfig().secret_key;
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || legacyStripeConfig().webhook_secret;

console.log('Stripe config loaded:', {
  hasSecretKey: !!STRIPE_SECRET_KEY,
  hasWebhookSecret: !!STRIPE_WEBHOOK_SECRET,
  source: process.env.STRIPE_SECRET_KEY ? 'process.env' : 'functions.config()'
});

// Initialize Stripe lazily
let stripe = null;
const getStripe = () => {
  if (!stripe) {
    if (!STRIPE_SECRET_KEY) {
      throw new Error('Stripe secret key not configured. Add STRIPE_SECRET_KEY to functions/.env');
    }
    stripe = new Stripe(STRIPE_SECRET_KEY);
  }
  return stripe;
};

/**
 * Stripe Webhook Handler
 * Handles subscription lifecycle events and updates Firestore
 */
// SharpFlow OneSignal REST key + GA4 Measurement Protocol API secret.
// GA4 no-ops when GA4_MP_API_SECRET is unset (see ga4MeasurementProtocol.js).
exports.handleStripeWebhook = functions.runWith({ secrets: [SHARPFLOW_REST_API_KEY, GA4_MP_API_SECRET] }).https.onRequest(async (req, res) => {
  const sig = req.headers['stripe-signature'];
  
  // Debug logging
  console.log('Webhook received:', {
    hasSignature: !!sig,
    hasWebhookSecret: !!STRIPE_WEBHOOK_SECRET
  });

  if (!STRIPE_WEBHOOK_SECRET) {
    console.error('❌ CRITICAL: Webhook secret not found!');
    console.error('Add STRIPE_WEBHOOK_SECRET to functions/.env');
    return res.status(500).send('Webhook secret not configured');
  }

  let event;

  try {
    // Initialize Stripe
    const stripeClient = getStripe();
    
    // Verify webhook signature
    event = stripeClient.webhooks.constructEvent(req.rawBody, sig, STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('⚠️ Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log('✅ Stripe Event:', event.type);

  try {
    switch (event.type) {
      case 'checkout.session.completed':
        await handleCheckoutCompleted(event.data.object);
        break;
      
      case 'customer.subscription.created':
        await handleSubscriptionCreated(event.data.object);
        break;
      
      case 'customer.subscription.updated':
        await handleSubscriptionUpdated(event.data.object);
        break;
      
      case 'customer.subscription.deleted':
        await handleSubscriptionDeleted(event.data.object);
        break;
      
      // The live endpoint is subscribed to invoice.paid. Both names are
      // handled so either setting works; the purchase event is sent once per
      // bill either way (see sendGa4Once).
      case 'invoice.paid':
      case 'invoice.payment_succeeded':
        await handlePaymentSucceeded(event.data.object);
        break;
      
      case 'invoice.payment_failed':
        await handlePaymentFailed(event.data.object);
        break;
      
      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Error processing webhook:', error);
    res.status(500).send('Webhook processing failed');
  }
});

/**
 * Handle successful checkout session
 * Creates or updates user subscription in Firestore
 * 
 * FIX: If client_reference_id is missing, find user by email
 */
async function handleCheckoutCompleted(session) {
  console.log('💰 Checkout completed:', session.id);
  console.log('Session details:', {
    client_reference_id: session.client_reference_id,
    customer: session.customer,
    customer_email: session.customer_email,
    subscription: session.subscription
  });

  let userId = session.client_reference_id;
  const customerId = session.customer;
  const subscriptionId = session.subscription;
  const customerEmail = session.customer_email || session.customer_details?.email;

  // FIX: If no client_reference_id, try to find user by email
  if (!userId && customerEmail) {
    console.log(`No client_reference_id, searching for user by email: ${customerEmail}`);
    
    const usersSnapshot = await db.collection('users')
      .where('email', '==', customerEmail)
      .limit(1)
      .get();
    
    if (!usersSnapshot.empty) {
      userId = usersSnapshot.docs[0].id;
      console.log(`✅ Found user by email: ${userId}`);
    } else {
      console.error(`❌ No user found for email: ${customerEmail}`);
      console.error('User must sign up on the site BEFORE checking out!');
      return;
    }
  }

  if (!userId) {
    console.error('❌ No client_reference_id and no email to find user');
    return;
  }

  try {
    // Get subscription details from Stripe
    const stripeClient = getStripe();
    const subscription = await stripeClient.subscriptions.retrieve(subscriptionId);

    // Get tier from subscription (checks metadata, product name, and interval)
    const tier = await getTierFromSubscription(subscription);

    // Calculate trial end date
    let trialEndsAt = null;
    if (subscription.trial_end) {
      trialEndsAt = admin.firestore.Timestamp.fromMillis(subscription.trial_end * 1000);
    }

    // Update user document with ALL subscription fields
    const periodEnd = subscriptionPeriodEnd(subscription);
    const userRef = db.collection('users').doc(userId);
    const isActive = ['active', 'trialing'].includes(subscription.status);
    const isTrial = subscription.status === 'trialing';
    
    await userRef.set({
      tier,
      status: subscription.status, // 'trialing', 'active', etc.
      isActive,  // ✅ FIX: Include isActive field
      isTrial,   // ✅ FIX: Include isTrial field
      stripeCustomerId: customerId,
      subscriptionId: subscriptionId,
      trialEndsAt: trialEndsAt,
      currentPeriodEnd: periodEnd
        ? new Date(periodEnd * 1000).toISOString()
        : null,
      cancelAtPeriodEnd: subscription.cancel_at_period_end || false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    console.log(`✅ User ${userId} upgraded to ${tier} (${subscription.status}, isActive: ${isActive})`);
    await syncPushEntitlement(userId, { tier, status: subscription.status, isActive });

    // Trial start (no revenue). Paid conversions use invoice.payment_succeeded.
    if (isTrial) {
      const clientId =
        gaClientIdFrom(session.metadata) ||
        gaClientIdFrom(subscription.metadata);
      await sendGa4Once(
        db,
        `trial_start_${session.id}`,
        buildTrialStartPayload({ clientId, sessionId: session.id, tier }),
      );
    }
  } catch (error) {
    console.error('Error handling checkout:', error);
    throw error;
  }
}

/**
 * Handle subscription created
 */
async function handleSubscriptionCreated(subscription) {
  console.log('🆕 Subscription created:', subscription.id);

  const customerId = subscription.customer;
  const tier = await getTierFromSubscription(subscription);

  try {
    // Find user by customer ID
    const usersSnapshot = await db.collection('users')
      .where('stripeCustomerId', '==', customerId)
      .limit(1)
      .get();

    if (usersSnapshot.empty) {
      console.error('No user found for customer:', customerId);
      return;
    }

    const userDoc = usersSnapshot.docs[0];
    const userId = userDoc.id;

    let trialEndsAt = null;
    if (subscription.trial_end) {
      trialEndsAt = admin.firestore.Timestamp.fromMillis(subscription.trial_end * 1000);
    }

    const isActive = ['active', 'trialing'].includes(subscription.status);
    const isTrial = subscription.status === 'trialing';
    const periodEnd = subscriptionPeriodEnd(subscription);
    
    await userDoc.ref.update({
      tier,
      status: subscription.status,
      isActive,  // ✅ FIX: Include isActive field
      isTrial,   // ✅ FIX: Include isTrial field
      subscriptionId: subscription.id,
      trialEndsAt: trialEndsAt,
      currentPeriodEnd: periodEnd
        ? new Date(periodEnd * 1000).toISOString()
        : null,
      cancelAtPeriodEnd: subscription.cancel_at_period_end || false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    console.log(`✅ User ${userId} subscription created: ${tier} (isActive: ${isActive})`);
    await syncPushEntitlement(userId, { tier, status: subscription.status, isActive });
  } catch (error) {
    console.error('Error handling subscription created:', error);
  }
}

/**
 * Handle subscription updated
 * Triggered when subscription status changes (including cancellation scheduled)
 */
async function handleSubscriptionUpdated(subscription) {
  console.log('🔄 Subscription updated:', subscription.id, 'status:', subscription.status);

  const customerId = subscription.customer;
  const tier = await getTierFromSubscription(subscription);

  try {
    // Find user by customer ID
    const usersSnapshot = await db.collection('users')
      .where('stripeCustomerId', '==', customerId)
      .limit(1)
      .get();

    if (usersSnapshot.empty) {
      console.error('No user found for customer:', customerId);
      return;
    }

    const userDoc = usersSnapshot.docs[0];
    const userId = userDoc.id;

    let trialEndsAt = null;
    if (subscription.trial_end) {
      trialEndsAt = admin.firestore.Timestamp.fromMillis(subscription.trial_end * 1000);
    }

    // ✅ FIX: Properly determine active status
    // A subscription is only truly active if status is active/trialing AND not expired
    const isActive = ['active', 'trialing'].includes(subscription.status);
    const isTrial = subscription.status === 'trialing';
    
    // Calculate days remaining
    let daysRemaining = 0;
    const periodEnd = subscriptionPeriodEnd(subscription);
    if (periodEnd) {
      const diffTime = periodEnd * 1000 - Date.now();
      daysRemaining = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
    }

    await userDoc.ref.update({
      tier: isActive ? tier : 'free',  // Downgrade tier if not active
      status: subscription.status, // 'active', 'past_due', 'canceled', etc.
      isActive,
      isTrial,
      daysRemaining,
      trialEndsAt: trialEndsAt,
      currentPeriodEnd: periodEnd
        ? new Date(periodEnd * 1000).toISOString()
        : null,
      cancelAtPeriodEnd: subscription.cancel_at_period_end || false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    console.log(`✅ User ${userId} subscription updated: ${tier} (status: ${subscription.status}, isActive: ${isActive}, cancelAtPeriodEnd: ${subscription.cancel_at_period_end})`);
    await syncPushEntitlement(userId, {
      tier: isActive ? tier : 'free',
      status: subscription.status,
      isActive,
    });

    // Sharp Ladder: a promo code added or ended changes what the next bill
    // should be. Does nothing unless ladder_config/program switches it on,
    // and can never fail this handler.
    if (subscription.status === 'active') {
      await syncLadder({ db, stripe: getStripe(), uid: userId, subscriptionId: subscription.id, full: true });
    }
  } catch (error) {
    console.error('Error handling subscription updated:', error);
  }
}

/**
 * Handle subscription deleted/canceled
 * Downgrade user to free tier - THIS IS THE CRITICAL ONE!
 */
async function handleSubscriptionDeleted(subscription) {
  console.log('❌ Subscription deleted:', subscription.id);

  const customerId = subscription.customer;

  try {
    // Find user by customer ID
    const usersSnapshot = await db.collection('users')
      .where('stripeCustomerId', '==', customerId)
      .limit(1)
      .get();

    if (usersSnapshot.empty) {
      console.error('No user found for customer:', customerId);
      return;
    }

    const userDoc = usersSnapshot.docs[0];
    const userId = userDoc.id;

    // ✅ FIX: Downgrade to free tier with ALL fields updated
    await userDoc.ref.update({
      tier: 'free',
      status: 'canceled',
      isActive: false,        // ✅ CRITICAL: Mark as inactive!
      isTrial: false,
      daysRemaining: 0,
      subscriptionId: null,
      trialEndsAt: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    console.log(`✅ User ${userId} downgraded to free tier (isActive: false)`);
    await syncPushEntitlement(userId, { tier: 'free', status: 'canceled', isActive: false });

    // Sharp Ladder: this subscription is over, so its steps are too. The
    // account page stops showing a ladder price. Does nothing unless the
    // ladder is switched on, and can never fail this handler.
    await markLadderAway({ db, uid: userId, subscriptionId: subscription.id });
  } catch (error) {
    console.error('Error handling subscription deleted:', error);
  }
}

/**
 * Handle successful payment
 */
async function handlePaymentSucceeded(invoice) {
  console.log('💳 Payment succeeded:', invoice.id);

  const customerId = invoice.customer;
  const subscriptionId = invoiceSubscriptionId(invoice);

  try {
    // Find user by customer ID
    const usersSnapshot = await db.collection('users')
      .where('stripeCustomerId', '==', customerId)
      .limit(1)
      .get();

    if (usersSnapshot.empty) {
      console.error('No user found for customer:', customerId);
      return;
    }

    const userDoc = usersSnapshot.docs[0];
    const priorTier = userDoc.data()?.tier;
    let tier = PAID_TIERS.has(priorTier) ? priorTier : 'scout';
    let gaClientId = null;
    let sub = null;

    // Prefer subscription metadata (tier + ga_client_id from checkout).
    if (subscriptionId) {
      try {
        sub = await getStripe().subscriptions.retrieve(subscriptionId);
        const fromSub = await getTierFromSubscription(sub);
        if (PAID_TIERS.has(fromSub)) tier = fromSub;
        gaClientId = gaClientIdFrom(sub.metadata);
      } catch (err) {
        sub = null;
        console.warn('Could not load subscription for GA purchase:', err.message || err);
      }
    }

    // Access follows the subscription as Stripe reports it now, the same rule
    // as the subscription handlers. A paid bill on its own never grants
    // access: a bill can be paid on a subscription that has since ended, and
    // a $0 trial bill is "paid" while the member is still in trial.
    if (sub && subscriptionGivesAccess(sub)) {
      await userDoc.ref.update({
        status: sub.status,
        isActive: true,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });
      console.log(`✅ Payment succeeded for user ${userDoc.id} (status: ${sub.status}, isActive: true)`);
      await syncPushEntitlement(userDoc.id, { tier, status: sub.status, isActive: true });
    } else {
      console.log(`Payment succeeded for user ${userDoc.id}; subscription ${sub ? sub.status : 'not loaded'}, access left unchanged`);
    }

    // Real money only — $0 trial invoices are not purchases.
    // A member's first real payment goes to GA as `purchase`; every later one
    // as `renewal`. One key per bill either way, so a bill is never counted
    // under both names.
    if (shouldSendPurchase(invoice)) {
      const first = await isFirstPayment(getStripe(), invoice, subscriptionId);
      await sendGa4Once(
        db,
        `purchase_${invoice.id}`,
        buildPurchasePayload({ clientId: gaClientId, invoice, tier, renewal: !first }),
      );
    }

    // Sharp Ladder: count this bill and set the next one. Does nothing unless
    // ladder_config/program switches it on, and can never fail this handler.
    if (subscriptionId) {
      await syncLadder({ db, stripe: getStripe(), uid: userDoc.id, subscriptionId, invoiceId: invoice.id, full: true });
      // Sharp Ladder, friends: if this member was invited and this is their
      // first real bill, start the wait. Does nothing unless friends are
      // switched on, and can never fail this handler.
      await noteLadderFriend({ db, stripe: getStripe(), uid: userDoc.id, subscriptionId });
    }
  } catch (error) {
    // Rethrow so the webhook answers 500 and Stripe sends the bill again.
    // Everything above is safe to repeat: the status write is the same each
    // time and the purchase event is sent once per bill.
    console.error('Error handling payment succeeded:', error);
    throw error;
  }
}

/**
 * Handle failed payment
 * Mark subscription as past_due but keep access (Stripe handles grace period)
 */
async function handlePaymentFailed(invoice) {
  console.log('⚠️ Payment failed:', invoice.id);

  const customerId = invoice.customer;

  try {
    // Find user by customer ID
    const usersSnapshot = await db.collection('users')
      .where('stripeCustomerId', '==', customerId)
      .limit(1)
      .get();

    if (usersSnapshot.empty) {
      console.error('No user found for customer:', customerId);
      return;
    }

    const userDoc = usersSnapshot.docs[0];

    // Mark as past_due (keep isActive true during grace period - Stripe handles final cancellation)
    await userDoc.ref.update({
      status: 'past_due',
      // Note: Keep isActive true during payment retry period
      // Stripe will send subscription.deleted when all retries fail
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    console.log(`⚠️ User ${userDoc.id} payment failed - marked as past_due (still has access during grace period)`);
  } catch (error) {
    console.error('Error handling payment failed:', error);
  }
}

/**
 * Get subscription tier from product/price
 * Tries multiple methods: product metadata, product name, price interval
 */
async function getTierFromSubscription(subscription) {
  const stripe = getStripe();
  
  try {
    const priceId = subscription.items.data[0].price.id;
    const price = subscription.items.data[0].price;
    const productId = price.product;
    
    // Method 1: Check subscription metadata (most reliable if set)
    if (subscription.metadata?.tier) {
      console.log(`Tier from subscription metadata: ${subscription.metadata.tier}`);
      return subscription.metadata.tier;
    }
    
    // Method 2: Fetch product and check metadata
    const product = await stripe.products.retrieve(productId);
    
    if (product.metadata?.tier) {
      console.log(`Tier from product metadata: ${product.metadata.tier}`);
      return product.metadata.tier;
    }
    
    // Method 3: Check product name
    const productName = (product.name || '').toLowerCase();
    if (productName.includes('scout')) return 'scout';
    if (productName.includes('elite')) return 'elite';
    if (productName.includes('pro') || productName.includes('savant')) return 'pro';
    
    // Method 4: Use price interval as fallback
    const interval = price.recurring?.interval;
    if (interval === 'week') return 'scout';
    if (interval === 'month') return 'elite';
    if (interval === 'year') return 'pro';
    
    console.warn(`Could not determine tier for price ${priceId}, product ${product.name}`);
    return 'scout'; // Default to lowest paid tier, not free
    
  } catch (error) {
    console.error('Error determining tier:', error);
    return 'scout'; // Default to lowest paid tier on error
  }
}

// Legacy function for backwards compatibility
function getTierFromPriceId(priceId) {
  // Known price IDs - add your actual price IDs here
  const priceMap = {
    'price_1SQWCQDHaiZ8TEMOC7GgCaYp': 'elite', // Your Elite monthly price
    // Add other price IDs as you discover them
  };
  
  if (priceMap[priceId]) {
    return priceMap[priceId];
  }

  // Fallback pattern matching
  if (priceId.includes('scout') || priceId.includes('week')) {
    return 'scout';
  } else if (priceId.includes('elite') || priceId.includes('month')) {
    return 'elite';
  } else if (priceId.includes('pro') || priceId.includes('year')) {
    return 'pro';
  }

  console.warn('Unknown price ID:', priceId);
  return 'scout'; // Default to lowest paid tier
}

