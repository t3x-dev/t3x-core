---
"@t3x-dev/api": minor
"@t3x-dev/api-client": minor
"@t3x-dev/storage": minor
---

Webhooks follow Standard Webhooks. T3X makes the secret, shows it once, stores it encrypted and signs every message with its ID and time, in the headers `webhook-id`, `webhook-timestamp` and `webhook-signature`. These replace `X-T3X-Event` and `X-T3X-Signature`, and the body is now `type`, `timestamp` and `data`. The address must start with `https://`. `POST /v1/webhooks/{id}/secret` makes a new secret. A webhook without a secret sends nothing until it gets one.
