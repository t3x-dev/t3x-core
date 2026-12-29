---
'@t3x-dev/api': patch
'@t3x-dev/runner': patch
---

A public link to a run or a comparison sends only what its page shows, without the prompt, inputs, trace
or run ids. An automation can change runs of its own project only. Webhooks, automations and web page
imports refuse every private or reserved address, connect to the address that was checked, and do not
follow a webhook redirect.
