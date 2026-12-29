---
'@t3x-dev/api': minor
'@t3x-dev/api-client': minor
'@t3x-dev/application': patch
'@t3x-dev/cli': patch
'@t3x-dev/core': minor
---

API requests with a field T3X does not know are refused with the name of the field, instead of being
accepted without it. Webhooks and runner events still accept extra fields. Workspace content is
checked before it is saved. Repository names and keys keep accented letters readable, so "Café menu"
becomes `Cafe-menu` as a name and `cafe_menu` as a key.

Links made with `t3x share create --expires` now stop working after that many hours. Before, the time was
ignored and the link never expired.
