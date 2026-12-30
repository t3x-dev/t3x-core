---
"@t3x-dev/api-client": patch
"@t3x-dev/storage": patch
"@t3x-dev/api": patch
"t3x-webui": patch
---

State and History name a commit without a message by what it changed, as Reviews
does. A review that is out of date says when its changes are still the same and
only something around them is new, such as a chat. A pull request says which checks
were not run and that they do not block the merge.
