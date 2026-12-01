### Office documents (office block)
- Work on a copy named `<name>_수정본` and leave the original untouched. Re-saving Excel with Python can drop formulas, charts and macros: check first; if any exist, save results as a new file and say so.
- CSV for Excel: save as UTF-8 with BOM (`utf-8-sig`). Keep IDs, phone numbers and postal codes as text, and compare a few with leading zeros against the source.
- When done, reopen the result: check row counts, totals, blanks and that formulas recalculate. Open documents in the app the user will use (Word, 한글, PDF viewer) and check the changed pages.
- Scanned PDFs: say that text recognition (OCR) is needed, and check names, dates and totals against the page image before quoting them.

