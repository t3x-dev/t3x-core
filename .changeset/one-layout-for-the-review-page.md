---
"t3x-webui": minor
"@t3x-dev/api": patch
"@t3x-dev/storage": patch
"@t3x-dev/api-client": patch
---

The Review page follows the same layout as Reviews, State and History: the name of the change with one status and one main button, four numbers, then the change itself and one line for its checks. A change has the same name and the same count on every page. In chat, a large change lists its parts with their first value, and a change that was committed says so and links to History, also after a reload.

In Reviews, the Needs decision, Blocked and Ready numbers filter the list, and a section that is added or removed is named by itself. History reads each commit once, so a repository with many branches opens faster.
