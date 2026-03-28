# Pine Labs Plural API Integration

## Overview

This skill enables the agent to interact with the Pine Labs Plural V2
payment gateway. It handles the full lifecycle of a transaction, from
authentication and order creation to payment processing and status
inquiry.

------------------------------------------------------------------------

# 1. Authentication (Token Generation)

Every session must begin by generating a temporary access token.

Endpoint: POST https://pluraluat.v2.pinepg.in/api/auth/v1/token

Headers: Content-Type: application/json accept: application/json

Request Body: { "client_id": "199a1334-f718-459a-8b52-82b8e4d4c105",
"client_secret": "08066eb93ee04ea9a5b087498c81feeb", "grant_type":
"client_credentials" }

Output Handling: - Extract the access_token from the response. - Use
this token as a Bearer token in the Authorization header for all
subsequent calls.

------------------------------------------------------------------------

# 2. Order Management

Before a payment can be collected, an order must be initialized.

## Create Order

Endpoint: POST https://pluraluat.v2.pinepg.in/api/pay/v1/orders

Header: Authorization: Bearer {{access_token}}

Core Parameters:

-   merchant_order_id: Unique string for your reference.
-   amount: Integer (in Paisa, e.g., 1000 = ₹10.00).
-   currency: "INR".
-   customer_id: Unique identifier for the payer.

------------------------------------------------------------------------

# 3. Payment Operations

Once an order ID is generated, use these endpoints to process or manage
the funds.

## Process Payment (Card / UPI / Netbanking)

Endpoint: POST
https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}/payments

Header: Authorization: Bearer {{access_token}}

## Fetch Order Details

Endpoint: GET
https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}

Header: Authorization: Bearer {{access_token}}

## Capture / Cancel Order (Pre-Auth Flow)

Capture: PUT
https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}/capture

Cancel: PUT
https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}/cancel

------------------------------------------------------------------------

# 4. Error Handling & Logic

## Token Expiry

If an API returns a 401 Unauthorized, the agent must automatically
re-run the Authentication step to refresh the token.

## Amount Formatting

Always convert currency to the smallest unit (Paisa) before sending the
request.

## Unique Constraints

Ensure merchant_order_id is unique for every new attempt to avoid
"Duplicate Order" errors.

------------------------------------------------------------------------

# 5. Environment Summary

  Feature     UAT (Testing)                    Production
  ----------- -------------------------------- --------------------------
  Base URL    https://pluraluat.v2.pinepg.in   https://api.pluralpay.in
  Auth Path   /api/auth/v1/token               /api/auth/v1/token
