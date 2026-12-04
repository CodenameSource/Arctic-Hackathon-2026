# Buyer form review

Verified buyer PDFs can open from Buyer documents. A uniquely matching form can also open from its requirement. The working copy uses the Chemnitz form layout; it preserves readable buyer wording and displays identifiable text fields inline. It does not replace the original or make every form field editable.

PDFs with ambiguous or unsupported controls remain readable where possible. Image-only scans, locked files, other formats and buyer portals need the original. No draft is signed, exported into the original, or submitted. Saved answers are scoped to workspace, tender, document and source revision.

For local browser verification, set `BUYER_PDF` to the official RM6200 SQ and DPSQ PDF, build the app, then run `agent/test/buyer-original-browser.mjs` with `CHROMIUM_PATH`. The QA workspace and draft store are synthetic; the PDF bytes are the actual public document. No buyer portal is contacted by the test.
