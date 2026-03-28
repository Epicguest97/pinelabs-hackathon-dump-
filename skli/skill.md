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

Body should include:
```json
{
  "merchant_order_reference": 11234215,
  "order_amount": {
    "value": 1100,
    "currency": "INR"
  },
  "pre_auth": false,
  "purchase_details": {
    "customer": {
      "email_id": "kevin.bob@example.com",
      "first_name": "Kevin",
      "last_name": "Bob",
      "customer_id": "123456",
      "mobile_number": "9876543210",
      "billing_address": {
        "address1": "10 Downing Street Westminster London",
        "address2": "Oxford Street Westminster London",
        "address3": "Baker Street Westminster London",
        "pincode": "51524036",
        "city": "Westminster",
        "state": "Westminster",
        "country": "London"
      },
      "shipping_address": {
        "address1": "10 Downing Street Westminster London",
        "address2": "Oxford Street Westminster London",
        "address3": "Baker Street Westminster London",
        "pincode": "51524036",
        "city": "Westminster",
        "state": "Westminster",
        "country": "London"
      }
    },
    "merchant_metadata": {
      "key1": "DD",
      "key2": "XOF"
    }
  }
}
```
Core Parameters:

-   merchant_order_id: Unique string for your reference.
-   amount: Integer (in Paisa, e.g., 1000 = ₹10.00).
-   currency: "INR".
-   customer_id: Unique identifier for the payer.

## Capture Order

PUT https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}/capture

Used when pre_auth was true on order creation. Captures (charges) the pre-authorized amount.

Headers:

Authorization: Bearer {{auth_token}}
Content-Type: application/json
Accept: application/json
Body:
```json
{
    "merchant_capture_reference": "merchant-capture-ref-r4y",
    "capture_amount": {
        "value": 4000,
        "currency": "INR"
    }
}
```
Replace order_id in the URL with the actual order ID returned from Create Order.

## Cancel Order
PUT https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}/cancel

Cancels an existing order. No request body is needed.

Headers:

Authorization: Bearer {{auth_token}}
Accept: application/json
## Get Order By Order ID
GET https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}

Fetches the full details and current status of an order using Plural's internal order_id.

Headers:

Authorization: Bearer {{auth_token}}
Accept: application/json
## Get Order by Merchant Order Reference
GET https://pluraluat.v2.pinepg.in/api/pay/v1/orders/reference/{merchant_order_reference}

Same as above, but uses your own merchant_order_reference (the ID you assigned when creating the order) instead of Plural's internal ID.

Headers:

Authorization: Bearer {{auth_token}}
Accept: application/json
------------------------------------------------------------------------

# 3. Payment Operations

Once an order ID is generated, use these endpoints to process or manage
the funds.

## Process Payment (Card / UPI / Netbanking)

Endpoint: POST
https://pluraluat.v2.pinepg.in/api/pay/v1/orders/{order_id}/payments

Header: Authorization: Bearer {{access_token}}
BODY for Card Payment:
```json
{
  "payments": [{
    "payment_method": "CARD",
    "payment_amount": { "value": 1100, "currency": "INR" },
    "payment_option": {
      "card_details": {
        "name": "Anil Reddy",
        "card_number": "4111111111111111",
        "cvv": "272",
        "expiry_month": "04",
        "expiry_year": "2029",
        "registered_mobile_number": "9876543210"
      }
    }
  }]
}
```
Body for UPI Payment:
```json
BODY:
{
  "payments": [{
    "payment_method": "UPI",
    "payment_amount": { "value": 100, "currency": "INR" },
    "payment_option": {
      "upi_details": {
        "txn_mode": "COLLECT",
        "payer": {
          "vpa": "kevin.bob@examplebank.com"
        }
      }
    }
  }]
}
```
Body for Netbanking Payment:
```json
{
  "payments": [{
    "payment_method": "UPI",
    "payment_amount": { "value": 100, "currency": "INR" },
    "payment_option": {
      "upi_details": {
        "txn_mode": "INTENT"
      }
    }
  }]
}
```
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
