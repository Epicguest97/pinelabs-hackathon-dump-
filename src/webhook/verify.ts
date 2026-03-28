// webhook/verify.ts
// Verifies that an incoming POST is genuinely from Pine Labs.
//
// Pine Labs signs each webhook payload with HMAC-SHA256 using your
// PINE_WEBHOOK_SECRET. The signature is sent in the X-Pine-Signature header.
//
// IMPORTANT: This must run BEFORE you parse the JSON body.
// Use express.raw() on the webhook route, not express.json().

import crypto from 'crypto';

/**
 * Verify a Pine Labs webhook signature.
 *
 * @param rawBody   - The raw request body Buffer (do NOT parse as JSON first)
 * @param signature - Value of the X-Pine-Signature header
 * @param secret    - Your PINE_WEBHOOK_SECRET from the dashboard
 * @returns true if the signature is valid
 */
export function verifySignature(
  rawBody: Buffer,
  signature: string,
  secret: string
): boolean {
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  // timingSafeEqual prevents timing attacks
  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature, 'utf8'),
      Buffer.from(expected, 'utf8')
    );
  } catch {
    // timingSafeEqual throws if buffers have different lengths
    return false;
  }
}
