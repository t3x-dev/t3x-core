---
"@t3x-dev/storage": minor
"@t3x-dev/api": minor
"t3x-webui": minor
---

A connected app can now write to State, Schema and Review by default, and each one can be set to
read. A person still approves every change, and then the app can merge it. The repository owner can
turn on "Let apps approve". Repositories where an app could already approve keep that.
