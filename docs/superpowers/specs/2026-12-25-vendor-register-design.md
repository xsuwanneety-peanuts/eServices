# Vendor register and duplicate warning (design)

2026-12-25 · short design, approved by the user · same branch and PR as the Vendor flow

## Why

Accounting has the old vendors in a workbook (Supplier 152, Customer 187). A requester should see at
once that a vendor is already there, and the reviewers should not have to look it up by hand.

## What

- **Register:** table `vendors` in the DeskOS store, both sheets (`source` supplier / customer): code, name,
  tax id, branch, address, payment terms. Never sent to browsers as a whole (not a synced collection).
- **Match** (`POST /api/vendors/check`, signed-in only): same tax id and branch = มีอยู่แล้ว (`exact`);
  same tax id in another branch, or the same name without company words = อาจซ้ำ (`possible`).
  The reply has source, code, name, branch and status of the matches only, never a tax id or an address.
- **Requester** (สร้างใหม่): sees matches while filling in. With an exact match the form offers
  "เปลี่ยนแปลง" with the old code; sending anyway needs a reason. A possible match only warns.
- **Reviewers** (head, Compliance, Accounting): the same result above their panel, with the reason.
  Accounting still ticks its own "ตรวจสอบ Vendor ซ้ำ".
- **Kept up to date:** when a Vendor request is approved the server adds or updates its Vendor Code.
- **Import:** `scripts/vendors-from-xlsx.mjs` turns the workbook into JSON on the PC,
  `server-php/tools/import-vendors.php` loads it; running it again updates, never doubles, and leaves
  vendors an approved request has updated since. The workbook and the JSON hold ID card numbers:
  they never go in git. Importing on .41 is a separate step the user approves.

## Known limits

86 of 339 have no tax id, so only the name can match; the workbook has no bank accounts.

## Approaches

Server lookup (chosen) over syncing the table to every browser: that would hand everyone the ID card
numbers of about 50 people.
